import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { RouteAddress, RouteInput, RouteRejection } from '@prospection/shared';
import { DataSource } from 'typeorm';
import { CrmStore, displayName, publicJoins, restricted, type Actor } from '../crm/crm-store.js';
import { GeographyService } from '../search/geography/geography.service.js';
import type { ScheduleInput, Visit } from './route-optimizer.js';

interface Candidate {
  id: string;
  prospectId: string;
  label: string;
  street: string | null;
  commune: string | null;
  lat: number | null;
  lon: number | null;
  available: boolean;
  blocked: boolean;
  priority: number;
  closed: boolean;
  appointmentId?: string;
  addressOverride?: string;
  start?: Date;
  end?: Date;
}
export interface PreparedVisit extends Visit {
  source: Candidate;
  address: RouteAddress;
}
const fields = `p.id AS "prospectId",coalesce(${displayName},'Prospect') AS label,e.profile->>'address' AS street,
e.commune_code AS commune,ST_Y(e.location) AS lat,ST_X(e.location) AS lon,c.siren IS NOT NULL AS available,
(${restricted('ALL')} OR p.status IN ('DO_NOT_CONTACT','ARCHIVED')) AS blocked,
(p.status='LOST' OR e.profile->>'status'='F') AS closed,
CASE p.priority WHEN 'HIGH' THEN 8 WHEN 'NORMAL' THEN 4 ELSE 0 END
 + CASE WHEN p.next_action<=now()+interval '24 hours' THEN 4 ELSE 0 END
 + CASE WHEN p.last_contact IS NULL OR p.last_contact<now()-interval '30 days' THEN 2 ELSE 0 END AS priority`;

