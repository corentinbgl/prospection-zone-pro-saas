import { ConflictException, Injectable } from '@nestjs/common';
import type { RouteDay, RouteInput, RouteStatus } from '@prospection/shared';
import { Entitlements } from '../billing/entitlements.service.js';
import { CrmStore, type Actor } from '../crm/crm-store.js';
import { RouteCandidates } from './route-candidates.js';
import { RouteStore } from './route-store.js';

const transitions: Partial<Record<string, { from: RouteStatus[]; to: RouteStatus }>> = {
  start: { from: ['PLANNED'], to: 'ACTIVE' },
  pause: { from: ['ACTIVE'], to: 'PAUSED' },
  resume: { from: ['PAUSED'], to: 'ACTIVE' },
  finish: { from: ['ACTIVE', 'PAUSED'], to: 'FINISHED' },
  archive: { from: ['PLANNED', 'FINISHED', 'CANCELLED', 'DRAFT'], to: 'ARCHIVED' },
  cancel: { from: ['DRAFT', 'PLANNED', 'ACTIVE', 'PAUSED'], to: 'CANCELLED' },
};

@Injectable()
export class RoutesService {
  constructor(
    private readonly routes: RouteStore,
    private readonly crm: CrmStore,
    private readonly rights: Entitlements,
    private readonly candidates: RouteCandidates,
  ) {}
  async preferences(actor: Actor) {
    const [row] = await this.routes.db.query<{ settings: RouteDay }[]>(
      `SELECT settings FROM route_preferences WHERE organization_id=$1 AND user_id=$2`,
      [actor.org, actor.user],
    );
    return row?.settings ?? null;
  }
  async savePreferences(actor: Actor, settings: RouteDay) {
    return this.crm.write(actor, async (tx) => {
      await this.rights.authorize(actor.org, 'ROUTES', tx);
      await tx.query(
        `INSERT INTO route_preferences(organization_id,user_id,settings) VALUES($1,$2,$3)
        ON CONFLICT(organization_id,user_id) DO UPDATE SET settings=excluded.settings,updated_at=now()`,
        [actor.org, actor.user, JSON.stringify(settings)],
      );
      return settings;
    });
  }
  async create(actor: Actor, input: RouteInput) {
    await this.candidates.validate(actor, input);
    return this.crm.write(actor, async (tx) => {
      await this.rights.authorize(actor.org, 'ROUTES', tx);
      return this.routes.insert(tx, actor, input);
    });
  }
  async edit(actor: Actor, id: string, input: RouteInput) {
    await this.candidates.validate(actor, input);
    return this.crm.write(actor, async (tx) => {
      await this.rights.authorize(actor.org, 'ROUTES', tx);
      const row = await this.routes.row(tx, actor, id, true);
      await this.routes.running(tx, actor, id);
      if (!['DRAFT', 'PLANNED', 'ACTIVE', 'PAUSED'].includes(row.status))
        throw new ConflictException('Tournée clôturée.');
      if (row.startedAt && row.date !== input.date)
        throw new ConflictException('Une tournée commencée conserve sa date.');
      if (
        row.startedAt &&
        row.plan?.stops.some(
          (s) => s.appointmentId && !s.status && !input.appointmentIds.includes(s.appointmentId),
        )
      )
        throw new ConflictException('Conservez les rendez-vous fixes de la tournée en cours.');
      await tx.query(
        `UPDATE routes SET name=$4,route_date=$5,source_list=$6,input=$7,updated_at=now()
         WHERE organization_id=$1 AND assignee_id=$2 AND id=$3`,
        [
          actor.org,
          actor.user,
          id,
          input.name.trim(),
          input.date,
          input.listIds[0] ?? null,
          JSON.stringify(input),
        ],
      );
      return { id };
    });
  }
  async action(actor: Actor, id: string, action: string) {
    return this.crm.write(actor, async (tx) => {
      await this.rights.authorize(actor.org, 'ROUTES', tx);
      const row = await this.routes.row(tx, actor, id, true);
      if (action === 'duplicate')
        return this.routes.insert(tx, actor, {
          ...row.input,
          name: ('Copie de ' + row.name).slice(0, 120),
          appointmentIds: [],
        });
      if (action === 'cancel-calculation') {
        await tx.query(
          `UPDATE route_jobs SET status='CANCELLED',message='Calcul annulé.',ended_at=now()
          WHERE organization_id=$1 AND route_id=$2 AND status IN ('QUEUED','RUNNING')`,
          [actor.org, id],
        );
        return { id };
      }
      await this.routes.running(tx, actor, id);
      const change = transitions[action];
      if (!change?.from.includes(row.status))
        throw new ConflictException('Action indisponible pour ce statut.');
      await tx.query(
        `UPDATE routes SET status=$3,updated_at=now(),
        started_at=CASE WHEN $3='ACTIVE' THEN coalesce(started_at,now()) ELSE started_at END,
        finished_at=CASE WHEN $3='FINISHED' THEN now() ELSE finished_at END WHERE organization_id=$1 AND id=$2`,
        [actor.org, id, change.to],
      );
      return { id };
    });
  }
}
