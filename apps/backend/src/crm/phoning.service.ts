import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { CrmContact, CrmSession } from '@prospection/shared';
import type { EntityManager } from 'typeorm';
import { Calendar } from './calendar.service.js';
import {
  type Actor,
  type ContactKey,
  CrmStore,
  displayName,
  publicJoins,
  restricted,
} from './crm-store.js';
import type { CallDto, SessionActionDto, SessionDto, SessionPhoneDto } from './crm.dto.js';
import { canonicalPhone, outcomeStatus } from './crm-rules.js';
import { clean, Prospects } from './prospects.service.js';

@Injectable()
export class Phoning {
  constructor(
    private readonly store: CrmStore,
    private readonly calendar: Calendar,
    private readonly prospects: Prospects,
  ) {}
  private get db() {
    return this.store.database.manager;
  }
  async sessions(actor: Actor) {
    return this.db.query<
      Pick<
        CrmSession,
        'id' | 'status' | 'startedAt' | 'endedAt' | 'listIds' | 'total' | 'pending'
      >[]
    >(
      `SELECT s.id,s.status,s.started_at AS "startedAt",s.ended_at AS "endedAt",s.source_lists AS "listIds", item.total,item.pending
      FROM phoning_sessions s CROSS JOIN LATERAL (
        SELECT count(*)::int AS total,count(*) FILTER(WHERE i.status='PENDING')::int AS pending
        FROM phoning_session_items i WHERE i.organization_id=s.organization_id AND i.session_id=s.id
      ) item WHERE s.organization_id=$1 AND s.owner_id=$2 ORDER BY (s.status='FINISHED'),s.started_at DESC LIMIT 50`,
      [actor.org, actor.user],
    );
  }
  async state(actor: Actor, id: string): Promise<CrmSession> {
    const [session] = await this.db.query<CrmSession[]>(
      `SELECT id,owner_id AS "ownerId",status,started_at AS "startedAt",ended_at AS "endedAt",without_phone AS "withoutPhone",
      source_lists AS "listIds",(SELECT count(*)::int FROM calls WHERE organization_id=$1 AND session_id=$3) AS calls
      FROM phoning_sessions WHERE organization_id=$1 AND owner_id=$2 AND id=$3`,
      [actor.org, actor.user, id],
    );
    if (!session) throw new NotFoundException('Session introuvable.');
    const [counts] = await this.db.query<
      { done: number; skipped: number; pending: number; total: number }[]
    >(
      `SELECT count(*)::int AS total,
      count(*) FILTER(WHERE status='PENDING')::int AS pending,count(*) FILTER(WHERE status='DONE')::int AS done,count(*) FILTER(WHERE status='SKIPPED')::int AS skipped
      FROM phoning_session_items WHERE organization_id=$1 AND session_id=$2`,
      [actor.org, id],
    );
    const [current] = await this.db.query<NonNullable<CrmSession['current']>[]>(
      `SELECT id AS "itemId",prospect_id AS "prospectId" FROM phoning_session_items
      WHERE organization_id=$1 AND session_id=$2 AND status='PENDING' ORDER BY position LIMIT 1`,
      [actor.org, id],
    );
    const processed = await this.db.query<CrmSession['processed']>(
      `SELECT i.id,i.prospect_id AS "prospectId",${displayName} AS name,i.outcome
      FROM phoning_session_items i JOIN prospects p ON p.organization_id=i.organization_id AND p.id=i.prospect_id ${publicJoins}
      WHERE i.organization_id=$1 AND i.session_id=$2 AND i.status<>'PENDING' ORDER BY i.position DESC LIMIT 50`,
      [actor.org, id],
    );
    return { ...session, ...counts, current: current ?? null, processed };
  }
  private async selection(tx: EntityManager, actor: Actor, input: SessionDto) {
    const ids = [...new Set(input.ids ?? [])],
      lists = [...new Set(input.listIds ?? [])],
      stats = [...new Set(input.statuses ?? [])];
    if (!ids.length && !lists.length && !stats.length)
      throw new BadRequestException('Sélectionnez une liste, des prospects ou un statut.');
    if (ids.length) {
      const [row] = await tx.query<{ total: number }[]>(
        'SELECT count(*)::int AS total FROM prospects WHERE organization_id=$1 AND id=ANY($2::uuid[])',
        [actor.org, ids],
      );
      if (row.total !== ids.length) throw new NotFoundException('Un prospect est introuvable.');
    }
    if (lists.length) {
      const [row] = await tx.query<{ total: number }[]>(
        'SELECT count(*)::int AS total FROM prospect_lists WHERE organization_id=$1 AND id=ANY($2::uuid[])',
        [actor.org, lists],
      );
      if (row.total !== lists.length) throw new NotFoundException('Une liste est introuvable.');
    }
    const candidates = await tx.query<
      { id: string; siret: string; blocked: boolean; contacts: ContactKey[]; done: boolean }[]
    >(
      `WITH treated AS (
        SELECT DISTINCT i.prospect_id FROM phoning_sessions s
        JOIN phoning_session_items i ON s.organization_id=i.organization_id AND s.id=i.session_id
        WHERE s.organization_id=$1 AND s.owner_id=$5 AND i.status='DONE'
      )
      SELECT p.id,p.siret,
      (c.siren IS NULL OR p.status IN ('DO_NOT_CONTACT','ARCHIVED') OR ${restricted('PHONE')}) AS blocked,
      coalesce(pc.contacts,'[]') AS contacts,treated.prospect_id IS NOT NULL AS done
      FROM prospects p ${publicJoins} LEFT JOIN treated ON treated.prospect_id=p.id
      LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',pc.id,'phone',pc.phone,'email',NULL,'status',pc.status)) AS contacts
       FROM prospect_contacts pc WHERE pc.organization_id=p.organization_id AND pc.prospect_id=p.id AND pc.phone IS NOT NULL AND pc.status='ACTIVE') pc ON true
      WHERE p.organization_id=$1 AND (
        p.id=ANY($2::uuid[]) OR (cardinality($2::uuid[])=0 AND (
          (cardinality($3::uuid[])=0 OR EXISTS(SELECT 1 FROM prospect_list_members l WHERE l.organization_id=$1 AND l.prospect_id=p.id AND l.list_id=ANY($3::uuid[])))
            AND (cardinality($4::text[])=0 OR p.status=ANY($4::text[])))))
      ORDER BY done,(p.last_contact IS NOT NULL),(CASE p.priority WHEN 'HIGH' THEN 0 WHEN 'NORMAL' THEN 1 ELSE 2 END),p.next_action NULLS LAST,p.added_at,p.id LIMIT $6`,
      [actor.org, ids, lists, stats, actor.user, lists.length ? 5000 : 501],
    );
    if (!lists.length && candidates.length > 500)
      throw new PayloadTooLargeException('Sélectionnez 500 prospects au plus.');
    const lookup = await this.store.blockLookup(
      tx,
      actor.org,
      candidates.map((row) => row.siret),
    );
    const accepted: string[] = [];
    let withPhone = 0,
      withoutPhone = 0,
      opposed = 0,
      unavailable = 0,
      alreadyTreated = 0;
    for (const row of candidates) {
      if (row.done) alreadyTreated++;
      if (row.blocked) {
        const blocks = lookup(row.siret);
        if (blocks.phone) opposed++;
        else unavailable++;
        continue;
      }
      let available = false;
      for (const contact of row.contacts) {
        if (!lookup(row.siret, contact).phone) {
          available = true;
          break;
        }
      }
      if (available) {
        withPhone++;
        accepted.push(row.id);
      } else if (row.contacts.length) {
        opposed++;
      } else {
        withoutPhone++;
        if (input.includeWithoutPhone !== false) accepted.push(row.id);
      }
    }
    return {
      accepted: accepted.slice(0, 500),
      withPhone,
      withoutPhone,
      opposed,
      unavailable,
      alreadyTreated,
      total: candidates.length,
      lists,
    };
  }
  async preview(actor: Actor, input: SessionDto) {
    const { total, withPhone, withoutPhone, opposed, unavailable, alreadyTreated } =
      await this.selection(this.db, actor, input);
    return { total, withPhone, withoutPhone, opposed, unavailable, alreadyTreated };
  }
  async start(actor: Actor, input: SessionDto) {
    const id = await this.store.write(actor, async (tx) => {
      if (input.requestId) {
        const [retry] = await tx.query<{ id: string }[]>(
          'SELECT id FROM phoning_sessions WHERE organization_id=$1 AND owner_id=$2 AND start_request_id=$3',
          [actor.org, actor.user, input.requestId],
        );
        if (retry) return retry.id;
      }
      const selectedLists = [...new Set(input.listIds ?? [])];
      const matching =
        selectedLists.length && !input.ids?.length
          ? await tx.query<{ id: string }[]>(
              `SELECT id FROM phoning_sessions WHERE organization_id=$1 AND owner_id=$2
           AND status<>'FINISHED' AND source_lists @> $3::uuid[] AND source_lists <@ $3::uuid[]
           ORDER BY started_at DESC`,
              [actor.org, actor.user, selectedLists],
            )
          : [];
      if (matching.length && !input.restart) return matching[0].id;
      const selected = await this.selection(tx, actor, input);
      if (!selected.accepted.length)
        throw new BadRequestException('Aucun prospect disponible pour cette session.');
      const [existing] = await tx.query<{ id: string }[]>(
        "SELECT id FROM phoning_sessions WHERE organization_id=$1 AND owner_id=$2 AND status='ACTIVE' LIMIT 1",
        [actor.org, actor.user],
      );
      if (existing && !selectedLists.length && !input.requestId)
        throw new ConflictException('Mettez en pause ou terminez la session active.');
      if (matching.length)
        await tx.query(
          "UPDATE phoning_sessions SET status='FINISHED',ended_at=now() WHERE organization_id=$1 AND owner_id=$2 AND id=ANY($3::uuid[])",
          [actor.org, actor.user, matching.map((session) => session.id)],
        );
      if (existing && !matching.some((session) => session.id === existing.id))
        await tx.query(
          "UPDATE phoning_sessions SET status='PAUSED' WHERE organization_id=$1 AND id=$2",
          [actor.org, existing.id],
        );
      const [session] = await tx.query<{ id: string }[]>(
        'INSERT INTO phoning_sessions(organization_id,owner_id,without_phone,source_lists,start_request_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [actor.org, actor.user, selected.withoutPhone, selected.lists, input.requestId ?? null],
      );
      await tx.query(
        `INSERT INTO phoning_session_items(organization_id,session_id,prospect_id,position)
        SELECT $1,$2,id,pos FROM unnest($3::uuid[]) WITH ORDINALITY AS p(id,pos)`,
        [actor.org, session.id, selected.accepted],
      );
      return session.id;
    });
    return this.state(actor, id);
  }
  private async held(tx: EntityManager, actor: Actor, id: string) {
    const [row] = await tx.query<{ status: CrmSession['status'] }[]>(
      'SELECT status FROM phoning_sessions WHERE organization_id=$1 AND owner_id=$2 AND id=$3',
      [actor.org, actor.user, id],
    );
    if (!row) throw new NotFoundException('Session introuvable.');
    return row.status;
  }
  private async current(tx: EntityManager, org: string, id: string) {
    const [item] = await tx.query<{ id: string; prospect_id: string }[]>(
      `SELECT id,prospect_id FROM phoning_session_items
      WHERE organization_id=$1 AND session_id=$2 AND status='PENDING' ORDER BY position LIMIT 1`,
      [org, id],
    );
    return item;
  }
  private async finishEmpty(tx: EntityManager, org: string, id: string) {
    if (!(await this.current(tx, org, id)))
      await tx.query(
        "UPDATE phoning_sessions SET status='FINISHED',ended_at=now() WHERE organization_id=$1 AND id=$2",
        [org, id],
      );
  }
  async change(actor: Actor, id: string, input: SessionActionDto) {
    await this.store.write(actor, async (tx) => {
      const state = await this.held(tx, actor, id);
      if (input.action === 'REVISIT') {
        const restored = await tx.query<{ id: string }[]>(
          `WITH restored AS (
            UPDATE phoning_session_items SET status='PENDING',
              position=(SELECT min(position)-1 FROM phoning_session_items WHERE organization_id=$1 AND session_id=$2)
            WHERE organization_id=$1 AND session_id=$2 AND id=$3 AND status='SKIPPED' RETURNING id
          ) SELECT id FROM restored`,
          [actor.org, id, input.itemId],
        );
        if (!restored.length) throw new ConflictException('Ce prospect a déjà été traité.');
        await this.activate(tx, actor, id);
        return;
      }
      if (state === 'FINISHED') return;
      if (input.action === 'SKIP') {
        const current = await this.current(tx, actor.org, id);
        if (state !== 'ACTIVE' || !current || current.id !== input.itemId)
          throw new ConflictException('Le prospect courant a changé.');
        await tx.query(
          "UPDATE phoning_session_items SET status='SKIPPED' WHERE organization_id=$1 AND id=$2",
          [actor.org, current.id],
        );
        await this.finishEmpty(tx, actor.org, id);
        return;
      }
      if (input.action === 'RESUME') {
        await this.activate(tx, actor, id);
        return;
      }
      const next = input.action === 'PAUSE' ? 'PAUSED' : 'FINISHED';
      await tx.query(
        "UPDATE phoning_sessions SET status=$3,ended_at=CASE WHEN $3='FINISHED' THEN now() END WHERE organization_id=$1 AND id=$2",
        [actor.org, id, next],
      );
    });
    return this.state(actor, id);
  }
  private async activate(tx: EntityManager, actor: Actor, id: string) {
    await tx.query(
      "UPDATE phoning_sessions SET status=CASE WHEN id=$3 THEN 'ACTIVE' ELSE 'PAUSED' END,ended_at=NULL WHERE organization_id=$1 AND owner_id=$2 AND (id=$3 OR status='ACTIVE')",
      [actor.org, actor.user, id],
    );
  }
  async phone(actor: Actor, id: string, input: SessionPhoneDto) {
    return this.store.write(actor, async (tx) => {
      const state = await this.held(tx, actor, id);
      const item = await this.current(tx, actor.org, id);
      if (state !== 'ACTIVE' || !item || item.id !== input.itemId)
        throw new ConflictException('Le prospect courant a changé.');
      const [contact] = await tx.query<CrmContact[]>(
        `SELECT id,first_name AS "firstName",last_name AS "lastName",job_title AS "jobTitle",phone,
          email,is_primary AS "primary",source,status
         FROM prospect_contacts WHERE organization_id=$1 AND prospect_id=$2 AND id=$3`,
        [actor.org, item.prospect_id, input.contactId ?? null],
      );
      if (input.contactId && !contact) throw new NotFoundException('Contact introuvable.');
      const prospect = await this.store.prospect(tx, actor.org, item.prospect_id);
      if (
        contact?.status === 'INACTIVE' ||
        (contact?.phone && (await this.store.blocks(tx, actor.org, prospect.siret, contact)).phone)
      )
        throw new ConflictException('Téléphone indisponible pour ce contact.');
      const phone = clean(input.phone)!;
      if (!/^\+?\d{6,15}$/.test(canonicalPhone(phone)))
        throw new BadRequestException('Renseignez un numéro de téléphone valide.');
      if (contact?.phone && canonicalPhone(contact.phone) === canonicalPhone(phone)) {
        await this.store.verifyContactAllowed(tx, actor, prospect, 'PHONE', contact);
        return { id: contact.id };
      }
      await this.store.verifyContactAllowed(tx, actor, prospect, 'PHONE', {
        id: contact?.id ?? '',
        phone,
        email: contact?.email ?? null,
        status: 'ACTIVE',
      });
      if (!contact) {
        const existing = await tx.query<ContactKey[]>(
          "SELECT id,phone,email,status FROM prospect_contacts WHERE organization_id=$1 AND prospect_id=$2 AND phone IS NOT NULL AND status='ACTIVE'",
          [actor.org, item.prospect_id],
        );
        const known = existing.find(
          (stored) => stored.phone && canonicalPhone(stored.phone) === canonicalPhone(phone),
        );
        if (known) {
          await this.store.verifyContactAllowed(tx, actor, prospect, 'PHONE', known);
          return { id: known.id };
        }
        const [summary] = await tx.query<{ total: number; hasPrimary: boolean }[]>(
          `SELECT count(*)::int AS total,coalesce(bool_or(is_primary),false) AS "hasPrimary"
           FROM prospect_contacts WHERE organization_id=$1 AND prospect_id=$2`,
          [actor.org, item.prospect_id],
        );
        if (summary.total >= 100)
          throw new PayloadTooLargeException('Cent contacts au maximum par prospect.');
        return this.prospects.saveContact(tx, actor, item.prospect_id, {
          phone,
          primary: !summary.hasPrimary,
        });
      }
      return this.prospects.saveContact(
        tx,
        actor,
        item.prospect_id,
        { ...contact, phone, status: 'ACTIVE' },
        contact.id,
      );
    });
  }
  async log(actor: Actor, input: CallDto, reference: { prospect?: string; session?: string }) {
    const id = await this.store.write(actor, async (tx) => {
      if (input.noCall && (!reference.session || input.outcome !== 'WRONG_NUMBER'))
        throw new BadRequestException(
          'Le résultat sans appel est réservé aux numéros introuvables ou incorrects.',
        );
      if (reference.session) await this.held(tx, actor, reference.session);
      const [skipped] = await tx.query<{ id: string; sessionId: string; userId: string }[]>(
        `SELECT i.id,i.session_id AS "sessionId",s.owner_id AS "userId" FROM phoning_session_items i
        JOIN phoning_sessions s ON s.organization_id=i.organization_id AND s.id=i.session_id
        WHERE i.organization_id=$1 AND i.no_call_request_id=$2`,
        [actor.org, input.requestId],
      );
      if (skipped) {
        if (
          !input.noCall ||
          skipped.userId !== actor.user ||
          skipped.sessionId !== reference.session ||
          skipped.id !== input.itemId
        )
          throw new ConflictException('Identifiant de confirmation déjà utilisé.');
        return skipped.id;
      }
      const [already] = await tx.query<
        {
          id: string;
          session_id: string | null;
          prospect_id: string;
          item_id: string | null;
          user_id: string;
        }[]
      >(
        'SELECT id,session_id,prospect_id,item_id,user_id FROM calls WHERE organization_id=$1 AND request_id=$2',
        [actor.org, input.requestId],
      );
      if (already) {
        if (
          input.noCall ||
          already.user_id !== actor.user ||
          (reference.session &&
            (already.session_id !== reference.session || already.item_id !== input.itemId)) ||
          (reference.prospect && already.prospect_id !== reference.prospect)
        )
          throw new ConflictException('Identifiant de confirmation déjà utilisé.');
        return already.id;
      }
      let prospectId = reference.prospect;
      if (reference.session) {
        const status = await this.held(tx, actor, reference.session);
        const item = await this.current(tx, actor.org, reference.session);
        if (status !== 'ACTIVE' || !item || item.id !== input.itemId)
          throw new ConflictException('Le prospect courant a changé.');
        prospectId = item.prospect_id;
      }
      if (!prospectId) throw new BadRequestException('Prospect requis.');
      const prospect = await this.store.prospect(tx, actor.org, prospectId);
      const contact = input.contactId
        ? await this.store.contact(tx, actor.org, prospectId, input.contactId)
        : undefined;
      await this.store.verifyContactAllowed(tx, actor, prospect, 'PHONE', contact);
      if (input.noCall) {
        await this.store.activity(tx, actor, prospectId, 'PHONE_UNAVAILABLE', {
          note: clean(input.note) ?? '',
        });
        await tx.query(
          "UPDATE phoning_session_items SET status='DONE',outcome=$3,no_call_request_id=$4 WHERE organization_id=$1 AND id=$2",
          [actor.org, input.itemId, input.outcome, input.requestId],
        );
        await this.finishEmpty(tx, actor.org, reference.session!);
        return input.itemId!;
      }
      if (!contact?.phone)
        throw new BadRequestException('Sélectionnez un contact avec un numéro professionnel.');
      if (input.outcome === 'DO_NOT_CONTACT') {
        if (!input.confirmOpposition || !input.channel)
          throw new BadRequestException('Confirmez l’opposition et son périmètre.');
        await this.store.suppress(
          tx,
          actor,
          prospect,
          input.channel,
          clean(input.note) ?? 'Demande confirmée par le commercial',
          input.contactOnly ? contact.id : null,
        );
      }
      if (input.outcome === 'CALL_BACK' && !input.nextDue)
        throw new BadRequestException('Indiquez la date du rappel.');
      if (input.outcome === 'APPOINTMENT' && !input.appointment)
        throw new BadRequestException('Renseignez le rendez-vous.');
      if (input.outcome === 'APPOINTMENT' && input.appointment)
        await this.calendar.saveAppointment(tx, actor, prospectId, {
          ...input.appointment,
          status: 'SCHEDULED',
          contactId: input.contactId,
        });
      const due = ['NO_ANSWER', 'CALL_BACK'].includes(input.outcome) ? input.nextDue : null;
      if (due) {
        if (Date.parse(due) <= Date.now())
          throw new BadRequestException('Le rappel doit être planifié dans le futur.');
        await this.calendar.saveReminder(tx, actor, prospectId, {
          contactId: input.contactId,
          title: 'Rappel téléphonique',
          kind: 'PHONE',
          dueAt: due,
        });
      }
      if (input.outcome === 'WRONG_NUMBER' && contact)
        await tx.query(
          "UPDATE prospect_contacts SET status='WRONG_NUMBER' WHERE organization_id=$1 AND id=$2",
          [actor.org, contact.id],
        );
      const next = outcomeStatus[input.outcome];
      if (next) await this.store.status(tx, actor, prospect, next);
      const [row] = await tx.query<{ id: string }[]>(
        `INSERT INTO calls(organization_id,prospect_id,contact_id,user_id,session_id,item_id,request_id,outcome,duration_seconds,note,next_due_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [
          actor.org,
          prospectId,
          input.contactId ?? null,
          actor.user,
          reference.session ?? null,
          reference.session ? input.itemId : null,
          input.requestId,
          input.outcome,
          input.duration ?? null,
          clean(input.note),
          due ?? null,
        ],
      );
      await tx.query(
        'UPDATE prospects SET last_contact=now(),updated_at=now() WHERE organization_id=$1 AND id=$2',
        [actor.org, prospectId],
      );
      await this.store.activity(tx, actor, prospectId, 'CALL', { outcome: input.outcome });
      if (reference.session) {
        await tx.query(
          "UPDATE phoning_session_items SET status='DONE',outcome=$3 WHERE organization_id=$1 AND id=$2",
          [actor.org, input.itemId, input.outcome],
        );
        await this.finishEmpty(tx, actor.org, reference.session);
      }
      return row.id;
    });
    return { id, session: reference.session ? await this.state(actor, reference.session) : null };
  }
  history(actor: Actor, prospect: string) {
    return this.db.query<{ id: string; outcome: string; calledAt: string; note: string | null }[]>(
      `SELECT id,outcome,called_at AS "calledAt",note
      FROM calls WHERE organization_id=$1 AND prospect_id=$2 ORDER BY called_at DESC LIMIT 100`,
      [actor.org, prospect],
    );
  }
}
