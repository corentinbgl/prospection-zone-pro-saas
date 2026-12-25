import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ProspectStatus, RouteVisitOutcome } from '@prospection/shared';
import { Entitlements } from '../billing/entitlements.service.js';
import { Calendar } from '../crm/calendar.service.js';
import { CrmStore, restricted, type Actor } from '../crm/crm-store.js';
import { Prospects } from '../crm/prospects.service.js';
import { csvCell } from '../search/search-export.service.js';
import { RouteCandidates } from './route-candidates.js';
import type { RouteLinkDto, RouteResultDto } from './route.dto.js';
import { RouteStore } from './route-store.js';

const changes: Partial<Record<RouteVisitOutcome, ProspectStatus>> = {
  INTERESTED: 'INTERESTED',
  ABSENT: 'NO_ANSWER',
  FOLLOW_UP: 'FOLLOW_UP',
  DECLINED: 'DECLINED',
  APPOINTMENT: 'APPOINTMENT',
  CUSTOMER: 'WON',
  VISITED: 'CONTACTED',
};

@Injectable()
export class RouteField {
  constructor(
    private readonly routes: RouteStore,
    private readonly crm: CrmStore,
    private readonly rights: Entitlements,
    private readonly calendar: Calendar,
    private readonly candidates: RouteCandidates,
    private readonly prospects: Prospects,
  ) {}
  async record(actor: Actor, id: string, stopId: string, input: RouteResultDto) {
    const due = input.reminderAt
      ? await this.candidates.local(input.reminderAt, 'Europe/Paris')
      : null;
    if (due !== null && (input.outcome !== 'FOLLOW_UP' || due * 1000 <= Date.now()))
      throw new BadRequestException(
        'La relance doit être future et associée au résultat À revoir.',
      );
    return this.crm.write(actor, async (tx) => {
      await this.rights.authorize(actor.org, 'ROUTES', tx);
      const route = await this.routes.row(tx, actor, id, true);
      const plan = route.plan;
      const stop = plan?.stops.find((s) => s.id === stopId);
      if (!plan || !stop?.prospectId) throw new NotFoundException('Visite introuvable.');
      if (stop.outcome) return { id: stop.id };
      if (route.status !== 'ACTIVE')
        throw new ConflictException('Démarrez ou reprenez la tournée.');
      await this.routes.running(tx, actor, id);
      const prospect = await this.crm.prospect(tx, actor.org, stop.prospectId);
      const [blocked] = await tx.query<{ value: boolean }[]>(
        `SELECT ${restricted('ALL')} AS value FROM prospects p WHERE p.organization_id=$1 AND p.id=$2`,
        [actor.org, prospect.id],
      );
      if (
        input.outcome !== 'POSTPONED' &&
        (!prospect.available ||
          blocked?.value ||
          ['DO_NOT_CONTACT', 'ARCHIVED'].includes(prospect.status))
      )
        throw new ConflictException('Ce prospect est indisponible pour une visite commerciale.');
      const note = input.note?.trim();
      if (input.outcome === 'DO_NOT_CONTACT') {
        if (!input.confirmOpposition)
          throw new BadRequestException('Confirmez l’opposition explicite.');
        await this.crm.suppress(
          tx,
          actor,
          prospect,
          'ALL',
          note || 'Opposition exprimée en visite terrain',
        );
      } else {
        const next = changes[input.outcome];
        const advanced = ['APPOINTMENT', 'QUOTE', 'NEGOTIATION', 'WON', 'LOST', 'DECLINED'];
        if (next && (!advanced.includes(prospect.status) || ['DECLINED', 'WON'].includes(next)))
          await this.crm.status(tx, actor, prospect, next);
      }
      if (note)
        await tx.query(
          `INSERT INTO prospect_notes(organization_id,prospect_id,author_id,content) VALUES($1,$2,$3,$4)`,
          [actor.org, prospect.id, actor.user, note],
        );
      const reminder =
        due !== null
          ? await this.calendar.saveReminder(tx, actor, prospect.id, {
              title: 'Relance après visite terrain',
              kind: 'TASK',
              dueAt: new Date(due * 1000).toISOString(),
            })
          : null;
      const postponed = input.outcome === 'POSTPONED';
      if (!postponed)
        await tx.query(
          'UPDATE prospects SET last_contact=now(),updated_at=now() WHERE organization_id=$1 AND id=$2',
          [actor.org, prospect.id],
        );
      await this.crm.activity(
        tx,
        actor,
        prospect.id,
        postponed ? 'VISIT_POSTPONED' : 'FIELD_VISIT',
        {
          outcome: input.outcome,
          routeId: id,
          stopId: stop.id,
          ...(reminder ? { reminderId: reminder.id } : {}),
        },
      );
      stop.outcome = input.outcome;
      stop.reminderId = reminder?.id;
      stop.status = postponed ? 'POSTPONED' : 'DONE';
      stop.actualDeparture = new Date().toISOString();
      await tx.query(
        `UPDATE route_stops SET payload=$4 WHERE organization_id=$1 AND route_id=$2 AND stop_id=$3`,
        [actor.org, id, stopId, JSON.stringify(stop)],
      );
      await tx.query(
        'UPDATE routes SET plan=$3,updated_at=now() WHERE organization_id=$1 AND id=$2',
        [actor.org, id, JSON.stringify(plan)],
      );
      return { id: stop.id };
    });
  }
  link(actor: Actor, id: string, stopId: string, input: RouteLinkDto) {
    return this.crm.write(actor, async (tx) => {
      await this.rights.authorize(actor.org, 'ROUTES', tx);
      await this.routes.running(tx, actor, id);
      const { plan } = await this.routes.row(tx, actor, id, true);
      const stop = plan?.stops.find((s) => s.id === stopId);
      const isAppointment = input.kind === 'appointment';
      if (
        !plan ||
        !stop?.prospectId ||
        stop.outcome !== (isAppointment ? 'APPOINTMENT' : 'INTERESTED')
      )
        throw new NotFoundException('Action introuvable pour cette visite.');
      const table = isAppointment ? 'appointments' : 'opportunities';
      const [resource] = await tx.query(
        'SELECT id FROM ' + table + ' WHERE organization_id=$1 AND id=$2 AND prospect_id=$3',
        [actor.org, input.id, stop.prospectId],
      );
      if (!resource) throw new NotFoundException('Élément CRM introuvable.');
      const field = isAppointment ? 'linkedAppointmentId' : 'opportunityId';
      if (stop[field] && stop[field] !== input.id)
        throw new ConflictException('Une action CRM est déjà liée à cette visite.');
      stop[field] = input.id;
      await tx.query(
        'UPDATE route_stops SET payload=$4 WHERE organization_id=$1 AND route_id=$2 AND stop_id=$3',
        [actor.org, id, stopId, JSON.stringify(stop)],
      );
      await tx.query(
        'UPDATE routes SET plan=$3,updated_at=now() WHERE organization_id=$1 AND id=$2',
        [actor.org, id, JSON.stringify(plan)],
      );
      return { id: input.id };
    });
  }
  async context(actor: Actor, id: string, stopId: string) {
    const detail = await this.routes.detail(actor, id);
    const stop = detail.plan?.stops.find((s) => s.id === stopId);
    if (!stop?.prospectId || !stop.address) throw new NotFoundException('Visite indisponible.');
    return this.prospectContext(actor, stop.prospectId);
  }
  private async prospectContext(actor: Actor, prospectId: string) {
    const { business, contacts, notes } = await this.prospects.detail(actor, prospectId);
    const active = contacts.filter((c) => c.status === 'ACTIVE');
    const contact = active.find((c) => c.primary) ?? active[0];
    return {
      contact: contact
        ? {
            firstName: contact.firstName,
            lastName: contact.lastName,
            phone: contact.phoneBlocked ? null : contact.phone,
          }
        : null,
      notes: notes.slice(0, 1),
      business,
    };
  }
  async csv(actor: Actor, id: string, includeNotes: boolean) {
    const detail = await this.routes.detail(actor, id);
    if (!detail.plan) throw new ConflictException('Calculez la tournée avant de l’exporter.');
    const data = await Promise.all(
      detail.plan.stops
        .filter((s) => s.prospectId && s.address)
        .map(async (s, index) => {
          const ctx = await this.prospectContext(actor, s.prospectId!);
          return [
            String(index + 1),
            s.arrival,
            s.label,
            s.address!.label,
            ctx.business?.establishment.communeName ?? '',
            [ctx.contact?.firstName, ctx.contact?.lastName].filter(Boolean).join(' '),
            ctx.contact?.phone ?? '',
            String(Math.round((+new Date(s.departure) - +new Date(s.arrival)) / 60000)),
            ...(includeNotes ? [ctx.notes[0]?.content ?? ''] : []),
          ];
        }),
    );
    return (
      '\ufeff' +
      [
        [
          'Ordre',
          'Heure',
          'Entreprise',
          'Adresse',
          'Ville',
          'Contact',
          'Téléphone',
          'Visite (min)',
          ...(includeNotes ? ['Dernière note CRM sélectionnée'] : []),
        ],
        ...data,
      ]
        .map((row) => row.map(csvCell).join(';'))
        .join('\r\n')
    );
  }
}
