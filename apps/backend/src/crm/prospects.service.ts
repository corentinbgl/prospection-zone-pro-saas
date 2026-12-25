import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type {
  CrmBatch,
  CrmContact,
  CrmList,
  CrmNote,
  CrmPage,
  Prospect,
} from '@prospection/shared';
import type { EntityManager } from 'typeorm';
import { PublicDirectory, publiclyAvailable } from '../search/public-directory.js';
import { SearchResults } from '../search/search-results.service.js';
import { type Actor, CrmStore, displayName, publicJoins, restricted } from './crm-store.js';
import type {
  BatchDto,
  ContactDto,
  ListDto,
  PageDto,
  ProspectDto,
  SearchAddDto,
} from './crm.dto.js';
import { countsUnder20 } from '../search/search-criteria.js';
import { Usage } from '../billing/usage.service.js';

const listObject = `jsonb_build_object('id',l.id,'name',l.name,'description',l.description,'color',l.color,'size',0)`;
export const prospectColumns = `p.id,p.siret,${displayName} AS name,
 CASE WHEN c.siren IS NOT NULL THEN e.profile->>'communeName' END AS town,
 CASE WHEN c.siren IS NOT NULL THEN e.profile->>'address' END AS address,
 CASE WHEN c.siren IS NOT NULL THEN c.profile->>'naf' END AS naf,
 CASE WHEN c.siren IS NOT NULL THEN e.profile->>'workforce' END AS workforce,
 p.status,p.priority,p.source,p.assignee_id AS "assigneeId",p.added_at AS "addedAt",p.last_contact AS "lastContact",
 p.next_action AS "nextAction",p.archived_at AS "archivedAt",c.siren IS NOT NULL AS "publicAvailable",
 ${restricted('PHONE')} AS "phoneBlocked",${restricted('EMAIL')} AS "emailBlocked",
 COALESCE((SELECT jsonb_agg(${listObject} ORDER BY l.name,l.id) FROM prospect_list_members m JOIN prospect_lists l
 ON l.organization_id=m.organization_id AND l.id=m.list_id WHERE m.organization_id=p.organization_id AND m.prospect_id=p.id),'[]') AS lists`;
const sorts = {
  name: displayName,
  added: 'p.added_at',
  last: 'p.last_contact',
  next: 'p.next_action',
  priority: "CASE p.priority WHEN 'HIGH' THEN 0 WHEN 'NORMAL' THEN 1 ELSE 2 END",
};
const contactFields = `id,first_name AS "firstName",last_name AS "lastName",job_title AS "jobTitle",phone,email,
 is_primary AS "primary",source,verified_on AS "verifiedOn",status`;
type ContactRow = Omit<CrmContact, 'phoneBlocked' | 'emailBlocked'>;
export function clean(value: string | null | undefined) {
  return value?.trim() || null;
}

