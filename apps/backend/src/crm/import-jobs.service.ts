import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { CrmImportJob, ImportAnalysis, ImportIssue } from '@prospection/shared';
import { randomUUID } from 'node:crypto';
import { ProviderError } from '../search/data-providers/provider-http.js';
import { QuotaExceeded, Usage } from '../billing/usage.service.js';
import { publiclyAvailable } from '../search/public-directory.js';
import { CrmStore, type Actor } from './crm-store.js';
import type {
  ImportAnalyzeDto,
  ImportCorrectionDto,
  ImportDismissDto,
  ImportStartDto,
} from './crm.dto.js';
import {
  commercialRow,
  detectMapping,
  mapRows,
  rowIdentity,
  rowProblem,
  type MappedRow,
} from './import-mapping.js';
import { CrmImports } from './imports.service.js';
import { Prospects } from './prospects.service.js';

const publicFields = `id,name,list_id AS "listId",status,total,processed,created,existing,linked,duplicates,excluded,issues,error`;
const retention = '7 days';
const chunkSize = 25;
type Claimed = {
  id: string;
  org: string;
  user: string;
  role: Actor['role'];
  token: string;
  rows: MappedRow[];
  attempts: number;
};
type Resolved = { row: MappedRow; siret: string } | { issue: ImportIssue; retryAt?: number };

