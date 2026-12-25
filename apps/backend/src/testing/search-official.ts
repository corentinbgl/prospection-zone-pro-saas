import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import type { SearchCriteria, SearchJob } from '@prospection/shared';
import { DataSource } from 'typeorm';
import { BusinessProvider } from '../search/data-providers/enterprises.provider.js';
import { GeographyService } from '../search/geography/geography.service.js';
import { SearchJobs } from '../search/search-jobs.service.js';
import { SearchResults } from '../search/search-results.service.js';
import { SearchWorker } from '../search/search-worker.js';
import { normalizeCriteria } from '../search/search-criteria.js';
import { primarySize, providerPageKey, resultWindow } from '../search/search-pagination.js';
import { createTestApplication } from './test-application.js';
import { grantTestPlan } from './billing-fixture.js';

process.env.SEARCH_GEOCODES_PER_PAGE ??= '0';
const app = await createTestApplication();
const database = app.get(DataSource);
const jobs = app.get(SearchJobs);
const worker = app.get(SearchWorker);
const provider = app.get(BusinessProvider);
const results = app.get(SearchResults);
const geography = app.get(GeographyService);
const tags: { user: string; org: string }[] = [];

async function actor() {
  const org = randomUUID();
  const user = randomUUID();
  await database.transaction(async (manager) => {
    await manager.query(
      "INSERT INTO users (id,email,password_hash,first_name,last_name,status) VALUES ($1,$2,'official-smoke-disabled','Essai','Local','INACTIVE')",
      [user, user + '@official-smoke.example.test'],
    );
    await manager.query('INSERT INTO organizations (id,name,slug) VALUES($1,$2,$3)', [
      org,
      'Mesure intégration Apt',
      org,
    ]);
    await grantTestPlan(manager, org, user);
  });
  const result = { org, user };
  tags.push(result);
  return result;
}

async function start(
  scope: { org: string; user: string },
  criteria: SearchCriteria,
  refresh = false,
) {
  const time = performance.now();
  const job = await jobs.start(scope.org, scope.user, criteria, refresh);
  return {
    scope,
    time,
    job,
    millisToSchedule: Math.round(performance.now() - time),
    firstPage: null as number | null,
  };
}
type Trial = Awaited<ReturnType<typeof start>>;
const finished = (row: SearchJob) =>
  ['COMPLETED', 'PARTIAL', 'FAILED', 'PAUSED'].includes(row.status);

async function finish(trials: Trial[]) {
  const visits: string[] = [];
  const timings = new Map<string, number>();
  for (let attempt = 0; attempt < 1500 && trials.some((trial) => !finished(trial.job)); attempt++) {
    if (!(await worker.step())) await wait(300);
    for (const [i, trial] of trials.entries()) {
      if (finished(trial.job)) continue;
      const previous = trial.job;
      trial.job = await jobs.get(trial.scope.org, trial.job.id);
      if (trial.job.pagesFetched > previous.pagesFetched) {
        visits.push(String(i + 1));
        trial.firstPage ??= Math.round(performance.now() - trial.time);
      }
      if (finished(trial.job))
        timings.set(trial.job.id, Math.round(performance.now() - trial.time));
    }
  }
  return {
    visits: visits.slice(0, 20).join(' → '),
    measures: trials.map(({ job, millisToSchedule, firstPage, time }) => {
      if (
        !finished(job) ||
        !job.pagesFetched ||
        job.status === 'FAILED' ||
        job.status === 'PAUSED'
      ) {
        throw new Error('La recherche officielle n’a pas abouti. ' + (job.error ?? job.status));
      }
      return {
        status: job.status,
        millisToSchedule,
        millisFirstPage: firstPage,
        millisTotal: timings.get(job.id) ?? Math.round(performance.now() - time),
        pages: job.pagesFetched,
        calls: job.apiCalls,
        cache: job.cacheHits,
        companies: job.companies,
        announced: job.announcedCompanies,
        remaining: job.pagesRemaining,
        diagnostics: job.diagnostics,
        establishments: job.establishments,
        duplicates: job.duplicates,
        excluded: job.skipped,
        withoutCoordinates: job.ungeolocated,
        communes: job.communesProcessed,
        coverage: job.partialReasons,
      };
    }),
  };
}

async function discardCache(
  criteria: SearchCriteria,
  places: string[] = [],
  radius?: { lat: number; lon: number; radiusKm: number },
) {
  const normalized = normalizeCriteria(criteria);
  const keys = (places.length ? places : [undefined]).flatMap((commune) =>
    Array.from({ length: resultWindow / primarySize }, (_, i) =>
      providerPageKey(provider.url(normalized, { commune, circle: radius }, i + 1), normalized),
    ),
  );
  await database.query('DELETE FROM provider_cache WHERE cache_key=ANY($1::text[])', [keys]);
}

try {
  const primary = await actor();
  const second = await actor();
  const apt = (await geography.communes('Apt')).some((place) => place.code === '84003');
  if (!apt) throw new Error('La commune officielle d’Apt est absente.');
  const commune: SearchCriteria = { mode: 'communes', communes: ['84003'] };
  const under20: SearchCriteria = { ...commune, workforce: '0-19' };
  const multi: SearchCriteria = { mode: 'communes', communes: ['84003', '84118'] };
  await discardCache(commune, commune.communes);
  const standard = await finish([await start(primary, commune)]);
  console.log(JSON.stringify({ standard }, null, 2));
  const warm = await finish([await start(primary, commune)]);
  console.log(JSON.stringify({ warm }, null, 2));
  if (
    standard.measures[0].pages <= 5 ||
    standard.measures[0].establishments === 0 ||
    warm.measures[0].calls !== 0
  ) {
    throw new Error('La mesure ne confirme pas la pagination étendue et le cache chaud.');
  }
  await discardCache(under20, under20.communes);
  await discardCache(multi, multi.communes);
  const concurrent = await finish(
    await Promise.all([start(primary, under20), start(second, multi)]),
  );
  console.log(JSON.stringify({ concurrent }, null, 2));
  const refreshed = await finish([await start(primary, commune, true)]);
  console.log(JSON.stringify({ refreshed }, null, 2));
  const history = await jobs.history(primary.org);
  const page = await results.page(primary.org, history[0].id, { page: 1, pageSize: 100 });
  const eligible = page.rows.find(
    (row) => row.establishment.communeCode === '84003' && row.establishment.address,
  );
  if (!eligible)
    throw new Error('Aucun établissement diffusible avec adresse à Apt dans les pages mesurées.');
  const siren: SearchCriteria = { mode: 'company', query: eligible.company.siren };
  const siret: SearchCriteria = { mode: 'company', query: eligible.establishment.siret };
  await discardCache(siren);
  await discardCache(siret);
  const simple = await finish([await start(primary, siren), await start(second, siret)]);
  if (simple.measures.some((measure) => !measure.establishments))
    throw new Error('La recherche réelle par identifiant n’a renvoyé aucun résultat.');
  console.log(JSON.stringify({ apt, simple }, null, 2));
} finally {
  for (const { org, user } of tags) {
    await database.query('DELETE FROM organizations WHERE id=$1', [org]);
    await database.query('DELETE FROM users WHERE id=$1', [user]);
  }
  await app.close();
}