@Injectable()
export class Prospects {
  constructor(
    private readonly store: CrmStore,
    private readonly search: SearchResults,
    private readonly directory: PublicDirectory,
    private readonly consumption: Usage,
  ) {}
  private get db() {
    return this.store.database.manager;
  }
  async page(actor: Actor, query: PageDto): Promise<CrmPage> {
    const args: unknown[] = [actor.org];
    const clauses = ['p.organization_id=$1'];
    function bind(sql: string, value: unknown) {
      args.push(value);
      clauses.push(sql.replace('?', '$' + args.length));
    }
    if (query.q?.trim())
      bind(`strpos(lower(concat_ws(' ',p.siret,${displayName})),lower(?))>0`, query.q.trim());
    if (query.pipeline === 'true' && query.status === 'TO_CONTACT')
      clauses.push("p.status IN ('NEW','TO_CONTACT','NO_ANSWER','FOLLOW_UP')");
    else if (query.pipeline === 'true' && query.status === 'LOST')
      clauses.push("p.status IN ('LOST','DECLINED')");
    else if (query.status) bind('p.status=?', query.status);
    if (query.archived === 'true' || query.status === 'ARCHIVED')
      clauses.push('p.archived_at IS NOT NULL');
    else if (!query.archived || query.archived === 'false') clauses.push('p.archived_at IS NULL');
    if (query.priority) bind('p.priority=?', query.priority);
    if (query.listId)
      bind(
        'EXISTS(SELECT 1 FROM prospect_list_members m WHERE m.organization_id=p.organization_id AND m.prospect_id=p.id AND m.list_id=?)',
        query.listId,
      );
    if (query.town?.trim())
      bind(
        "c.siren IS NOT NULL AND strpos(lower(e.profile->>'communeName'),lower(?))>0",
        query.town.trim(),
      );
    if (query.naf?.trim())
      bind("c.siren IS NOT NULL AND lower(c.profile->>'naf')=lower(?)", query.naf.trim());
    if (query.workforce === 'unknown')
      clauses.push("c.siren IS NOT NULL AND e.profile->>'workforce' IS NULL");
    else if (query.workforce)
      bind(
        "c.siren IS NOT NULL AND e.profile->>'workforce'=ANY(?::text[])",
        query.workforce === '0-19' ? countsUnder20 : [query.workforce],
      );
    if (query.addedFrom)
      bind("p.added_at >= (?::date::timestamp AT TIME ZONE 'Europe/Paris')", query.addedFrom);
    if (query.lastFrom)
      bind("p.last_contact >= (?::date::timestamp AT TIME ZONE 'Europe/Paris')", query.lastFrom);
    if (query.nextUntil)
      bind("p.next_action < ((?::date+1)::timestamp AT TIME ZONE 'Europe/Paris')", query.nextUntil);
    if (query.hasContact)
      clauses.push(`${query.hasContact === 'false' ? 'NOT ' : ''}EXISTS(SELECT 1 FROM prospect_contacts pc
      WHERE pc.organization_id=p.organization_id AND pc.prospect_id=p.id AND pc.status='ACTIVE' AND (pc.phone IS NOT NULL OR pc.email IS NOT NULL))`);
    if (query.hasAppointment)
      clauses.push(
        `${query.hasAppointment === 'false' ? 'NOT ' : ''}EXISTS(SELECT 1 FROM appointments ca WHERE ca.organization_id=p.organization_id AND ca.prospect_id=p.id AND ca.status='SCHEDULED')`,
      );
    if (query.hasReminder)
      clauses.push(
        `${query.hasReminder === 'false' ? 'NOT ' : ''}EXISTS(SELECT 1 FROM reminders cr WHERE cr.organization_id=p.organization_id AND cr.prospect_id=p.id AND cr.status='OPEN')`,
      );
    const scope = `FROM prospects p ${publicJoins} WHERE ${clauses.join(' AND ')}`;
    const grouped = await this.db.query<{ status: Prospect['status']; count: number }[]>(
      `SELECT p.status,count(*)::int AS count ${scope} GROUP BY p.status`,
      args,
    );
    const page = query.page ?? 1;
    const size = query.size ?? 25;
    const rows = await this.db.query<Prospect[]>(
      `SELECT ${prospectColumns} ${scope} ORDER BY ${sorts[query.sort ?? 'added']} ${query.direction === 'asc' ? 'ASC' : 'DESC'} NULLS LAST,p.id
       LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, size, (page - 1) * size],
    );
    return {
      rows,
      page,
      size,
      total: grouped.reduce((sum, row) => sum + row.count, 0),
      counts: Object.fromEntries(grouped.map((row) => [row.status, row.count])),
    };
  }
  async detail(actor: Actor, id: string) {
    const [prospect] = await this.db.query<Prospect[]>(
      `SELECT ${prospectColumns} FROM prospects p ${publicJoins} WHERE p.organization_id=$1 AND p.id=$2`,
      [actor.org, id],
    );
    if (!prospect) throw new NotFoundException('Prospect introuvable.');
    const [business, contacts, notes, activity, suppressions] = await Promise.all([
      this.directory.detail(prospect.siret),
      this.contacts(actor, id, prospect.siret),
      this.db.query<CrmNote[]>(
        `SELECT n.id,n.author_id AS "authorId",concat_ws(' ',u.first_name,u.last_name) AS author,n.content,n.created_at AS "createdAt",n.updated_at AS "updatedAt"
        FROM prospect_notes n LEFT JOIN users u ON u.id=n.author_id WHERE n.organization_id=$1 AND n.prospect_id=$2 ORDER BY n.created_at DESC LIMIT 100`,
        [actor.org, id],
      ),
      this.activity(actor, id),
      this.db.query<{ id: string; channel: string; contact: boolean }[]>(
        `SELECT id,channel,fingerprint<>'' AS contact FROM suppression_lists
        WHERE organization_id=$1 AND siret=$2 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100`,
        [actor.org, prospect.siret],
      ),
    ]);
    return { prospect, business, contacts, notes, activity, suppressions };
  }
  activity(actor: Actor, id?: string) {
    return this.db.query<import('@prospection/shared').CrmActivity[]>(
      `SELECT a.id,a.prospect_id AS "prospectId",a.kind,concat_ws(' ',u.first_name,u.last_name) AS author,a.happened_at AS "happenedAt",a.details
      FROM activities a LEFT JOIN users u ON u.id=a.author_id WHERE a.organization_id=$1
      AND ($2::uuid IS NULL OR a.prospect_id=$2) ORDER BY a.happened_at DESC LIMIT 100`,
      [actor.org, id ?? null],
    );
  }
  async contacts(actor: Actor, id: string, siret: string) {
    const rows = await this.db.query<ContactRow[]>(
      `SELECT ${contactFields} FROM prospect_contacts WHERE organization_id=$1 AND prospect_id=$2
      ORDER BY is_primary DESC,last_name NULLS LAST,id LIMIT 100`,
      [actor.org, id],
    );
    const lookup = await this.store.blockLookup(this.db, actor.org, [siret]);
    return rows.map((row) => {
      const blocked = lookup(siret, row);
      return {
        ...row,
        phoneBlocked: blocked.phone || row.status !== 'ACTIVE',
        emailBlocked: blocked.email || row.status === 'INACTIVE',
      };
    });
  }
  async searchFlags(actor: Actor, sirets: string[]) {
    return this.db.query<{ id: string; siret: string }[]>(
      'SELECT id,siret FROM prospects WHERE organization_id=$1 AND siret=ANY($2::text[])',
      [actor.org, sirets],
    );
  }
  async addSearch(actor: Actor, job: string, input: SearchAddDto) {
    const requested = input.scope === 'selected' ? [...new Set(input.sirets ?? [])] : undefined;
    if (requested?.length === 0) throw new BadRequestException('Sélectionnez des établissements.');
    const ids = await this.search.identifiers(actor.org, job, input, 501, requested);
    if (ids.length > 500)
      throw new PayloadTooLargeException('Affinez les filtres à 500 établissements au plus.');
    return this.store.write(actor, async (tx) => {
      let list = input.listId ?? null;
      if (input.listName?.trim()) {
        if (actor.role === 'SALES')
          throw new ConflictException('Un responsable peut créer une nouvelle liste.');
        list = (await this.createList(tx, actor, { name: input.listName })).id;
      }
      const result = await this.insert(tx, actor, ids, 'SEARCH', list);
      return {
        ...result,
        excluded: result.excluded + (requested?.length ?? ids.length) - ids.length,
      };
    });
  }
  async insert(
    tx: EntityManager,
    actor: Actor,
    sirets: string[],
    source: 'SEARCH' | 'IMPORT',
    list: string | null = null,
  ): Promise<CrmBatch> {
    if (list) await this.store.list(tx, actor.org, list);
    const allowed = await this.importEligibility(tx, actor.org, sirets);
    const eligible = allowed.map((row) => row.siret);
    const added = await tx.query<{ id: string; siret: string }[]>(
      `INSERT INTO prospects(organization_id,siret,creator_id,source)
      SELECT $1,siret,$2,$4 FROM unnest($3::text[]) AS siret ON CONFLICT(organization_id,siret) DO NOTHING RETURNING id,siret`,
      [actor.org, actor.user, eligible, source],
    );
    await this.consumption.acquire(
      tx,
      actor.org,
      actor.user,
      added.map((row) => row.siret),
      source === 'IMPORT' ? 'IMPORT' : 'CRM',
    );
    const newIds = added.map((row) => row.id);
    await tx.query(
      `INSERT INTO activities(organization_id,prospect_id,author_id,kind)
       SELECT $1,id,$2,'ADDED' FROM unnest($3::uuid[]) AS id`,
      [actor.org, actor.user, newIds],
    );
    await tx.query(
      `INSERT INTO crm_usage_events(organization_id,user_id,event,event_key) SELECT $1,$2,'PROSPECT_ADDED',id
       FROM unnest($3::uuid[]) AS id ON CONFLICT DO NOTHING`,
      [actor.org, actor.user, newIds],
    );
    let linked = 0;
    if (list) {
      const addedToList = await tx.query<unknown[]>(
        `INSERT INTO prospect_list_members(organization_id,list_id,prospect_id)
        SELECT $1,$2,id FROM prospects WHERE organization_id=$1 AND siret=ANY($3::text[])
        ON CONFLICT DO NOTHING RETURNING prospect_id`,
        [actor.org, list, eligible],
      );
      linked = addedToList.length;
    }
    return {
      created: added.length,
      existing: eligible.length - added.length,
      linked,
      excluded: sirets.length - eligible.length,
      errors: [],
    };
  }
  importEligibility(tx: EntityManager, org: string, sirets: string[]) {
    return tx.query<{ siret: string; existing: boolean }[]>(
      `SELECT e.siret,p.id IS NOT NULL AS existing FROM establishments e JOIN companies c USING(siren)
      LEFT JOIN prospects p ON p.organization_id=$1 AND p.siret=e.siret
      WHERE e.siret=ANY($2::text[]) AND ${publiclyAvailable}
      AND p.archived_at IS NULL AND (p.status IS NULL OR p.status<>'DO_NOT_CONTACT')
      AND NOT EXISTS(SELECT 1 FROM suppression_lists s WHERE s.organization_id=$1 AND s.siret=e.siret
        AND s.channel='ALL' AND s.fingerprint='' AND s.revoked_at IS NULL)`,
      [org, sirets],
    );
  }
  async lists(actor: Actor, q?: string | null) {
    return this.db.query<CrmList[]>(
      `SELECT l.id,l.name,l.description,l.color,count(p.id)::int AS size,
     count(*) FILTER(WHERE p.status IN ('NEW','TO_CONTACT','NO_ANSWER','FOLLOW_UP') AND c.siren IS NOT NULL AND NOT ${restricted('PHONE')})::int AS remaining,
     count(*) FILTER(WHERE p.last_contact IS NOT NULL OR p.status IN ('CONTACTED','INTERESTED','APPOINTMENT','QUOTE','NEGOTIATION','WON','LOST','DECLINED'))::int AS contacted,
     coalesce(sum(work.reminders),0)::int AS reminders,coalesce(sum(work.appointments),0)::int AS appointments
     FROM prospect_lists l
     LEFT JOIN prospect_list_members m ON m.organization_id=l.organization_id AND m.list_id=l.id
     LEFT JOIN prospects p ON p.organization_id=m.organization_id AND p.id=m.prospect_id
     ${publicJoins} LEFT JOIN LATERAL (
       SELECT (SELECT count(*) FROM reminders r WHERE r.organization_id=p.organization_id AND r.prospect_id=p.id AND r.status='OPEN') AS reminders,
       (SELECT count(*) FROM appointments a WHERE a.organization_id=p.organization_id AND a.prospect_id=p.id AND a.status='SCHEDULED') AS appointments
     ) work ON p.id IS NOT NULL
     WHERE l.organization_id=$1 AND ($2::text IS NULL OR strpos(lower(l.name),lower($2))>0) GROUP BY l.id ORDER BY l.name,l.id`,
      [actor.org, clean(q)],
    );
  }
  async saveList(actor: Actor, input: ListDto, id?: string) {
    return this.store.write(actor, async (tx) => {
      if (!id) return this.createList(tx, actor, input);
      await this.store.list(tx, actor.org, id);
      const name = await this.listName(tx, actor, input.name, id);
      await tx.query(
        'UPDATE prospect_lists SET name=$3,description=$4,color=$5,updated_at=now() WHERE organization_id=$1 AND id=$2',
        [actor.org, id, name, clean(input.description), input.color ?? null],
      );
      return { id };
    });
  }
  private async listName(tx: EntityManager, actor: Actor, input: string, id?: string) {
    const name = clean(input);
    if (!name) throw new BadRequestException('Renseignez le nom de la liste.');
    const [previous] = await tx.query(
      'SELECT 1 FROM prospect_lists WHERE organization_id=$1 AND lower(name)=lower($2) AND ($3::uuid IS NULL OR id<>$3)',
      [actor.org, name, id ?? null],
    );
    if (previous) throw new ConflictException('Ce nom de liste est déjà utilisé.');
    return name;
  }
  async createList(tx: EntityManager, actor: Actor, input: ListDto) {
    const name = await this.listName(tx, actor, input.name);
    const [row] = await tx.query<{ id: string }[]>(
      'INSERT INTO prospect_lists(organization_id,creator_id,name,description,color) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [actor.org, actor.user, name, clean(input.description), input.color ?? null],
    );
    return row;
  }
  deleteList(actor: Actor, id: string) {
    return this.store.write(actor, async (tx) => {
      await this.store.list(tx, actor.org, id);
      const [importing] = await tx.query(
        "SELECT id FROM crm_import_jobs WHERE organization_id=$1 AND list_id=$2 AND status IN ('QUEUED','RUNNING') LIMIT 1",
        [actor.org, id],
      );
      if (importing) throw new ConflictException('Attendez la fin de l’import dans cette liste.');
      await tx.query('DELETE FROM prospect_lists WHERE organization_id=$1 AND id=$2', [
        actor.org,
        id,
      ]);
    });
  }
  update(actor: Actor, id: string, input: ProspectDto) {
    return this.store.write(actor, async (tx) => {
      const row = await this.store.prospect(tx, actor.org, id);
      if (input.status) await this.store.status(tx, actor, row, input.status);
      if (input.assigneeId !== undefined) {
        await this.store.entitlements.authorize(actor.org, 'ASSIGNMENT', tx);
        if (actor.role === 'SALES' && input.assigneeId !== actor.user)
          throw new ConflictException('Attribution réservée aux responsables.');
        await this.store.member(tx, actor.org, input.assigneeId);
      }
      await tx.query(
        `UPDATE prospects SET priority=COALESCE($3,priority),assignee_id=CASE WHEN $4 THEN $5 ELSE assignee_id END,
        next_action=CASE WHEN $6 THEN $7 ELSE next_action END,updated_at=now() WHERE organization_id=$1 AND id=$2`,
        [
          actor.org,
          id,
          input.priority ?? null,
          input.assigneeId !== undefined,
          input.assigneeId ?? null,
          input.nextAction !== undefined,
          input.nextAction ?? null,
        ],
      );
      return { id };
    });
  }
  batch(actor: Actor, input: BatchDto) {
    return this.store.write(actor, async (tx) => {
      const ids = [...new Set(input.ids)];
      const rows = await tx.query<{ id: string; siret: string; status: Prospect['status'] }[]>(
        'SELECT id,siret,status FROM prospects WHERE organization_id=$1 AND id=ANY($2::uuid[])',
        [actor.org, ids],
      );
      if (rows.length !== ids.length) throw new NotFoundException('Un prospect est introuvable.');
      if (input.action === 'ADD' || input.action === 'REMOVE') {
        if (!input.listId) throw new BadRequestException('Choisissez une liste.');
        await this.store.list(tx, actor.org, input.listId);
        if (input.action === 'ADD')
          await tx.query(
            `INSERT INTO prospect_list_members(organization_id,list_id,prospect_id) SELECT $1,$2,id FROM unnest($3::uuid[]) AS id ON CONFLICT DO NOTHING`,
            [actor.org, input.listId, ids],
          );
        else
          await tx.query(
            'DELETE FROM prospect_list_members WHERE organization_id=$1 AND list_id=$2 AND prospect_id=ANY($3::uuid[])',
            [actor.org, input.listId, ids],
          );
      } else {
        const status = input.action === 'ARCHIVE' ? 'ARCHIVED' : input.status;
        if (!status) throw new BadRequestException('Choisissez un statut.');
        for (const row of rows)
          await this.store.status(tx, actor, { ...row, available: false }, status);
      }
      return { count: ids.length };
    });
  }
  contact(actor: Actor, prospectId: string, input: ContactDto, id?: string) {
    return this.store.write(actor, async (tx) => {
      await this.store.prospect(tx, actor.org, prospectId);
      if (id) await this.store.contact(tx, actor.org, prospectId, id);
      if (!id) {
        const [count] = await tx.query<{ total: number }[]>(
          'SELECT count(*)::int AS total FROM prospect_contacts WHERE organization_id=$1 AND prospect_id=$2',
          [actor.org, prospectId],
        );
        if (count.total >= 100)
          throw new PayloadTooLargeException('Cent contacts au maximum par prospect.');
      }
      return this.saveContact(tx, actor, prospectId, input, id);
    });
  }
  async saveContact(
    tx: EntityManager,
    actor: Actor,
    prospect: string,
    input: ContactDto,
    id?: string,
  ) {
    const fields = [
      clean(input.firstName),
      clean(input.lastName),
      clean(input.jobTitle),
      clean(input.phone),
      clean(input.email)?.toLowerCase() ?? null,
      input.primary ?? false,
      clean(input.source) ?? 'Saisie manuelle',
      input.verifiedOn ?? null,
      input.status ?? 'ACTIVE',
    ];
    if (!fields[0] && !fields[1] && !fields[3] && !fields[4])
      throw new BadRequestException('Renseignez un nom ou une coordonnée.');
    if (input.primary)
      await tx.query(
        'UPDATE prospect_contacts SET is_primary=false WHERE organization_id=$1 AND prospect_id=$2 AND is_primary',
        [actor.org, prospect],
      );
    if (id) {
      await tx.query(
        `UPDATE prospect_contacts SET first_name=$3,last_name=$4,job_title=$5,phone=$6,email=$7,is_primary=$8,source=$9,verified_on=$10,status=$11
       WHERE organization_id=$1 AND prospect_id=$2 AND id=$12`,
        [actor.org, prospect, ...fields, id],
      );
      return { id };
    }
    const [row] = await tx.query<{ id: string }[]>(
      `INSERT INTO prospect_contacts(organization_id,prospect_id,first_name,last_name,job_title,phone,email,is_primary,source,verified_on,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [actor.org, prospect, ...fields],
    );
    return row;
  }
  note(actor: Actor, prospect: string, content: string | null, id?: string) {
    return this.store.write(actor, async (tx) => {
      await this.store.prospect(tx, actor.org, prospect);
      if (!id) {
        if (!clean(content)) throw new BadRequestException('Renseignez le contenu de la note.');
        await tx.query(
          'INSERT INTO prospect_notes(organization_id,prospect_id,author_id,content) VALUES($1,$2,$3,$4)',
          [actor.org, prospect, actor.user, content!.trim()],
        );
        await this.store.activity(tx, actor, prospect, 'NOTE_ADDED');
      } else {
        const [row] = await tx.query<{ author_id: string }[]>(
          'SELECT author_id FROM prospect_notes WHERE organization_id=$1 AND prospect_id=$2 AND id=$3',
          [actor.org, prospect, id],
        );
        if (!row) throw new NotFoundException('Note introuvable.');
        if (actor.role === 'SALES' && row.author_id !== actor.user)
          throw new ConflictException('Vous pouvez modifier uniquement vos notes.');
        if (content === null)
          await tx.query(
            'DELETE FROM prospect_notes WHERE organization_id=$1 AND prospect_id=$2 AND id=$3',
            [actor.org, prospect, id],
          );
        else {
          if (!content.trim()) throw new BadRequestException('Renseignez le contenu de la note.');
          await tx.query(
            'UPDATE prospect_notes SET content=$4,updated_at=now() WHERE organization_id=$1 AND prospect_id=$2 AND id=$3',
            [actor.org, prospect, id, content.trim()],
          );
        }
        await this.store.activity(
          tx,
          actor,
          prospect,
          content === null ? 'NOTE_DELETED' : 'NOTE_UPDATED',
        );
      }
    });
  }
  erase(actor: Actor, prospect: string, reason: string) {
    return this.store.write(actor, async (tx) => {
      const row = await this.store.prospect(tx, actor.org, prospect);
      if (row.status !== 'ARCHIVED' || !reason.trim())
        throw new ConflictException(
          'Archivez le prospect et renseignez le motif avant de supprimer ses données.',
        );
      await tx.query(
        `DELETE FROM notifications WHERE organization_id=$1 AND resource_id IN (
        SELECT id FROM reminders WHERE organization_id=$1 AND prospect_id=$2
        UNION ALL SELECT id FROM appointments WHERE organization_id=$1 AND prospect_id=$2
        UNION ALL SELECT id FROM opportunities WHERE organization_id=$1 AND prospect_id=$2
      )`,
        [actor.org, prospect],
      );
      await tx.query('DELETE FROM prospects WHERE organization_id=$1 AND id=$2', [
        actor.org,
        prospect,
      ]);
      await this.store.activity(tx, actor, null, 'PROSPECT_ERASED');
    });
  }
}