@Injectable()
export class ImportJobs implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImportJobs.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private closed = false;
  private lastSweep = 0;

  constructor(
    private readonly store: CrmStore,
    private readonly imports: CrmImports,
    private readonly prospects: Prospects,
    private readonly consumption: Usage,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => this.wake(), 1500);
    this.timer.unref();
  }
  async onModuleDestroy() {
    this.closed = true;
    clearInterval(this.timer);
    await this.running;
  }
  private get db() {
    return this.store.database.manager;
  }
  private async read(input: ImportAnalyzeDto) {
    const { headers, rows } = await this.imports.preview(input);
    const mapping = detectMapping(headers, input.mapping);
    return { headers, mapping, rows: mapRows(rows, mapping) };
  }
  async analyze(actor: Actor, input: ImportAnalyzeDto): Promise<ImportAnalysis> {
    const { headers, mapping, rows } = await this.read(input);
    const valid = rows.filter((row) => !rowProblem(row));
    const ids = [...new Set(valid.flatMap((row) => rowIdentity(row.values).siret ?? []))];
    const local = await this.localSirets(ids);
    const eligible = new Map(
      (await this.prospects.importEligibility(this.db, actor.org, ids)).map((item) => [
        item.siret,
        item.existing,
      ]),
    );
    const seen = new Set<string>();
    let ready = 0;
    let duplicates = 0;
    let automatic = 0;
    let check = rows.length - valid.length;
    for (const row of valid) {
      const { siret } = rowIdentity(row.values);
      if (!siret || !local.has(siret)) automatic++;
      else if (!eligible.has(siret)) check++;
      else if (seen.has(siret) || eligible.get(siret)) duplicates++;
      else ready++;
      if (siret && eligible.has(siret)) seen.add(siret);
    }
    return { headers, mapping, total: rows.length, ready, duplicates, check, automatic };
  }
  async start(actor: Actor, input: ImportStartDto) {
    const { rows } = await this.read(input);
    const job = await this.store.write(actor, async (tx) => {
      const [old] = await tx.query<(CrmImportJob & { user_id: string })[]>(
        `SELECT ${publicFields},user_id FROM crm_import_jobs WHERE organization_id=$1 AND id=$2`,
        [actor.org, input.requestId],
      );
      if (old) {
        if (old.user_id !== actor.user)
          throw new ConflictException('Identifiant d’import déjà utilisé.');
        return old;
      }
      const [active] = await tx.query(
        `SELECT id FROM crm_import_jobs WHERE organization_id=$1 AND user_id=$2 AND status IN ('QUEUED','RUNNING')`,
        [actor.org, actor.user],
      );
      if (active) throw new ConflictException('Un import est déjà en cours.');
      const access = await this.store.entitlements.authorize(actor.org, 'IMPORT', tx);
      const candidates = [
        ...new Set(
          rows
            .filter((item) => !rowProblem(item))
            .flatMap((item) => rowIdentity(item.values).siret ?? []),
        ),
      ];
      const eligible = await this.prospects.importEligibility(tx, actor.org, candidates);
      if (eligible.length === rows.length && eligible.every((item) => !item.existing))
        this.consumption.check(
          await this.consumption.view(tx, actor.org, access, 'PROSPECT_MONTH'),
          1,
        );
      let listId: string | null = null;
      if (input.destination === 'NEW')
        listId = (await this.prospects.createList(tx, actor, { name: input.listName ?? '' })).id;
      if (input.destination === 'EXISTING') {
        if (!input.listId) throw new BadRequestException('Choisissez une liste.');
        await this.store.list(tx, actor.org, input.listId);
        listId = input.listId;
      }
      const [created] = await tx.query<CrmImportJob[]>(
        `INSERT INTO crm_import_jobs(organization_id,id,user_id,role,name,list_id,payload,total)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${publicFields}`,
        [
          actor.org,
          input.requestId,
          actor.user,
          actor.role,
          input.name,
          listId,
          JSON.stringify(rows),
          rows.length,
        ],
      );
      return created;
    });
    this.wake();
    return job;
  }
  async recent(actor: Actor) {
    const [job] = await this.db.query<CrmImportJob[]>(
      `SELECT ${publicFields} FROM crm_import_jobs
       WHERE organization_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 1`,
      [actor.org, actor.user],
    );
    return job ?? null;
  }
  async detail(actor: Actor, id: string) {
    const [job] = await this.db.query<CrmImportJob[]>(
      `SELECT ${publicFields} FROM crm_import_jobs WHERE organization_id=$1 AND user_id=$2 AND id=$3`,
      [actor.org, actor.user, id],
    );
    if (!job) throw new NotFoundException('Import introuvable.');
    return job;
  }
  private wake() {
    if (this.closed || this.running) return;
    this.running = this.process()
      .catch(() => this.logger.error('La file des imports CRM est indisponible.'))
      .finally(() => {
        this.running = undefined;
      });
  }
  private async claim() {
    const [job] = await this.db.query<Claimed[]>(
      `WITH next AS (
         SELECT organization_id,id FROM crm_import_jobs
         WHERE status IN ('QUEUED','RUNNING') AND lease_until<=now() ORDER BY lease_until,created_at
         FOR UPDATE SKIP LOCKED LIMIT 1
       ), claimed AS (
         UPDATE crm_import_jobs j SET status='RUNNING',lease_token=$1,lease_until=now()+interval '3 minutes'
         FROM next WHERE j.organization_id=next.organization_id AND j.id=next.id
         RETURNING j.organization_id,j.id,j.user_id,j.role,j.lease_token,j.payload,j.processed,j.attempts,j.batch_cap
       )
       SELECT id,organization_id AS org,user_id AS "user",role,lease_token AS token,attempts,
         (SELECT jsonb_agg(entry ORDER BY position)
          FROM jsonb_array_elements(payload) WITH ORDINALITY AS r(entry,position)
          WHERE position>processed AND position<=processed+least(batch_cap,$2)) AS rows FROM claimed`,
      [randomUUID(), chunkSize],
    );
    return job;
  }
  private async process() {
    if (Date.now() - this.lastSweep > 3600_000) {
      await this.db.query(
        `DELETE FROM crm_import_jobs WHERE updated_at<now()-CASE WHEN status='PAUSED_QUOTA' THEN interval '90 days' ELSE $1::interval END`,
        [retention],
      );
      this.lastSweep = Date.now();
    }
    while (!this.closed) {
      const job = await this.claim();
      if (!job) return;
      try {
        await this.batch(job);
      } catch (error) {
        if (error instanceof QuotaExceeded) {
          const remaining = error.quota.remaining ?? 0;
          await this.db.query(
            `UPDATE crm_import_jobs SET status=$4,batch_cap=$5,error=$6,lease_token=NULL,lease_until=now(),updated_at=now()
             WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,
            [
              job.org,
              job.id,
              job.token,
              remaining > 0 ? 'QUEUED' : 'PAUSED_QUOTA',
              Math.max(1, Math.min(chunkSize, remaining)),
              'Quota atteint. Les prospects déjà importés sont conservés. Reprenez l’import après renouvellement ou ajout de crédits.',
            ],
          );
          continue;
        }
        this.logger.warn('Un import CRM a été interrompu.');
        await this.db.query(
          `UPDATE crm_import_jobs SET status='FAILED',error=$4,
           issues=issues||coalesce((SELECT jsonb_agg(entry||jsonb_build_object('reason',$4::text) ORDER BY position)
             FROM jsonb_array_elements(payload) WITH ORDINALITY AS r(entry,position) WHERE position>processed),'[]'),
           payload='[]',seen='[]',updated_at=now()
           WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,
          [job.org, job.id, job.token, 'Import interrompu. Les lots déjà terminés sont conservés.'],
        );
      }
    }
  }
  private async localSirets(sirets: string[]) {
    const found = await this.db.query<{ siret: string }[]>(
      `SELECT e.siret FROM establishments e JOIN companies c USING(siren)
       WHERE e.siret=ANY($1::text[]) AND ${publiclyAvailable}`,
      [sirets],
    );
    return new Set(found.map((row) => row.siret));
  }
  private async resolve(
    actor: Actor,
    row: MappedRow,
    local: Set<string>,
    cache: Map<string, ReturnType<CrmImports['resolve']>>,
  ): Promise<Resolved> {
    const issue = (reason: string, extra: Partial<ImportIssue> = {}) => ({
      issue: { ...row, reason, ...extra },
    });
    const invalid = rowProblem(row);
    if (invalid) return issue(invalid);
    const identity = rowIdentity(row.values);
    if (identity.siret && local.has(identity.siret)) return { row, siret: identity.siret };
    const key = identity.siret ?? JSON.stringify(identity);
    try {
      let pending = cache.get(key);
      if (!pending) {
        pending = this.imports.resolve(actor, identity, true);
        cache.set(key, pending);
      }
      const match = await pending;
      if (match.resolved) return { row, siret: match.resolved };
      if (match.restricted)
        return issue('La source officielle exclut cet établissement de la diffusion.', {
          excluded: true,
        });
      return match.candidates.length
        ? issue('Choisissez le bon établissement.', { candidates: match.candidates })
        : issue('Établissement introuvable ou non diffusible.');
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      return {
        ...issue('Vérification officielle momentanément indisponible.'),
        retryAt: error.retryAt ?? Date.now() + 4000,
      };
    }
  }
  private async batch(job: Claimed) {
    const { org, user, role } = job;
    const actor = { org, user, role };
    const local = await this.localSirets(
      job.rows.flatMap((row) => rowIdentity(row.values).siret ?? []),
    );
    const cache = new Map<string, ReturnType<CrmImports['resolve']>>();
    const considered: Resolved[] = [];
    for (let i = 0; i < job.rows.length; i += 4) {
      const group = await Promise.all(
        job.rows.slice(i, i + 4).map((row) => this.resolve(actor, row, local, cache)),
      );
      const retry = Math.max(...group.map((row) => ('issue' in row ? (row.retryAt ?? 0) : 0)));
      if (job.attempts < 3 && retry > 0 && retry - Date.now() < 30 * 60_000) {
        const nextRun = new Date(Math.max(retry, Date.now() + 1000) + job.attempts * 2000);
        await this.db.query(
          `UPDATE crm_import_jobs SET status='QUEUED',attempts=attempts+1,lease_token=NULL,lease_until=$4,updated_at=now()
           WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,
          [org, job.id, job.token, nextRun],
        );
        return;
      }
      considered.push(...group);
    }
    await this.store.write(actor, async (tx) => {
      await this.store.entitlements.authorize(org, 'IMPORT', tx);
      const [current] = await tx.query<
        { listId: string | null; seen: string[]; processed: number; total: number }[]
      >(
        `SELECT list_id AS "listId",seen,processed,total FROM crm_import_jobs
         WHERE organization_id=$1 AND id=$2 AND lease_token=$3 FOR UPDATE`,
        [org, job.id, job.token],
      );
      if (!current) return;
      const eligible = new Set(
        (
          await this.prospects.importEligibility(
            tx,
            org,
            considered.flatMap((result) => ('siret' in result ? [result.siret] : [])),
          )
        ).map((entry) => entry.siret),
      );
      const issues: ImportIssue[] = [];
      const rows = considered.flatMap((result) => {
        if ('issue' in result) issues.push(result.issue);
        else if (eligible.has(result.siret)) return [commercialRow(result.row, result.siret)];
        else
          issues.push({
            ...result.row,
            excluded: true,
            reason: 'Diffusion, archivage ou opposition incompatible.',
          });
        return [];
      });
      const alreadySeen = new Set(current.seen);
      const unique = new Set(rows.map((row) => row.siret));
      const repeats = [...unique].filter((siret) => alreadySeen.has(siret)).length;
      const report = rows.length
        ? await this.imports.apply(tx, actor, rows, 'FILL', current.listId)
        : null;
      await tx.query(
        `UPDATE crm_import_jobs SET processed=processed+$4,created=created+$5,existing=existing+$6,linked=linked+$7,
         duplicates=duplicates+$8,excluded=excluded+$9,issues=issues||$10::jsonb,
         status=CASE WHEN processed+$4=total THEN 'DONE' ELSE 'QUEUED' END,
         payload=CASE WHEN processed+$4=total THEN '[]'::jsonb ELSE payload END,
         seen=CASE WHEN processed+$4=total THEN '[]'::jsonb ELSE $11::jsonb END,
         lease_until=now(),lease_token=NULL,attempts=0,batch_cap=25,error=NULL,updated_at=now()
         WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,
        [
          org,
          job.id,
          job.token,
          job.rows.length,
          report?.created ?? 0,
          Math.max(0, (report?.existing ?? 0) - repeats),
          report?.linked ?? 0,
          (report?.existing ?? 0) + rows.length - unique.size,
          issues.filter((item) => item.excluded).length,
          JSON.stringify(issues),
          JSON.stringify([...new Set([...alreadySeen, ...unique])]),
        ],
      );
      if (current.processed + job.rows.length === current.total)
        await this.store.usage(tx, actor, 'IMPORT_DONE', job.id);
    });
  }
  async resume(actor: Actor, id: string) {
    const job = await this.detail(actor, id);
    if (job.status !== 'PAUSED_QUOTA') return job;
    await this.store.write(actor, async (tx) => {
      const access = await this.store.entitlements.authorize(actor.org, 'IMPORT', tx);
      this.consumption.check(
        await this.consumption.view(tx, actor.org, access, 'PROSPECT_MONTH'),
        1,
      );
      await tx.query(
        `UPDATE crm_import_jobs SET status='QUEUED',error=NULL,batch_cap=25,lease_until=now(),updated_at=now()
        WHERE organization_id=$1 AND id=$2 AND user_id=$3 AND status='PAUSED_QUOTA'`,
        [actor.org, id, actor.user],
      );
    });
    this.wake();
    return this.detail(actor, id);
  }
  async correct(actor: Actor, id: string, input: ImportCorrectionDto) {
    const job = await this.detail(actor, id);
    if (job.status !== 'DONE' && job.status !== 'FAILED')
      throw new ConflictException('L’import est en cours.');
    const issue = job.issues.find((item) => item.line === input.line);
    if (!issue) return job;
    if (issue.excluded || issue.ignored)
      throw new ConflictException('Cette ligne est exclue des corrections.');
    const values = { ...issue.values, siret: input.siret };
    for (const field of ['phone', 'email', 'contact', 'note', 'status'] as const) {
      if (input[field] !== undefined) values[field] = input[field];
    }
    const row = { line: issue.line, values };
    const resolved = await this.resolve(
      actor,
      row,
      await this.localSirets([input.siret]),
      new Map(),
    );
    if ('issue' in resolved) throw new BadRequestException(resolved.issue.reason);
    await this.store.write(actor, async (tx) => {
      const [current] = await tx.query<Pick<CrmImportJob, 'issues' | 'listId'>[]>(
        `SELECT issues,list_id AS "listId" FROM crm_import_jobs WHERE organization_id=$1 AND id=$2 AND user_id=$3 FOR UPDATE`,
        [actor.org, id, actor.user],
      );
      if (
        !current?.issues.some((item) => item.line === row.line && !item.excluded && !item.ignored)
      )
        return;
      const report = await this.imports.apply(
        tx,
        actor,
        [commercialRow(row, resolved.siret)],
        'FILL',
        current.listId,
      );
      if (report.excluded)
        throw new ConflictException('Diffusion, archivage ou opposition incompatible.');
      await tx.query(
        `UPDATE crm_import_jobs SET created=created+$4,existing=existing+$5,linked=linked+$6,
        duplicates=duplicates+$5,issues=$7,updated_at=now()
        WHERE organization_id=$1 AND id=$2 AND user_id=$3`,
        [
          actor.org,
          id,
          actor.user,
          report.created,
          report.existing,
          report.linked,
          JSON.stringify(current.issues.filter((item) => item.line !== row.line)),
        ],
      );
    });
    return this.detail(actor, id);
  }
  async dismiss(actor: Actor, id: string, input: ImportDismissDto) {
    await this.store.write(actor, async (tx) => {
      const [current] = await tx.query<Pick<CrmImportJob, 'issues' | 'status'>[]>(
        'SELECT issues,status FROM crm_import_jobs WHERE organization_id=$1 AND id=$2 AND user_id=$3 FOR UPDATE',
        [actor.org, id, actor.user],
      );
      if (!current) throw new NotFoundException('Import introuvable.');
      if (current.status !== 'DONE' && current.status !== 'FAILED')
        throw new ConflictException('L’import est en cours.');
      const lines = input.lines ? new Set(input.lines) : null;
      let ignored = 0;
      const issues = current.issues.map((item) => {
        if (item.excluded || item.ignored || (lines && !lines.has(item.line))) return item;
        ignored++;
        return { ...item, ignored: true };
      });
      await tx.query(
        'UPDATE crm_import_jobs SET issues=$4,excluded=excluded+$5,updated_at=now() WHERE organization_id=$1 AND id=$2 AND user_id=$3',
        [actor.org, id, actor.user, JSON.stringify(issues), ignored],
      );
    });
    return this.detail(actor, id);
  }
}
