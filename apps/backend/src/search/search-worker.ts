import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type {
  PublicCompany,
  PublicEstablishment,
  SearchCriteria,
  SearchDiagnostics,
} from '@prospection/shared';
import { DataSource } from 'typeorm';
import { BusinessProvider, type ProviderScope } from './data-providers/enterprises.provider.js';
import type { PageInfo, ProviderPage } from './data-providers/normalize-business.js';
import { boundedInt, ProviderError } from './data-providers/provider-http.js';
import { GeographyService } from './geography/geography.service.js';
import { PublicDirectory, publiclyAvailable } from './public-directory.js';
import { CommuneRefresh } from './commune-refresh.js';
import { activitySections, coveringCircle, matchesCriteria } from './search-criteria.js';
import {
  branchSignature,
  budgetReason,
  nextCursor,
  providerPageKey,
  type PageCursor,
} from './search-pagination.js';

interface Lease extends PageCursor {
  backgroundCommune: string | null;
  strategyVersion: number;
  id: string;
  criteria: SearchCriteria;
  zone: string | null;
  scopePages: number | null;
  batchSteps: number;
  refresh: boolean;
  diagnostics: Partial<SearchDiagnostics>;
  fetched: number;
  failures: number;
  reasons: string[];
  token: string;
}
const permittedRadius = { min: 1, max: 50 };

