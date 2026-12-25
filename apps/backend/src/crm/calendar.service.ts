import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CrmAppointment, CrmOpportunity, CrmReminder } from '@prospection/shared';
import type { EntityManager } from 'typeorm';
import { type Actor, CrmStore, displayName, publicJoins } from './crm-store.js';
import type { AppointmentDto, OpportunityDto, RangeDto, ReminderDto } from './crm.dto.js';
import { clean } from './prospects.service.js';
import { boundedInt } from '../search/data-providers/provider-http.js';

const appointmentFields = `a.id,a.prospect_id AS "prospectId",${displayName} AS "prospectName",a.contact_id AS "contactId",
 a.assignee_id AS "assigneeId",a.title,a.description,a.starts_at AS "startsAt",a.ends_at AS "endsAt",a.type,a.status,a.address,a.notes`;
const reminderFields = `r.id,r.prospect_id AS "prospectId",${displayName} AS "prospectName",r.contact_id AS "contactId",
 r.assignee_id AS "assigneeId",r.title,r.description,r.kind,r.due_at AS "dueAt",r.priority,r.status,r.completed_at AS "completedAt",
 p.last_contact AS "lastContact",pc.phone,pc.status AS "contactStatus",p.siret AS "prospectSiret",
 c.siren IS NOT NULL AND p.archived_at IS NULL AND p.status<>'DO_NOT_CONTACT' AS "canCall",
 nullif(concat_ws(' ',pc.first_name,pc.last_name),'') AS "contactName"`;
const opportunityFields = `id,prospect_id AS "prospectId",assignee_id AS "assigneeId",title,product,estimate,final_amount AS "finalAmount",
 currency,status,expected_on AS "expectedOn",signed_on AS "signedOn",loss_reason AS "lossReason",notes`;

export function appointmentEnd(start: string, end: string | undefined, minutes: number) {
  const starts = Date.parse(start);
  const ends = end ? Date.parse(end) : starts + minutes * 60000;
  if (
    !Number.isFinite(starts) ||
    !Number.isFinite(ends) ||
    ends - starts < 60000 ||
    ends - starts > 86400000
  ) {
    throw new BadRequestException(
      'Le rendez-vous doit avoir une durée comprise entre une minute et 24 heures.',
    );
  }
  return new Date(ends).toISOString();
}