@Injectable()
export class RouteCandidates {
  constructor(
    private readonly db: DataSource,
    private readonly store: CrmStore,
    private readonly geography: GeographyService,
  ) {}
  async day(input: RouteInput): Promise<ScheduleInput> {
    const date = new Date(input.date + 'T00:00:00Z');
    if (
      !Number.isFinite(+date) ||
      date.toISOString().slice(0, 10) !== input.date ||
      date.getUTCFullYear() < 2000 ||
      date.getUTCFullYear() > 2100
    )
      throw new BadRequestException('Date de tournée invalide.');
    if (
      input.startTime >= input.endTime ||
      (input.breakMinutes > 0 &&
        (input.breakStart < input.startTime ||
          input.breakLatest < input.breakStart ||
          input.breakLatest >= input.endTime))
    )
      throw new BadRequestException('Vérifiez les horaires de travail et de pause.');
    const times = await Promise.all(
      [input.startTime, input.endTime, input.breakStart, input.breakLatest].map((time) =>
        this.local(input.date + 'T' + time, input.timezone),
      ),
    );
    const [start, end, earliest, latest] = times;
    if (input.breakMinutes && earliest + input.breakMinutes * 60 > end)
      throw new BadRequestException('La pause dépasse la fin de journée.');
    return {
      start,
      end,
      first: 0,
      last: 1,
      margin: input.marginMinutes * 60,
      maxVisits: input.maxVisits,
      lunch: input.breakMinutes ? { earliest, latest, seconds: input.breakMinutes * 60 } : null,
    };
  }
  async local(iso: string, zone: string) {
    const [row] = await this.db.query<{ value: number; matches: boolean; ambiguous: boolean }[]>(
      `SELECT extract(epoch from v)::float8 AS value,v AT TIME ZONE $2 = $1::timestamp AS matches,
       (v-interval '1 hour') AT TIME ZONE $2=$1::timestamp AS ambiguous FROM (SELECT $1::timestamp AT TIME ZONE $2 AS v) s`,
      [iso, zone],
    );
    if (!row.matches || row.ambiguous)
      throw new BadRequestException(
        'Cet horaire est inexistant ou ambigu lors du changement d’heure.',
      );
    return row.value;
  }
  async appointments(actor: Actor, date: string) {
    const [valid] = await this.db
      .query<{ date: string }[]>(`SELECT to_char(to_date($1,'YYYY-MM-DD'),'YYYY-MM-DD') AS date`, [
        date,
      ])
      .catch(() => []);
    if (valid?.date !== date) throw new BadRequestException('Date invalide.');
    return this.db.query<
      { id: string; title: string; start: Date; end: Date; address: string | null }[]
    >(
      `SELECT a.id,a.title,a.starts_at AS start,a.ends_at AS end,a.address FROM appointments a
      WHERE a.organization_id=$1 AND a.assignee_id=$2 AND a.status='SCHEDULED'
       AND (a.starts_at AT TIME ZONE 'Europe/Paris')::date=$3::date ORDER BY a.starts_at,a.id`,
      [actor.org, actor.user, date],
    );
  }
  async validate(actor: Actor, input: RouteInput) {
    await this.day(input);
    if (!input.start || !input.start.label.trim() || (!input.returns && !input.end))
      throw new BadRequestException('Indiquez les points de départ et d’arrivée.');
    if (!input.name.trim()) throw new BadRequestException('Renseignez le nom de la tournée.');
    if (!input.listIds.length && !input.prospectIds.length && !input.appointmentIds.length)
      throw new BadRequestException('Sélectionnez des prospects ou des rendez-vous.');
    if (input.avoidTolls && process.env.ROUTING_OSRM_TOLLS !== 'true')
      throw new BadRequestException('L’évitement des péages n’est pas disponible pour ce profil.');
    for (const id of input.listIds) await this.store.list(this.db.manager, actor.org, id);
    if (input.prospectIds.length) {
      const [{ total }] = await this.db.query<{ total: number }[]>(
        `SELECT count(*)::int AS total FROM prospects WHERE organization_id=$1 AND id=ANY($2::uuid[])`,
        [actor.org, input.prospectIds],
      );
      if (total !== input.prospectIds.length) throw new NotFoundException('Prospect introuvable.');
    }
    const appointments = await this.appointments(actor, input.date);
    if (input.appointmentIds.some((id) => !appointments.some((a) => a.id === id)))
      throw new NotFoundException('Rendez-vous indisponible pour cette journée.');
  }
  async select(
    actor: Actor,
    input: RouteInput,
    origin: RouteAddress,
    limit: number,
    completed: Set<string>,
  ) {
    const fixed = await this.db.query<Candidate[]>(
      `SELECT ${fields},a.id AS id,a.id AS "appointmentId",
      a.address AS "addressOverride",a.starts_at AS start,a.ends_at AS end
      FROM appointments a JOIN prospects p ON p.organization_id=a.organization_id AND p.id=a.prospect_id
      ${publicJoins} WHERE a.organization_id=$1 AND a.assignee_id=$2 AND a.id=ANY($3::uuid[])
      AND a.status='SCHEDULED' AND (a.starts_at AT TIME ZONE 'Europe/Paris')::date=$4::date ORDER BY a.starts_at,a.id`,
      [actor.org, actor.user, input.appointmentIds, input.date],
    );
    if (input.appointmentIds.some((id) => !completed.has(id) && !fixed.some((a) => a.id === id)))
      throw new BadRequestException('Un rendez-vous sélectionné a été déplacé ou annulé.');
    const candidates = await this.db.query<Candidate[]>(
      `SELECT p.id AS id,${fields}
      FROM prospects p ${publicJoins} WHERE p.organization_id=$1 AND
      (p.id=ANY($2::uuid[]) OR EXISTS(SELECT 1 FROM prospect_list_members l WHERE l.organization_id=p.organization_id
       AND l.prospect_id=p.id AND l.list_id=ANY($3::uuid[])))
      ORDER BY (p.id=ANY($6::uuid[])) DESC,priority DESC,
       ST_Distance(e.location::geography,ST_SetSRID(ST_MakePoint($4,$5),4326)::geography) NULLS LAST,
       p.last_contact NULLS FIRST,p.id`,
      [
        actor.org,
        input.prospectIds,
        input.listIds,
        origin.lon,
        origin.lat,
        input.overrides.filter((o) => o.locked).map((o) => o.id),
      ],
    );
    const rejects: RouteRejection[] = [];
    const visits: PreparedVisit[] = [];
    const points = [origin, input.returns ? input.start : input.end!];
    const attended = new Set(fixed.map((v) => v.prospectId));
    let geocodes = 0;
    for (const item of [...fixed, ...candidates]) {
      const isFixed = !!item.appointmentId;
      if (
        completed.has(item.id) ||
        (!isFixed && (attended.has(item.prospectId) || completed.has(item.prospectId)))
      )
        continue;
      const edit =
        input.overrides.find((o) => o.id === item.id) ??
        input.overrides.find((o) => o.id === item.prospectId);
      const note = (reason: string, address?: RouteAddress) =>
        rejects.push({ id: item.id, label: item.label, reason, address });
      let address = edit?.address;
      if (
        !address &&
        (!item.addressOverride || item.addressOverride === item.street) &&
        item.lat !== null &&
        item.lon !== null &&
        item.street
      )
        address = { lat: item.lat, lon: item.lon, label: item.street };
      if (!isFixed && input.exclusions.includes(item.id)) {
        note('Exclu de la sélection', address);
        continue;
      }
      if (!item.available || item.blocked || item.closed) {
        if (isFixed)
          throw new BadRequestException(
            'Un rendez-vous fixe concerne un prospect indisponible ou en opposition.',
          );
        note(
          item.blocked ? 'Opposition ou prospect archivé' : 'Établissement indisponible',
          undefined,
        );
        continue;
      }
      if (!isFixed && visits.length >= limit) {
        note('Hors présélection', address);
        continue;
      }
      if (!address && geocodes < 4 && (item.addressOverride || item.street) && item.commune) {
        geocodes++;
        const { point } = await this.geography
          .preciseAddress((item.addressOverride || item.street)!, item.commune)
          .catch(() => ({ point: null }));
        if (point) address = point;
      }
      if (!address) {
        if (isFixed || edit?.locked)
          throw new BadRequestException(
            'Coordonnées précises manquantes pour une étape obligatoire.',
          );
        note('Adresse à vérifier');
        continue;
      }
      const node = points.push(address) - 1;
      visits.push({
        id: item.id,
        source: item,
        address,
        node,
        priority: item.priority,
        locked: edit?.locked,
        seconds: isFixed
          ? (+item.end! - +item.start!) / 1000
          : 60 * (edit?.minutes ?? input.visitMinutes),
        fixed: isFixed ? +item.start! / 1000 : undefined,
      });
    }
    return { visits, points, rejected: rejects };
  }
}
