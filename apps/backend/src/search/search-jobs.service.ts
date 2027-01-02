import { ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { SearchCriteria, SearchJob } from '@prospection/shared';
import { boundedInt } from './data-providers/provider-http.js';
import {
  activitySections,
  normalizeCriteria,
  prepareArea,
  splitByActivity,
} from './search-criteria.js';
import { budgetReason } from './search-pagination.js';
import { CommuneRefresh } from './commune-refresh.js';
import { Entitlements } from '../billing/entitlements.service.js';
import { Usage } from '../billing/usage.service.js';
import type { EntityManager } from 'typeorm';

const activeStatuses = `'QUEUED','RUNNING','RATE_LIMITED','PAUSED'`;
const projection = `
  j.id,j.status,j.criteria,j.ungeolocated,j.communes_processed AS "communesProcessed",
  j.pages_fetched AS "pagesFetched", j.pages_remaining AS "pagesRemaining",
  j.api_calls AS "apiCalls",j.cache_hits AS "cacheHits",j.duplicates,j.skipped,
  j.partial_reasons AS "partialReasons",j.error,j.created_at AS "createdAt",j.finished_at AS "finishedAt",
  j.diagnostics,j.refresh_requested AS "refreshRequested",j.strategy_version AS "strategyVersion",
  j.snapshot_at AS "snapshotAt",counts.preliminary,
  CASE WHEN (SELECT count(*) FROM jsonb_each(j.provider_totals) AS scope WHERE scope.value <> 'null'::jsonb) =
    CASE WHEN j.criteria->>'mode' IN ('radius','polygon') THEN 1
         WHEN j.strategy_version=3 THEN jsonb_array_length(j.criteria->'communes') * ${activitySections.length}
         ELSE greatest(1,coalesce(jsonb_array_length(j.criteria->'communes'),0)) END
    THEN (SELECT sum(scope.value::int)::int FROM jsonb_each(j.provider_totals) AS scope)
  END AS "announcedCompanies",
  j.strategy_version IN (2,3) AND j.resume_allowed AND j.status IN ('PAUSED','FAILED','PARTIAL','CANCELLED') AS resumable,
  counts.establishments,counts.companies
`;
const joinCounts = `CROSS JOIN LATERAL (
  SELECT count(*)::int establishments,count(DISTINCT e.siren)::int companies,coalesce(bool_or(r.provisional),false) preliminary
  FROM search_results r JOIN establishments e USING(siret) JOIN companies c USING(siren)
  WHERE r.job_id=j.id AND c.diffusion='O' AND e.diffusion='O' AND c.valid_until>now() AND e.valid_until>now()
    AND NOT EXISTS (SELECT 1 FROM suppression_lists b WHERE b.organization_id=j.organization_id
      AND b.siret=e.siret AND b.channel='ALL' AND b.fingerprint='' AND b.revoked_at IS NULL)
) counts`;

export type SearchUsageEvent = 'SEARCH_STARTED' | 'ESTABLISHMENT_VIEWED' | 'EXPORT_GENERATED';

@Injectable()
export class SearchJobs {
  private readonly orgLimit = boundedInt(process.env.SEARCH_ORG_CONCURRENCY, 3, 10);
  private readonly userLimit = boundedInt(process.env.SEARCH_USER_CONCURRENCY, 2, 6);
  private readonly dailyLimit = boundedInt(process.env.SEARCH_DAILY_LIMIT, 40, 250);
  constructor(
    private readonly database: DataSource,
    private readonly entitlements: Entitlements,
    private readonly consumption: Usage,
    private readonly background: CommuneRefresh,
  ) {}

  async requireCriteria(org: string, criteria: SearchCriteria, tx?: EntityManager) {
    const access = await this.entitlements.authorize(org, 'SEARCH', tx);
    if (
      criteria.mode !== 'communes' ||
      criteria.communes?.length !== 1 ||
      criteria.department ||
      criteria.legalForm ||
      criteria.companyFrom ||
      criteria.companyTo ||
      criteria.establishmentFrom ||
      criteria.establishmentTo ||
      (criteria.establishmentKind && criteria.establishmentKind !== 'all')
    )
      this.entitlements.require(access, 'ADVANCED_SEARCH');
  }

  async start(
    org: string,
    user: string,
    input: SearchCriteria,
    refresh = false,
  ): Promise<SearchJob> {
    const criteria = normalizeCriteria(input);
    const area = await prepareArea(this.database, criteria);
    const reasons =
      criteria.center || criteria.polygon
        ? ['Le fournisseur spatial couvre les établissements déjà géolocalisés.']
        : [];
    const id = await this.database.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 22))', [user]);
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 21))', [org]);
      await this.entitlements.lock(manager, org);
      await this.requireCriteria(org, criteria, manager);
      const [existing] = await manager.query<{ id: string }[]>(
        `SELECT id FROM search_jobs WHERE organization_id=$1 AND user_id=$2 AND criteria=$3 AND refresh_requested=$4
         AND status IN (${activeStatuses}) ORDER BY created_at DESC LIMIT 1`,
        [org, user, JSON.stringify(criteria), refresh],
      );
      if (existing) return existing.id;

      const [counts] = await manager.query<{ org: number; actor: number; daily: number }[]>(
        `SELECT count(*) FILTER(WHERE status IN (${activeStatuses}) AND organization_id=$1)::int AS org,
           count(*) FILTER(WHERE status IN (${activeStatuses}) AND user_id=$2)::int AS actor,
           count(*) FILTER(WHERE created_at >= now()-interval '24 hours' AND organization_id=$1)::int AS daily
           FROM search_jobs WHERE organization_id=$1 OR user_id=$2`,
        [org, user],
      );
      if (
        counts.org >= this.orgLimit ||
        counts.actor >= this.userLimit ||
        counts.daily >= this.dailyLimit
      ) {
        throw new HttpException('Limite technique de recherches atteinte.', 429);
      }
      const [job] = await manager.query<{ id: string }[]>(
        `INSERT INTO search_jobs(organization_id,user_id,criteria,zone,radius_meters,partial_reasons,refresh_requested,strategy_version)
         VALUES($1,$2,$3,ST_SetSRID(ST_GeomFromGeoJSON($4::text),4326),$5,$6,$7,$8) RETURNING id`,
        [
          org,
          user,
          JSON.stringify(criteria),
          area.zone ? JSON.stringify(area.zone) : null,
          area.radiusMeters,
          reasons,
          refresh,
          splitByActivity(criteria) ? 3 : 2,
        ],
      );
      await this.consumption.search(manager, org, user, job.id);
      if (!refresh) await this.background.seed(manager, job.id, org, criteria);
      await manager.query(
        `INSERT INTO search_usage_events(organization_id,user_id,job_id,event)
        VALUES($1,$2,$3,'SEARCH_STARTED')`,
        [org, user, job.id],
      );
      return job.id;
    });
    return this.get(org, id);
  }

  async get(org: string, id: string): Promise<SearchJob> {
    const [job] = await this.database.query<SearchJob[]>(
      `SELECT ${projection} FROM search_jobs j ${joinCounts} WHERE j.organization_id=$1 AND j.id=$2`,
      [org, id],
    );
    if (!job) throw new NotFoundException('Recherche introuvable.');
    return job;
  }

  async history(org: string): Promise<SearchJob[]> {
    return this.database.query<SearchJob[]>(
      `SELECT ${projection} FROM (SELECT * FROM search_jobs WHERE organization_id=$1 ORDER BY created_at DESC,id LIMIT 30) j
        ${joinCounts} ORDER BY j.created_at DESC,j.id`,
      [org],
    );
  }

  async change(org: string, id: string, action: 'cancel' | 'pause' | 'resume'): Promise<SearchJob> {
    await this.get(org, id);
    const allowed =
      action === 'resume'
        ? ['CANCELLED', 'PAUSED', 'FAILED', 'PARTIAL']
        : action === 'pause'
          ? ['QUEUED', 'RUNNING', 'RATE_LIMITED']
          : ['QUEUED', 'RUNNING', 'RATE_LIMITED', 'PAUSED'];
    const status = action === 'resume' ? 'QUEUED' : action === 'pause' ? 'PAUSED' : 'CANCELLED';
    await this.database.transaction(async (manager) => {
      let owner: string | undefined;
      if (action === 'resume') {
        const [target] = await manager.query<{ user_id: string }[]>(
          'SELECT user_id FROM search_jobs WHERE organization_id=$1 AND id=$2',
          [org, id],
        );
        if (!target) throw new NotFoundException('Recherche introuvable.');
        owner = target.user_id;
        await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,22))', [owner]);
      }
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,21))', [org]);
      if (owner) {
        const [count] = await manager.query<{ org: number; actor: number }[]>(
          `SELECT count(*) FILTER(WHERE organization_id=$1)::int AS org,
            count(*) FILTER(WHERE user_id=$3)::int AS actor FROM search_jobs
            WHERE id<>$2 AND (organization_id=$1 OR user_id=$3) AND status IN (${activeStatuses})`,
          [org, id, owner],
        );
        if (count.org >= this.orgLimit || count.actor >= this.userLimit)
          throw new HttpException('Limite technique de recherches atteinte.', 429);
      }
      const changed = await manager.query<{ id: string }[]>(
        `WITH updated AS (
          UPDATE search_jobs SET status=$3,lease_token=NULL,lease_until=NULL,next_run_at=now(),
            finished_at=CASE WHEN $3='CANCELLED' THEN now() END,
            failures=CASE WHEN $3='QUEUED' THEN 0 ELSE failures END,
            batch_steps=CASE WHEN $3='QUEUED' THEN 0 ELSE batch_steps END,
            partial_reasons=CASE WHEN $3='QUEUED' THEN array_remove(partial_reasons,$5) ELSE partial_reasons END,
            error=CASE WHEN $3='QUEUED' THEN NULL ELSE error END
          WHERE organization_id=$1 AND id=$2 AND status=ANY($4::text[]) AND ($3<>'QUEUED' OR strategy_version IN (2,3) AND resume_allowed)
          RETURNING id
        ) SELECT id FROM updated`,
        [org, id, status, allowed, budgetReason],
      );
      if (!changed.length)
        throw new ConflictException('Cette recherche ne peut pas effectuer cette transition.');
    });
    return this.get(org, id);
  }

  async usage(org: string, user: string, event: SearchUsageEvent, jobId?: string): Promise<void> {
    await this.database.query(
      'INSERT INTO search_usage_events(organization_id,user_id,job_id,event) VALUES($1,$2,$3,$4)',
      [org, user, jobId ?? null, event],
    );
  }
}