@Injectable()
export class SearchWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SearchWorker.name);
  private readonly perBatch = boundedInt(process.env.SEARCH_STEPS_PER_BATCH, 1000, 4800);
  private readonly sectorBatch = boundedInt(process.env.SEARCH_STEPS_PER_BATCH, 4800, 4800);
  private readonly geocodesPerPage = boundedInt(process.env.SEARCH_GEOCODES_PER_PAGE, 1, 3, 0);
  private current?: Promise<boolean>;
  private timer?: ReturnType<typeof setTimeout>;
  private stopping = false;
  private nextCleanup = Date.now() + 60000;

  constructor(
    private readonly database: DataSource,
    private readonly provider: BusinessProvider,
    private readonly directory: PublicDirectory,
    private readonly geography: GeographyService,
    private readonly background: CommuneRefresh,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test' || process.env.SEARCH_WORKER_ENABLED === 'false') return;
    this.schedule(0);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.current?.catch(() => undefined);
  }

  private schedule(delay: number) {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      void this.step().then(
        (advanced) => this.schedule(advanced ? 0 : 350),
        () => {
          this.logger.warn('Le moteur de recherche n’a pas pu traiter sa file.');
          this.schedule(350);
        },
      );
    }, delay).unref();
  }

  step(): Promise<boolean> {
    if (this.current) return this.current;
    const run = this.processOne().finally(() => {
      this.current = undefined;
    });
    this.current = run;
    return run;
  }

  private async lease(): Promise<Lease | null> {
    const token = randomUUID();
    const [job] = await this.database.query<Lease[]>(
      `WITH candidate AS (
        SELECT j.id FROM search_jobs j WHERE j.status IN ('QUEUED','RUNNING','RATE_LIMITED')
          AND (j.background_commune IS NULL OR j.background_commune=ANY($2::text[]))
          AND j.next_run_at<=now() AND (j.lease_until IS NULL OR j.lease_until<=now())
        ORDER BY (j.background_commune IS NOT NULL),
          (SELECT max(x.served_at) FROM search_jobs x WHERE x.organization_id=j.organization_id) ASC NULLS FIRST,
          j.served_at ASC NULLS FIRST,j.created_at,j.id
        FOR UPDATE SKIP LOCKED LIMIT 1
      ), claimed AS (
        UPDATE search_jobs j SET status='RUNNING',lease_token=$1,lease_until=now()+interval '100 seconds',served_at=now()
        FROM candidate WHERE j.id=candidate.id
        RETURNING j.id,j.criteria,ST_AsGeoJSON(j.zone,9) AS zone,j.scope_index AS scope,
          j.next_page AS page,j.pages_fetched AS fetched,j.failures,j.partial_reasons AS reasons,j.lease_token AS token,
          j.branch_page AS branch,j.branch_signatures AS signatures,j.scope_pages AS "scopePages",
          j.refresh_requested AS refresh,j.batch_steps AS "batchSteps",j.diagnostics,j.strategy_version AS "strategyVersion",
          j.background_commune AS "backgroundCommune"
      ) SELECT * FROM claimed`,
      [token, this.background.communes],
    );
    return job ?? null;
  }

  private async scope(job: Lease): Promise<{ current: ProviderScope; total: number }> {
    if (
      job.criteria.center &&
      job.criteria.radiusKm &&
      job.criteria.radiusKm >= permittedRadius.min &&
      job.criteria.radiusKm <= permittedRadius.max
    ) {
      return {
        current: { circle: { ...job.criteria.center, radiusKm: job.criteria.radiusKm } },
        total: 1,
      };
    }
    if (job.criteria.polygon && job.zone) {
      const circle = await coveringCircle(this.database, job.zone);
      if (!circle) throw new ProviderError('Impossible de calculer la zone candidate.', 0);
      return { current: { circle }, total: 1 };
    }
    const communes = job.criteria.communes ?? [];
    if (job.strategyVersion === 3) {
      const size = activitySections.length;
      return {
        current: {
          commune: communes[Math.floor(job.scope / size)],
          section: activitySections[job.scope % size],
        },
        total: communes.length * size,
      };
    }
    return { current: { commune: communes[job.scope] }, total: Math.max(1, communes.length) };
  }

  private async processOne(): Promise<boolean> {
    await this.background.schedule();
    if (Date.now() >= this.nextCleanup) {
      this.nextCleanup = Date.now() + 60000;
      await this.directory.sweep();
    }
    const job = await this.lease();
    if (!job) return false;
    let calls = 0;
    try {
      const scopes = await this.scope(job);
      const url = this.provider.url(job.criteria, scopes.current, job.page, job.branch);
      const key = providerPageKey(url, job.criteria);
      const entry = job.refresh ? null : await this.directory.cached(key);
      const cached = entry?.usable ? entry : null;
      const fresh = cached ? null : await this.provider.fetchPage(url);
      if (fresh) {
        calls = fresh.calls;
        if (!job.backgroundCommune) calls += await this.geocode(job.criteria, fresh);
      }
      const info = fresh?.info ?? cached?.info;
      if (!info) throw new ProviderError('Page fournisseur absente.', calls);
      await this.commit(
        job,
        scopes,
        key,
        info,
        cached?.sirets ?? [],
        fresh,
        calls,
        entry && !entry.usable ? (entry.expired ? 'expired' : 'obsolete') : null,
      );
    } catch (error) {
      if (!(error instanceof ProviderError))
        this.logger.warn('Échec de traitement d’une page de recherche.');
      const reason =
        error instanceof ProviderError
          ? error.message
          : 'La recherche est temporairement indisponible.';
      const retryAt = error instanceof ProviderError ? error.retryAt : undefined;
      await this.fail(
        job,
        reason,
        calls || (error instanceof ProviderError ? error.calls : 0),
        retryAt,
      );
    }
    return true;
  }

  private async geocode(criteria: SearchCriteria, page: ProviderPage): Promise<number> {
    let calls = 0;
    if (this.geocodesPerPage === 0) return calls;
    const candidates = page.records
      .flatMap(({ company, establishments }) =>
        establishments.filter(
          (row) =>
            row.point === null &&
            row.address &&
            row.communeCode &&
            matchesCriteria(criteria, company, row),
        ),
      )
      .slice(0, this.geocodesPerPage);
    for (const row of candidates) {
      if (!row.address || !row.communeCode) continue;
      try {
        const { point, calls: count } = await this.geography.preciseAddress(
          row.address,
          row.communeCode,
        );
        calls += count;
        if (point) {
          row.point = { lat: point.lat, lon: point.lon };
          row.coordinateSource = 'IGN_BAN';
          row.precision = 'housenumber';
        }
      } catch (error) {
        if (error instanceof ProviderError) calls += error.calls;
      }
    }
    return calls;
  }

  private async commit(
    job: Lease,
    scopes: { total: number; current: ProviderScope },
    key: string,
    info: PageInfo,
    cachedIds: string[],
    fresh: ProviderPage | null,
    calls: number,
    stale: 'expired' | 'obsolete' | null,
  ): Promise<void> {
    await this.database.transaction(async (manager) => {
      const leased = await manager.query<{ id: string }[]>(
        "SELECT id FROM search_jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",
        [job.id, job.token],
      );
      if (!leased.length) return;
      const ids = fresh ? await this.directory.save(manager, fresh, key) : cachedIds;
      const rows = await manager.query<
        { company: PublicCompany; establishment: PublicEstablishment }[]
      >(
        `SELECT c.profile AS company,e.profile AS establishment
         FROM establishments e JOIN companies c USING(siren) WHERE e.siret=ANY($1::text[]) AND ${publiclyAvailable}`,
        [ids],
      );
      let closed = 0,
        outside = 0,
        filtered = 0,
        unknownWorkforce = 0;
      const eligible = rows.filter(({ company, establishment }) => {
        if (establishment.workforce === null) unknownWorkforce++;
        if (
          (job.criteria.communes?.length &&
            (!establishment.communeCode ||
              !job.criteria.communes.includes(establishment.communeCode))) ||
          (job.criteria.department && establishment.department !== job.criteria.department)
        ) {
          outside++;
          return false;
        }
        if (job.criteria.openEstablishments !== false && establishment.status === 'F') {
          closed++;
          return false;
        }
        if (!matchesCriteria(job.criteria, company, establishment)) {
          filtered++;
          return false;
        }
        return true;
      });
      const ungeolocated = eligible.filter(
        ({ establishment }) => establishment.point === null,
      ).length;
      const byRadius = job.criteria.mode === 'radius';
      const distance = byRadius
        ? 'ST_Distance(j.zone::geography,e.location::geography)/1000'
        : 'NULL::float8';
      const within = byRadius
        ? 'AND ST_DWithin(e.location::geography,j.zone::geography,j.radius_meters)'
        : job.zone
          ? 'AND ST_Covers(j.zone,e.location)'
          : '';
      const [counts] = await manager.query<{ matches: number; added: number }[]>(
        `WITH candidates AS (
           SELECT e.siret,${distance} AS distance
           FROM search_jobs j CROSS JOIN establishments e
           WHERE j.id=$1 AND e.siret=ANY($2::text[]) ${within}
         ), inserted AS (
           INSERT INTO search_results(job_id,siret,distance_km)
           SELECT $1,siret,distance FROM candidates ON CONFLICT(job_id,siret)
           DO UPDATE SET provisional=false WHERE search_results.provisional RETURNING siret
         )
         SELECT (SELECT count(*)::int FROM candidates) AS matches,(SELECT count(*)::int FROM inserted) AS added`,
        [job.id, eligible.map(({ establishment }) => establishment.siret)],
      );

      const reasons = new Set(job.reasons);
      const signature = branchSignature(ids);
      const repeated = job.signatures.includes(signature);
      const progress = nextCursor(
        job,
        job.branch > 1 ? { ...info, totalPages: job.scopePages } : info,
        signature,
      );
      for (const reason of progress.reasons) reasons.add(reason);
      if (info.invalid) reasons.add('Des éléments incomplets du fournisseur ont été écartés.');
      if (job.zone && ungeolocated)
        reasons.add('Des établissements candidats sans coordonnées exploitables ont été écartés.');
      const more = progress.cursor.scope < scopes.total;
      const budget = job.strategyVersion === 3 ? this.sectorBatch : this.perBatch;
      const budgetReached = more && job.batchSteps + 1 >= budget;
      if (budgetReached) reasons.add(budgetReason);
      const finished = !more || budgetReached;
      const status = finished ? (reasons.size ? 'PARTIAL' : 'COMPLETED') : 'QUEUED';
      if (status === 'COMPLETED') {
        await manager.query('DELETE FROM search_results WHERE job_id=$1 AND provisional', [job.id]);
        if (job.backgroundCommune)
          await this.background.publish(manager, job.id, job.backgroundCommune);
      }
      const remaining = !more
        ? reasons.size
          ? null
          : 0
        : progress.cursor.scope === scopes.total - 1 &&
            !progress.doneScope &&
            progress.cursor.branch === 1 &&
            progress.pages !== null
          ? progress.pages >= progress.cursor.page
            ? progress.pages - progress.cursor.page + 1
            : null
          : null;
      const countsToAdd: SearchDiagnostics = {
        rawCompanies: job.branch === 1 ? info.rawCompanies : 0,
        rawEstablishments: info.rawEstablishments,
        restrictedCompanies: info.restrictedCompanies,
        restrictedEstablishments: info.restrictedEstablishments,
        closedEstablishments: closed,
        outsideArea: outside + (job.zone ? eligible.length - counts.matches - ungeolocated : 0),
        otherFilters: filtered,
        unknownWorkforce,
        invalid: info.invalid,
        expiredCachePages: 0,
        obsoleteCachePages: 0,
      };
      const diagnostics = { ...job.diagnostics };
      for (const key of Object.keys(countsToAdd) as (keyof SearchDiagnostics)[]) {
        diagnostics[key] = (diagnostics[key] ?? 0) + (repeated ? 0 : countsToAdd[key]);
      }
      if (stale) {
        const key = stale === 'expired' ? 'expiredCachePages' : 'obsoleteCachePages';
        diagnostics[key] = (diagnostics[key] ?? 0) + 1;
      }
      await manager.query(
        `UPDATE search_jobs SET status=$2,scope_index=$3,next_page=$4,pages_remaining=$5,
          pages_fetched=pages_fetched+1,api_calls=api_calls+$6,cache_hits=cache_hits+$7,
          duplicates=duplicates+$8,skipped=skipped+$9,ungeolocated=ungeolocated+$10,
          communes_processed=communes_processed+$11,partial_reasons=$12,error=NULL,failures=0,
          lease_token=NULL,lease_until=NULL,next_run_at=now(),
          finished_at=CASE WHEN $13 THEN now() ELSE NULL END,resume_allowed=$14,
          branch_page=$15,branch_signatures=$16,scope_pages=$17,batch_steps=batch_steps+1,
          diagnostics=$18,provider_totals=CASE WHEN $19 THEN
            jsonb_set(provider_totals,ARRAY[$20::text],coalesce(to_jsonb($21::int),'null'::jsonb)) ELSE provider_totals END
          WHERE id=$1`,
        [
          job.id,
          status,
          progress.cursor.scope,
          progress.cursor.page,
          remaining,
          calls,
          fresh ? 0 : 1,
          info.duplicates + counts.matches - counts.added,
          repeated
            ? 0
            : info.restrictedEstablishments +
              info.invalid +
              closed +
              outside +
              filtered +
              (job.zone ? eligible.length - counts.matches : 0),
          repeated ? 0 : ungeolocated,
          progress.doneScope &&
          scopes.current.commune &&
          (!scopes.current.section || scopes.current.section === activitySections.at(-1))
            ? 1
            : 0,
          [...reasons],
          finished,
          more,
          progress.cursor.branch,
          progress.cursor.signatures,
          progress.doneScope ? null : progress.pages,
          JSON.stringify(diagnostics),
          job.branch === 1,
          String(job.scope),
          info.totalResults,
        ],
      );
    });
  }

  private async fail(job: Lease, reason: string, calls: number, retryAt?: number): Promise<void> {
    const failures = job.failures + 1;
    const stopped = failures >= 4;
    const status = stopped
      ? retryAt
        ? 'PAUSED'
        : job.fetched
          ? 'PARTIAL'
          : 'FAILED'
      : retryAt
        ? 'RATE_LIMITED'
        : 'QUEUED';
    const timestamp = Math.min(8.63e15, retryAt ?? Date.now() + 1000 * 2 ** failures);
    await this.database.query(
      `UPDATE search_jobs SET status=$3,error=$4,api_calls=api_calls+$5,lease_token=NULL,lease_until=NULL,
       next_run_at=$6,failures=$7,finished_at=CASE WHEN $8 THEN now() END
       WHERE id=$1 AND lease_token=$2 AND status='RUNNING'`,
      [job.id, job.token, status, reason, calls, new Date(timestamp), failures, stopped],
    );
  }
}