@Injectable()
export class Calendar {
  readonly defaultMinutes = boundedInt(process.env.CRM_APPOINTMENT_MINUTES, 30, 240, 5);
  constructor(private readonly store: CrmStore) {}
  private get db() {
    return this.store.database.manager;
  }
  async appointments(actor: Actor, range?: RangeDto, prospect?: string, upcoming = false) {
    if (
      range &&
      (Date.parse(range.to) <= Date.parse(range.from) ||
        Date.parse(range.to) - Date.parse(range.from) > 62 * 86400000)
    )
      throw new BadRequestException('Choisissez une période de 62 jours au plus.');
    return this.db.query<CrmAppointment[]>(
      `SELECT ${appointmentFields} FROM appointments a JOIN prospects p ON p.organization_id=a.organization_id AND p.id=a.prospect_id
      ${publicJoins} WHERE a.organization_id=$1 AND ($2::uuid IS NULL OR a.prospect_id=$2)
      AND ($3::timestamptz IS NULL OR a.ends_at>$3) AND ($4::timestamptz IS NULL OR a.starts_at<$4)
      AND (NOT $5 OR (a.status='SCHEDULED' AND a.ends_at>=now()))
      ORDER BY a.starts_at,a.id LIMIT 150`,
      [actor.org, prospect ?? null, range?.from ?? null, range?.to ?? null, upcoming],
    );
  }
  async reminders(actor: Actor, prospect?: string, upcoming = false, range?: RangeDto) {
    if (
      range &&
      (Date.parse(range.to) <= Date.parse(range.from) ||
        Date.parse(range.to) - Date.parse(range.from) > 62 * 86400000)
    )
      throw new BadRequestException('Choisissez une période de 62 jours au plus.');
    const rows = await this.db.query<
      (CrmReminder & {
        contactStatus: string | null;
        prospectSiret: string | null;
        canCall: boolean;
      })[]
    >(
      `SELECT ${reminderFields} FROM reminders r LEFT JOIN prospects p ON p.organization_id=r.organization_id AND p.id=r.prospect_id
      LEFT JOIN prospect_contacts pc ON pc.organization_id=r.organization_id AND pc.prospect_id=r.prospect_id AND pc.id=r.contact_id
      ${publicJoins} WHERE r.organization_id=$1 AND ($2::uuid IS NULL OR r.prospect_id=$2) AND (NOT $3 OR r.status='OPEN')
      AND ($4::timestamptz IS NULL OR r.due_at >= $4) AND ($5::timestamptz IS NULL OR r.due_at < $5)
      ORDER BY (r.status='OPEN') DESC,r.due_at - CASE r.priority WHEN 'HIGH' THEN interval '2 hours' WHEN 'LOW' THEN interval '-2 hours' ELSE interval '0' END,r.id LIMIT 200`,
      [actor.org, prospect ?? null, upcoming, range?.from ?? null, range?.to ?? null],
    );
    const numbers = rows.flatMap((row) =>
      row.phone && row.prospectSiret ? [row.prospectSiret] : [],
    );
    const lookup = numbers.length
      ? await this.store.blockLookup(this.db, actor.org, [...new Set(numbers)])
      : null;
    return rows.map(({ contactStatus, prospectSiret, canCall, ...row }) => ({
      ...row,
      phone:
        row.kind === 'PHONE' &&
        row.status === 'OPEN' &&
        canCall &&
        contactStatus === 'ACTIVE' &&
        prospectSiret &&
        lookup &&
        !lookup(prospectSiret, row).phone
          ? row.phone
          : null,
    }));
  }
  async opportunities(actor: Actor, prospect: string) {
    return this.db.query<CrmOpportunity[]>(
      `SELECT ${opportunityFields} FROM opportunities WHERE organization_id=$1 AND prospect_id=$2 ORDER BY title,id LIMIT 100`,
      [actor.org, prospect],
    );
  }
  appointment(actor: Actor, prospect: string, input: AppointmentDto, id?: string) {
    return this.store.write(actor, (tx) => this.saveAppointment(tx, actor, prospect, input, id));
  }
  async saveAppointment(
    tx: EntityManager,
    actor: Actor,
    prospect: string,
    input: AppointmentDto,
    id?: string,
  ) {
    const row = await this.store.prospect(tx, actor.org, prospect);
    if (input.contactId) await this.store.contact(tx, actor.org, prospect, input.contactId);
    const assignee = input.assigneeId ?? actor.user;
    if (actor.role === 'SALES' && assignee !== actor.user)
      throw new ConflictException('Attribution réservée aux responsables.');
    await this.store.member(tx, actor.org, assignee);
    if (id) {
      const [old] = await tx.query<{ assignee_id: string }[]>(
        'SELECT assignee_id FROM appointments WHERE organization_id=$1 AND prospect_id=$2 AND id=$3',
        [actor.org, prospect, id],
      );
      if (!old) throw new NotFoundException('Rendez-vous introuvable.');
      if (actor.role === 'SALES' && old.assignee_id !== actor.user)
        throw new ConflictException('Ce rendez-vous appartient à un autre responsable.');
    }
    const endsAt = appointmentEnd(input.startsAt, input.endsAt, this.defaultMinutes);
    const title = clean(input.title);
    if (!title) throw new BadRequestException('Renseignez le motif du rendez-vous.');
    const status = input.status ?? 'SCHEDULED';
    if (
      status === 'SCHEDULED' &&
      (!row.available || row.status === 'DO_NOT_CONTACT' || row.status === 'ARCHIVED')
    ) {
      throw new ConflictException('La prise de rendez-vous est indisponible pour ce prospect.');
    }
    const [clash] =
      status === 'SCHEDULED'
        ? await tx.query<{ id: string }[]>(
            `SELECT id FROM appointments
      WHERE organization_id=$1 AND assignee_id=$2 AND status='SCHEDULED' AND starts_at<$4 AND ends_at>$3 AND ($5::uuid IS NULL OR id<>$5) LIMIT 1`,
            [actor.org, assignee, input.startsAt, endsAt, id ?? null],
          )
        : [];
    if (clash && !input.acceptOverlap)
      throw new ConflictException(
        'Un rendez-vous se chevauche avec ce créneau. Confirmez pour continuer.',
      );
    const values = [
      actor.org,
      prospect,
      input.contactId ?? null,
      assignee,
      title,
      clean(input.description),
      input.startsAt,
      endsAt,
      input.type ?? 'MEETING',
      status,
      clean(input.address),
      clean(input.notes),
    ];
    if (id)
      await tx.query(
        `UPDATE appointments SET contact_id=$3,assignee_id=$4,title=$5,description=$6,starts_at=$7,ends_at=$8,type=$9,status=$10,address=$11,notes=$12,updated_at=now()
      WHERE organization_id=$1 AND prospect_id=$2 AND id=$13`,
        [...values, id],
      );
    else
      [{ id }] = await tx.query<{ id: string }[]>(
        `INSERT INTO appointments(organization_id,prospect_id,contact_id,assignee_id,title,description,starts_at,ends_at,type,status,address,notes)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        values,
      );
    if (status !== 'SCHEDULED')
      await tx.query(
        "DELETE FROM notifications WHERE organization_id=$1 AND resource_id=$2 AND kind='APPOINTMENT' AND read_at IS NULL",
        [actor.org, id],
      );
    else
      await tx.query(
        "DELETE FROM notifications WHERE organization_id=$1 AND resource_id=$2 AND kind='APPOINTMENT' AND read_at IS NULL AND (occurrence<>$3 OR user_id<>$4)",
        [actor.org, id, input.startsAt, assignee],
      );
    await this.store.activity(
      tx,
      actor,
      prospect,
      status === 'DONE'
        ? 'APPOINTMENT_DONE'
        : status === 'CANCELLED'
          ? 'APPOINTMENT_CANCELLED'
          : status === 'NO_SHOW'
            ? 'APPOINTMENT_NO_SHOW'
            : 'APPOINTMENT_SCHEDULED',
    );
    await this.store.syncNext(tx, actor.org, prospect);
    return { id, overlap: !!clash };
  }
  reminder(actor: Actor, prospect: string | null, input: ReminderDto, id?: string) {
    return this.store.write(actor, (tx) => this.saveReminder(tx, actor, prospect, input, id));
  }
  async saveReminder(
    tx: EntityManager,
    actor: Actor,
    prospect: string | null,
    input: ReminderDto,
    id?: string,
  ) {
    const row = prospect ? await this.store.prospect(tx, actor.org, prospect) : null;
    const contact =
      prospect && input.contactId
        ? await this.store.contact(tx, actor.org, prospect, input.contactId)
        : undefined;
    const status = input.status ?? 'OPEN';
    if (input.contactId && !contact)
      throw new BadRequestException('Le contact doit appartenir au prospect.');
    if (input.kind !== 'TASK' && !row)
      throw new BadRequestException('Une relance commerciale requiert un prospect.');
    if (status === 'OPEN' && row && input.kind !== 'TASK')
      await this.store.verifyContactAllowed(tx, actor, row, input.kind, contact);
    const assignee = input.assigneeId ?? actor.user;
    if (actor.role === 'SALES' && assignee !== actor.user)
      throw new ConflictException('Attribution réservée aux responsables.');
    await this.store.member(tx, actor.org, assignee);
    const title = clean(input.title);
    if (!title) throw new BadRequestException('Renseignez le motif de la relance.');
    const values = [
      actor.org,
      prospect,
      input.contactId ?? null,
      assignee,
      title,
      clean(input.description),
      input.kind,
      input.dueAt,
      input.priority ?? 'NORMAL',
      status,
    ];
    if (id) {
      const [old] = await tx.query<{ assignee_id: string }[]>(
        'SELECT assignee_id FROM reminders WHERE organization_id=$1 AND prospect_id IS NOT DISTINCT FROM $2::uuid AND id=$3',
        [actor.org, prospect, id],
      );
      if (!old) throw new NotFoundException('Relance introuvable.');
      if (actor.role === 'SALES' && old.assignee_id !== actor.user)
        throw new ConflictException('Cette relance appartient à un autre responsable.');
      await tx.query(
        `UPDATE reminders SET contact_id=$3,assignee_id=$4,title=$5,description=$6,kind=$7,due_at=$8,
        priority=$9,status=$10,completed_at=CASE WHEN $10='DONE' THEN COALESCE(completed_at,now()) END
        WHERE organization_id=$1 AND prospect_id IS NOT DISTINCT FROM $2::uuid AND id=$11`,
        [...values, id],
      );
    } else {
      [{ id }] = await tx.query<{ id: string }[]>(
        `INSERT INTO reminders(organization_id,prospect_id,contact_id,assignee_id,title,description,kind,due_at,priority,status,completed_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $10='DONE' THEN now() END) RETURNING id`,
        values,
      );
    }
    await tx.query(
      `DELETE FROM notifications WHERE organization_id=$1 AND resource_id=$2 AND kind IN ('REMINDER_DUE','REMINDER_LATE') AND read_at IS NULL
      AND ($5<>'OPEN' OR occurrence<>$3 OR user_id<>$4)`,
      [actor.org, id, input.dueAt, assignee, status],
    );
    await this.store.activity(
      tx,
      actor,
      prospect,
      status === 'DONE'
        ? 'REMINDER_DONE'
        : status === 'CANCELLED'
          ? 'REMINDER_CANCELLED'
          : 'REMINDER_SCHEDULED',
    );
    if (prospect) await this.store.syncNext(tx, actor.org, prospect);
    return { id };
  }
  opportunity(actor: Actor, prospect: string, input: OpportunityDto, id?: string) {
    return this.store.write(actor, async (tx) => {
      await this.store.prospect(tx, actor.org, prospect);
      const assignee = input.assigneeId ?? actor.user;
      if (actor.role === 'SALES' && assignee !== actor.user)
        throw new ConflictException('Attribution réservée aux responsables.');
      await this.store.member(tx, actor.org, assignee);
      const title = clean(input.title);
      if (!title) throw new BadRequestException('Renseignez l’intitulé de l’opportunité.');
      const status = input.status ?? 'DETECTED';
      const signed =
        status === 'WON'
          ? (input.signedOn ??
            new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date()))
          : null;
      const values = [
        actor.org,
        prospect,
        assignee,
        title,
        clean(input.product),
        input.estimate ?? null,
        status,
        input.expectedOn ?? null,
        signed,
        status === 'WON' ? (input.finalAmount ?? null) : null,
        status === 'LOST' ? clean(input.lossReason) : null,
        clean(input.notes),
      ];
      let former: string | null = null;
      if (id) {
        const [old] = await tx.query<{ status: string; assignee_id: string }[]>(
          'SELECT status,assignee_id FROM opportunities WHERE organization_id=$1 AND prospect_id=$2 AND id=$3',
          [actor.org, prospect, id],
        );
        if (!old) throw new NotFoundException('Opportunité introuvable.');
        if (actor.role === 'SALES' && old.assignee_id !== actor.user)
          throw new ConflictException('Cette opportunité appartient à un autre responsable.');
        former = old.status;
        await tx.query(
          `UPDATE opportunities SET assignee_id=$3,title=$4,product=$5,estimate=$6,status=$7,expected_on=$8,signed_on=$9,final_amount=$10,loss_reason=$11,notes=$12
          WHERE organization_id=$1 AND prospect_id=$2 AND id=$13`,
          [...values, id],
        );
      } else {
        [{ id }] = await tx.query<{ id: string }[]>(
          `INSERT INTO opportunities(organization_id,prospect_id,assignee_id,title,product,estimate,status,expected_on,signed_on,final_amount,loss_reason,notes)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          values,
        );
      }
      if (!former) await this.store.activity(tx, actor, prospect, 'OPPORTUNITY_ADDED');
      if (status === 'QUOTE' && former !== status) {
        await tx.query(
          `INSERT INTO notifications(organization_id,user_id,kind,resource_id,occurrence,title,target)
          VALUES($1,$2,'OPPORTUNITY_ACTION',$3,'epoch','Suivre le devis envoyé','/app/prospects/'||$4::uuid)
          ON CONFLICT DO NOTHING`,
          [actor.org, assignee, id, prospect],
        );
      }
      if (
        former !== status &&
        (former || status === 'WON' || status === 'LOST' || status === 'QUOTE')
      ) {
        await this.store.activity(
          tx,
          actor,
          prospect,
          status === 'WON'
            ? 'OPPORTUNITY_WON'
            : status === 'LOST'
              ? 'OPPORTUNITY_LOST'
              : status === 'QUOTE'
                ? 'QUOTE_SENT'
                : 'OPPORTUNITY_STATUS',
          { to: status },
        );
      }
      return { id };
    });
  }
}
