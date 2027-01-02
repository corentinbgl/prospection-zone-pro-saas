import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException, type INestApplication } from '@nestjs/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type {
  ActiveSession,
  AuthState,
  CrmImportJob,
  CrmSession,
  OrganizationSummary,
  UserProfile,
} from '@prospection/shared';
import { DataSource } from 'typeorm';
import ExcelJS from 'exceljs';
import type { SearchCriteria, SearchJob, SearchPage } from '@prospection/shared';
import { SearchWorker } from '../search/search-worker.js';
import { CommuneRefresh } from '../search/commune-refresh.js';
import { BusinessProvider } from '../search/data-providers/enterprises.provider.js';
import { ProviderError } from '../search/data-providers/provider-http.js';
import { GeographyService } from '../search/geography/geography.service.js';
import { PublicDirectory } from '../search/public-directory.js';
import { normalizeCriteria } from '../search/search-criteria.js';
import { providerPageKey } from '../search/search-pagination.js';
import { installSearchFixture } from './search-fixtures.js';
import { normalizeBusinessPage } from '../search/data-providers/normalize-business.js';
import { SearchJobs } from '../search/search-jobs.service.js';
import { databaseOptions } from '../database/database.options.js';
import { bootstrapSuperAdmin } from '../identity/admin-bootstrap.js';
import { AuthService } from '../identity/auth.service.js';
import {
  AuditLog,
  AuthSession,
  AuthToken,
  OrganizationMember,
  User,
} from '../identity/identity.entities.js';
import { OrganizationsService } from '../identity/organizations.service.js';
import { digest } from '../identity/security.js';
import { captureLink, linkToken, resetSubject, verificationSubject } from './mailpit.js';
import { createTestApplication } from './test-application.js';
import { testEnvironment } from './test-environment.js';
import { grantTestPlan } from './billing-fixture.js';
import type { PlanCode } from '@prospection/shared';
import type { BillingAccount, BillingCatalog } from '@prospection/shared';
import { QuotaExceeded, Usage } from '../billing/usage.service.js';
import { Entitlements } from '../billing/entitlements.service.js';
import { StripeGateway } from '../billing/stripe-gateway.js';
import { StripeReconciliation } from '../billing/stripe-reconciliation.js';
import Stripe from 'stripe';
import { OsrmProvider } from '../routes/osrm.provider.js';
import { RouteCandidates } from '../routes/route-candidates.js';
import type { RouteDetail, RouteInput, RouteJob } from '@prospection/shared';

jest.setTimeout(20_000);
const initialPassword = 'un premier mot de passe de test';
const nextPassword = 'un autre mot de passe de test';
const { appOrigin } = testEnvironment();
let app: INestApplication;
let database: DataSource;
let base: string;

class BrowserSession {
  readonly cookies = new Map<string, string>();

  async send(
    path: string,
    method = 'GET',
    body?: object,
    protection: 'valid' | 'missing' | 'wrong-origin' | 'wrong-token' = 'valid',
  ): Promise<Response> {
    const headers = new Headers();
    if (method !== 'GET') {
      if (protection !== 'missing') {
        await this.send('/auth/csrf');
        headers.set(
          'X-XSRF-TOKEN',
          protection === 'wrong-token' ? 'a'.repeat(43) : (this.cookies.get('XSRF-TOKEN') ?? ''),
        );
      }
      headers.set('Origin', protection === 'wrong-origin' ? 'http://example.test' : appOrigin);
    }
    headers.set('Cookie', [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; '));
    if (body) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';', 1)[0];
      const index = pair.indexOf('=');
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }

  login(email: string, password = initialPassword): Promise<Response> {
    return this.send('/auth/login', 'POST', { email, password });
  }
}

function registration() {
  const id = randomUUID();
  return {
    email: `${id}@integration.example.test`,
    firstName: 'Camille',
    lastName: 'Martin',
    organizationName: `Équipe ${id}`,
    password: initialPassword,
  };
}

async function register(client = new BrowserSession(), input = registration()) {
  const response = await client.send('/auth/register', 'POST', input);
  expect(response.status).toBe(202);
  return input;
}

async function verify(client: BrowserSession, email: string): Promise<void> {
  const token = linkToken(await captureLink(email, verificationSubject));
  expect((await client.send('/auth/verify-email', 'POST', { token })).status).toBe(204);
}

async function account(plan?: Exclude<PlanCode, 'DECOUVERTE'>) {
  const client = new BrowserSession();
  const input = await register(client);
  await verify(client, input.email);
  const login = await client.login(input.email);
  expect(login.status).toBe(200);
  const state = (await login.json()) as AuthState;
  const org = state.activeOrganization;
  if (!org) throw new Error('Inscription sans organisation.');
  if (plan) await grantTestPlan(database.manager, org.id, state.user.id, plan);
  return { client, input, user: state.user, org };
}

beforeAll(async () => {
  app = await createTestApplication();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  database = app.get(DataSource);
}, 30_000);

afterAll(async () => {
  await app?.close();
});

describe('Import guidé et phoning par liste', () => {
  async function importDone(client: BrowserSession, id: string) {
    for (let attempt = 0; attempt < 75; attempt++) {
      const response = await client.send('/crm/import/jobs/' + id);
      expect(response.status).toBe(200);
      const data = (await response.json()) as CrmImportJob;
      if (data.status === 'FAILED') throw new Error(data.error ?? 'Import interrompu.');
      if (data.status === 'DONE') return data;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    throw new Error('Délai de traitement dépassé.');
  }

  it('reprend un rapprochement officiel ralenti et réutilise la fiche mise en cache', async () => {
    const { client } = await account('BUSINESS');
    const siren = String(960000000 + Math.floor(Math.random() * 9000000));
    const siret = siren + '00001';
    const establishment = {
      siret,
      commune: '84003',
      libelle_commune: 'Apt',
      etat_administratif: 'A',
      statut_diffusion_etablissement: 'O',
      est_siege: true,
      adresse: '1 rue du test à Apt',
    };
    const page = normalizeBusinessPage(
      {
        results: [
          {
            siren,
            nom_raison_sociale: 'Import après délai',
            statut_diffusion: 'O',
            etat_administratif: 'A',
            opposition_diffusion_commerciale: false,
            siege: establishment,
            matching_etablissements: [establishment],
          },
        ],
      },
      1,
    );
    const source = jest
      .spyOn(app.get(BusinessProvider), 'fetchPage')
      .mockRejectedValueOnce(new ProviderError('Limite simulée', 1, Date.now() + 1000))
      .mockResolvedValue(page);
    try {
      const requestId = randomUUID();
      const request = {
        name: 'reprise.csv',
        file: Buffer.from('SIRET\n' + siret).toString('base64'),
        destination: 'NONE',
        requestId,
      };
      expect((await client.send('/crm/import/jobs', 'POST', request)).status).toBe(201);
      expect(await importDone(client, requestId)).toMatchObject({
        created: 1,
        processed: 1,
        issues: [],
      });
      expect(source).toHaveBeenCalledTimes(2);
      const replay = randomUUID();
      expect(
        (await client.send('/crm/import/jobs', 'POST', { ...request, requestId: replay })).status,
      ).toBe(201);
      expect(await importDone(client, replay)).toMatchObject({
        created: 0,
        existing: 1,
        issues: [],
      });
      expect(source).toHaveBeenCalledTimes(2);
    } finally {
      source.mockRestore();
    }
  });

  it('importe 500 lignes et réimporte les exports CSV et Excel sans écraser les champs renseignés', async () => {
    const { client } = await account('BUSINESS');
    const foreign = await account('BUSINESS');
    const siren = String(970000000 + Math.floor(Math.random() * 9000000));
    const ids = Array.from(
      { length: 498 },
      (_, index) => siren + String(index + 1).padStart(5, '0'),
    );
    await database.query(
      `INSERT INTO companies(siren,profile,source,updated_at,valid_until)
       VALUES($1::text,jsonb_build_object('siren',$1::text,'name','Prospects synthétiques'),'Test',now(),now()+interval '1 hour')`,
      [siren],
    );
    await database.query(
      `INSERT INTO establishments(siret,siren,profile,updated_at,valid_until)
       SELECT siret,$1,jsonb_build_object('siret',siret,'communeName','Apt','address','1 rue des Tests'),now(),now()+interval '1 hour'
       FROM unnest($2::text[]) AS siret`,
      [siren, ids],
    );
    const initial = {
      name: 'Portefeuille décembre.csv',
      requestId: randomUUID(),
      destination: 'NEW',
      listName: 'Portefeuille décembre',
      file: Buffer.from(
        [
          'Nom de l’entreprise;Ville;Nom du gérant ou dirigeant;SIRET;Adresse complète',
          ...[...ids, ids[0], '12'].map(
            (id) => 'Prospect synthétique;Apt;Léa Test;' + id + ';1 rue des Tests',
          ),
        ].join('\n'),
      ).toString('base64'),
    };
    const preview = await client.send('/crm/import/analyze', 'POST', {
      name: initial.name,
      file: initial.file,
    });
    expect(await preview.json()).toMatchObject({
      ready: 498,
      duplicates: 1,
      check: 1,
      total: 500,
      automatic: 0,
      mapping: { name: 0, town: 1, officer: 2, siret: 3, address: 4 },
    });
    const start = await client.send('/crm/import/jobs', 'POST', initial);
    expect(start.status).toBe(201);
    const first = (await start.json()) as CrmImportJob;
    expect(first.processed).toBe(0);
    expect((await foreign.client.send('/crm/import/jobs/' + first.id)).status).toBe(404);
    const finished = await importDone(client, first.id);
    expect(finished).toMatchObject({
      processed: 500,
      created: 498,
      existing: 0,
      linked: 498,
      duplicates: 1,
      excluded: 0,
      issues: [expect.objectContaining({ line: 501, reason: 'SIRET invalide.' })],
    });
    const retry = await client.send('/crm/import/jobs', 'POST', initial);
    expect(await retry.json()).toMatchObject({ id: first.id, created: 498, listId: first.listId });
    expect(await (await client.send('/crm/lists')).json()).toEqual([
      expect.objectContaining({ id: first.listId, size: 498, remaining: 498 }),
    ]);

    const [existing] = await database.query<{ id: string }[]>(
      'SELECT id FROM prospects WHERE siret=$1',
      [ids[0]],
    );
    expect(
      (
        await client.send('/crm/prospects/' + existing.id + '/contacts', 'POST', {
          phone: '0102030405',
          primary: true,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await client.send('/crm/prospects/' + existing.id + '/notes', 'POST', {
          content: 'Note privée conservée',
        })
      ).status,
    ).toBe(201);
    const makeList = await client.send('/crm/lists', 'POST', { name: 'Réimport' });
    const destination = (await makeList.json()) as { id: string };
    for (const format of ['csv', 'xlsx']) {
      const actual = await client.send('/crm/export/' + format, 'POST', {
        ids: [existing.id],
        advanced: true,
        notes: true,
      });
      expect(actual.status).toBe(201);
      const file = Buffer.from(await actual.arrayBuffer()).toString('base64');
      const payload = {
        requestId: randomUUID(),
        name: 'export-prospection.' + format,
        file,
        destination: 'EXISTING',
        listId: destination.id,
      };
      const imported = await client.send('/crm/import/jobs', 'POST', payload);
      expect(imported.status).toBe(201);
      const data = await importDone(client, payload.requestId);
      expect(data).toMatchObject({
        created: 0,
        existing: 1,
        linked: format === 'csv' ? 1 : 0,
        duplicates: 1,
        issues: [],
      });
    }
    const correction = await client.send('/crm/import/jobs/' + first.id + '/correct', 'POST', {
      line: 501,
      siret: ids[1],
    });
    expect(correction.status).toBe(201);
    expect(await correction.json()).toMatchObject({ issues: [], created: 498, linked: 498 });
    expect(await (await client.send('/crm/prospects/' + existing.id)).json()).toMatchObject({
      contacts: [expect.objectContaining({ phone: '0102030405' })],
      notes: [expect.objectContaining({ content: 'Note privée conservée' })],
    });
  });

  it('ouvre le phoning d’une liste, ajoute un téléphone et distingue un numéro introuvable d’un appel', async () => {
    installSearchFixture(app);
    const { client, org, user } = await account('BUSINESS');
    const file = Buffer.from(
      'SIRET\n99004000100001\n99004000200001\n99004000300001\n99004000500001',
    ).toString('base64');
    const requestId = randomUUID();
    expect(
      (
        await client.send('/crm/import/jobs', 'POST', {
          name: 'Appels.csv',
          file,
          destination: 'NEW',
          listName: 'Appels',
          requestId,
        })
      ).status,
    ).toBe(201);
    const job = await importDone(client, requestId);
    expect(job).toMatchObject({
      created: 3,
      linked: 3,
      issues: [expect.objectContaining({ line: 5 })],
    });
    const start = { listIds: [job.listId], includeWithoutPhone: true, requestId: randomUUID() };
    const session = (await (await client.send('/crm/phoning', 'POST', start)).json()) as CrmSession;
    expect(session).toMatchObject({ total: 3, withoutPhone: 3, calls: 0, listIds: [job.listId] });
    expect(
      await (
        await client.send('/crm/phoning', 'POST', { ...start, requestId: randomUUID() })
      ).json(),
    ).toMatchObject({ id: session.id });
    const route = '/crm/phoning/' + session.id;
    const skip = await client.send(route + '/state', 'POST', {
      action: 'SKIP',
      itemId: session.current?.itemId,
    });
    expect(await skip.json()).toMatchObject({ pending: 2, skipped: 1, calls: 0 });
    const revisit = await client.send(route + '/state', 'POST', {
      action: 'REVISIT',
      itemId: session.current?.itemId,
    });
    expect(await revisit.json()).toMatchObject({ current: session.current });
    const contact = await client.send(route + '/phone', 'PATCH', {
      itemId: session.current?.itemId,
      phone: '0102030405',
    });
    expect(contact.status).toBe(200);
    const contactId = ((await contact.json()) as { id: string }).id;
    const call = (await (
      await client.send(route + '/calls', 'POST', {
        requestId: randomUUID(),
        itemId: session.current?.itemId,
        contactId,
        outcome: 'CALL_BACK',
        nextDue: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).json()) as { session: CrmSession };
    expect(call.session).toMatchObject({ done: 1, pending: 2, calls: 1 });
    const noCall = {
      requestId: randomUUID(),
      itemId: call.session.current?.itemId,
      outcome: 'WRONG_NUMBER',
      noCall: true,
      note: 'Numéro introuvable',
    };
    const result = await client.send(route + '/calls', 'POST', noCall);
    expect(await result.json()).toMatchObject({ session: { done: 2, pending: 1, calls: 1 } });
    expect(await (await client.send(route + '/calls', 'POST', noCall)).json()).toMatchObject({
      session: { done: 2, calls: 1 },
    });
    const snapshot = (await (await client.send(route)).json()) as CrmSession;
    const blockage = await client.send(
      '/crm/prospects/' + snapshot.current?.prospectId + '/suppression',
      'POST',
      { channel: 'PHONE', reason: 'Opposition pendant la session' },
    );
    expect(blockage.status).toBe(201);
    expect(
      (
        await client.send(route + '/phone', 'PATCH', {
          itemId: snapshot.current?.itemId,
          phone: '0102030406',
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await client.send(route + '/calls', 'POST', {
          ...noCall,
          requestId: randomUUID(),
          itemId: snapshot.current?.itemId,
        })
      ).status,
    ).toBe(409);
    const [count] = await database.query<{ total: number }[]>(
      'SELECT count(*)::int AS total FROM reminders WHERE organization_id=$1 AND assignee_id=$2',
      [org.id, user.id],
    );
    expect(count.total).toBe(1);
  });
});

describe('Migrations et contrat HTTP', () => {
  it('applique et révoque la migration d’identité dans une base de test créée pour le contrôle', async () => {
    const name = `migration_test_${randomUUID().replaceAll('-', '')}`;
    const temporary = new DataSource(
      databaseOptions({ ...testEnvironment().values, POSTGRES_DB: name }),
    );
    await database.query(`CREATE DATABASE "${name}"`);
    try {
      await temporary.initialize();
      const applied = await temporary.runMigrations();
      expect(applied.map(({ name }) => name)).toContain('CreateIdentity1796169600000');
      for (const migration of applied.slice(1)) {
        expect(migration.name).toBeDefined();
        await temporary.undoLastMigration();
      }
      const [result] = await temporary.query<{ identity: string | null; spatial: boolean }[]>(`
        SELECT to_regclass('users') AS identity,
          EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS spatial
      `);
      expect(result).toEqual({ identity: null, spatial: true });
    } finally {
      if (temporary.isInitialized) await temporary.destroy();
      await database.query(`DROP DATABASE "${name}"`);
    }
  });

  it('sert Swagger et décrit les paramètres, permissions et résultats des routes d’identité', async () => {
    const client = new BrowserSession();
    expect((await client.send('/docs')).status).toBe(200);
    const response = await client.send('/docs-json');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      paths: {
        '/api/health': { get: { responses: { '200': {}, '503': {} } } },
        '/api/auth/login': { post: { responses: { '200': {}, '401': {}, '429': {} } } },
        '/api/organizations/{id}': {
          get: {
            parameters: expect.arrayContaining([
              expect.objectContaining({ name: 'id', in: 'path' }),
            ]),
          },
          patch: { responses: { '200': {}, '403': {}, '404': {} } },
        },
        '/api/admin/access': { get: { responses: { '200': {}, '403': {} } } },
      },
    });
  });
});

describe('CRM commercial', () => {
  const firstSiret = '99005000100001';
  const secondSiret = '99005000200001';
  let owner: Awaited<ReturnType<typeof account>>;
  let other: Awaited<ReturnType<typeof account>>;
  let jobId: string;
  let firstId: string;
  let secondId: string;
  let mockDirectoryPage: ReturnType<typeof normalizeBusinessPage>;

  beforeAll(async () => {
    await database.query('DELETE FROM auth_rate_limits');
    owner = await account('BUSINESS');
    other = await account('BUSINESS');
    const fixtures = [firstSiret, secondSiret].map((siret, index) => {
      const siege = {
        siret,
        adresse: '12 rue du Test 84400 Apt',
        commune: '84003',
        libelle_commune: 'Apt',
        statut_diffusion_etablissement: 'O',
        etat_administratif: 'A',
        est_siege: true,
      };
      return {
        siren: siret.slice(0, 9),
        nom_raison_sociale: index ? 'Atelier de validation' : '=Atelier de validation',
        etat_administratif: 'A',
        statut_diffusion: 'O',
        opposition_diffusion_commerciale: false,
        siege,
        matching_etablissements: [siege],
      };
    });
    mockDirectoryPage = normalizeBusinessPage({ results: fixtures, total_pages: 1 }, 0);
    await database.transaction((tx) =>
      app.get(PublicDirectory).save(tx, mockDirectoryPage, 'crm-test-fixture'),
    );
    const job = await app
      .get(SearchJobs)
      .start(owner.org.id, owner.user.id, { mode: 'communes', communes: ['84003'] });
    jobId = job.id;
    await database.query(
      "UPDATE search_jobs SET status='COMPLETED',finished_at=now() WHERE id=$1",
      [jobId],
    );
    await database.query(
      'INSERT INTO search_results(job_id,siret) SELECT $1,siret FROM unnest($2::text[]) AS siret',
      [jobId, [firstSiret, secondSiret]],
    );
  });
  afterAll(async () => {
    await database.query('DELETE FROM auth_rate_limits');
  });

  async function send<T = Record<string, unknown>>(
    path: string,
    method = 'GET',
    body?: object,
    status = method === 'POST' ? 201 : 200,
    client = owner.client,
  ) {
    const res = await client.send('/crm/' + path, method, body);
    const raw = await res.text();
    expect({
      status: res.status,
      error: res.status >= 400 && res.status !== status ? raw : undefined,
    }).toEqual({ status, error: undefined });
    return (raw ? JSON.parse(raw) : null) as T;
  }
  it('ajoute un résultat et un lot, déduplique et conserve les prospects lors de la suppression d’une liste', async () => {
    const a = await send<{ id: string }>('lists', 'POST', { name: 'Appels test' });
    const b = await send<{ id: string }>('lists', 'POST', { name: 'Visites test' });
    expect(
      await send('search/' + jobId, 'POST', {
        scope: 'selected',
        sirets: [firstSiret],
        listId: a.id,
      }),
    ).toMatchObject({ created: 1, linked: 1 });
    expect(
      await send('search/' + jobId, 'POST', { scope: 'filtered', listId: b.id }),
    ).toMatchObject({ created: 1, existing: 1, linked: 2 });
    const rows = await send<{ rows: { id: string; siret: string; lists: { id: string }[] }[] }>(
      'prospects',
    );
    firstId = rows.rows.find((row) => row.siret === firstSiret)!.id;
    secondId = rows.rows.find((row) => row.siret === secondSiret)!.id;
    expect(rows.rows.find((row) => row.id === firstId)?.lists.map((item) => item.id)).toEqual([
      a.id,
      b.id,
    ]);
    await send('lists/' + a.id, 'DELETE');
    expect(await send('prospects?listId=' + b.id)).toMatchObject({ total: 2 });
    expect(await send('presence', 'POST', { sirets: [firstSiret] }, 201, other.client)).toEqual([]);
    await send('search/' + jobId, 'POST', { scope: 'filtered' }, 404, other.client);
    await send('prospects/' + firstId, 'GET', undefined, 404, other.client);
    await send('export/csv', 'POST', { ids: [firstId] }, 404, other.client);
    const csv = await owner.client.send('/crm/export/csv', 'POST', { ids: [firstId] });
    expect(csv.status).toBe(201);
    expect(await csv.text()).toContain(`"'=Atelier de validation"`);
  });
  it('gère les contacts et les notes, et audite les changements de statut', async () => {
    await send('prospects/' + firstId, 'PATCH', { status: 'TO_CONTACT', priority: 'HIGH' });
    await send('prospects/' + firstId + '/contacts', 'POST', {
      firstName: 'Léa',
      lastName: 'Test',
      primary: true,
      phone: '0102030405',
      email: 'lea@example.test',
      source: 'Fichier utilisateur',
    });
    await send('prospects/' + firstId + '/contacts', 'POST', { lastName: 'Test bis' });
    await send('prospects/' + firstId + '/notes', 'POST', { content: 'Note privée du scénario.' });
    expect(await send('prospects/' + firstId)).toMatchObject({
      prospect: { priority: 'HIGH', status: 'TO_CONTACT' },
      contacts: [{ firstName: 'Léa', primary: true }, { lastName: 'Test bis' }],
      notes: [{ content: 'Note privée du scénario.' }],
      activity: expect.arrayContaining([
        expect.objectContaining({ kind: 'STATUS', details: { from: 'NEW', to: 'TO_CONTACT' } }),
      ]),
    });
    await database.manager.insert(OrganizationMember, {
      organizationId: owner.org.id,
      userId: other.user.id,
      role: 'VIEWER',
      status: 'ACTIVE',
    });
    expect(
      (
        await other.client.send('/auth/active-organization', 'PATCH', {
          organizationId: owner.org.id,
        })
      ).status,
    ).toBe(200);
    await send('prospects/' + firstId, 'GET', undefined, 200, other.client);
    await send(
      'prospects/' + firstId + '/notes',
      'POST',
      { content: 'Modification refusée' },
      403,
      other.client,
    );
    await send(
      'import/commit',
      'POST',
      { rows: [{ siret: firstSiret }], mode: 'IGNORE', requestId: randomUUID() },
      403,
      other.client,
    );
    await send('export/xlsx', 'POST', { ids: [firstId] }, 403, other.client);
  });
  it('lit CSV et XLSX, ignore les formules et valide les doublons seulement une fois', async () => {
    const csv = Buffer.from('SIRET;Nom\n' + firstSiret + ';"Atelier; test"', 'utf8').toString(
      'base64',
    );
    expect(await send('import/preview', 'POST', { name: 'contacts.csv', file: csv })).toMatchObject(
      { headers: ['SIRET', 'Nom'], rows: [[firstSiret, 'Atelier; test']] },
    );
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Test');
    sheet.addRow(['SIRET', 'Calcul']);
    sheet.addRow([secondSiret, { formula: '1+1', result: 2 }]);
    expect(
      await send('import/preview', 'POST', {
        name: 'contacts.xlsx',
        file: Buffer.from(await book.xlsx.writeBuffer()).toString('base64'),
      }),
    ).toMatchObject({ rows: [[secondSiret, '']] });
    await send('import/resolve', 'POST', { siret: '123' }, 400);
    const valid = await send('import/resolve', 'POST', { siret: secondSiret });
    expect(valid).toMatchObject({
      resolved: secondSiret,
      candidates: [expect.objectContaining({ siret: secondSiret })],
    });
    const stub = jest
      .spyOn(app.get(BusinessProvider), 'fetchPage')
      .mockResolvedValueOnce(mockDirectoryPage);
    try {
      expect(
        await send('import/resolve', 'POST', {
          name: 'Atelier de validation',
          address: '12 rue du Test 84400 Apt',
        }),
      ).toMatchObject({
        resolved: null,
        candidates: [
          expect.objectContaining({ siret: firstSiret }),
          expect.objectContaining({ siret: secondSiret }),
        ],
      });
    } finally {
      stub.mockRestore();
    }
    const payload = {
      rows: [
        { siret: secondSiret, contact: 'Contact importé', phone: '0102030406' },
        { siret: secondSiret, contact: 'Contact importé', phone: '0102030406' },
      ],
      mode: 'FILL',
      requestId: randomUUID(),
    };
    const result = await send('import/commit', 'POST', payload);
    expect(result).toMatchObject({ created: 0, existing: 1, excluded: 1 });
    expect(await send('import/commit', 'POST', payload)).toEqual(result);
    expect(await send('prospects/' + secondId)).toMatchObject({
      contacts: [{ lastName: 'Contact importé', phone: '0102030406' }],
    });
  });
  it('reprend le phoning, traite un rendez-vous une seule fois et détecte le chevauchement', async () => {
    const detail = await send<{ contacts: { id: string }[] }>('prospects/' + firstId);
    expect(await send('phoning/preview', 'POST', { ids: [firstId, secondId] })).toMatchObject({
      withPhone: 2,
      opposed: 0,
    });
    const session = await send<{ id: string; current: { itemId: string; prospectId: string } }>(
      'phoning',
      'POST',
      { ids: [firstId, secondId] },
    );
    expect(session.current.prospectId).toBe(firstId);
    await send('phoning/' + session.id + '/state', 'POST', { action: 'PAUSE' });
    expect(await send('phoning/' + session.id)).toMatchObject({
      status: 'PAUSED',
      current: session.current,
    });
    await send('phoning/' + session.id + '/state', 'POST', { action: 'RESUME' });
    const date = new Date(Date.now() + 3600_000).toISOString();
    const body = {
      itemId: session.current.itemId,
      requestId: randomUUID(),
      outcome: 'APPOINTMENT',
      contactId: detail.contacts[0].id,
      appointment: {
        title: 'Visite de validation',
        startsAt: date,
        address: '12 rue du Test 84400 Apt',
      },
    };
    const a = await send<{ id: string; session: { pending: number; done: number } }>(
      'phoning/' + session.id + '/calls',
      'POST',
      body,
    );
    expect(a.session).toMatchObject({ pending: 1, done: 1 });
    expect(await send('phoning/' + session.id + '/calls', 'POST', body)).toMatchObject({
      id: a.id,
    });
    expect(await send('prospects/' + firstId)).toMatchObject({
      appointments: [{ title: 'Visite de validation' }],
      calls: [{ id: a.id }],
    });
    await send(
      'prospects/' + secondId + '/appointments',
      'POST',
      { title: 'Créneau en conflit', startsAt: date },
      409,
    );
    const row = await send<{ appointments: { id: string }[] }>('prospects/' + firstId);
    await send('prospects/' + firstId + '/appointments/' + row.appointments[0].id, 'PATCH', {
      title: 'Visite déplacée',
      startsAt: new Date(Date.now() + 7200_000).toISOString(),
    });
    await send('phoning/' + session.id + '/state', 'POST', { action: 'FINISH' });
  });
  it('classe les relances, produit une notification unique et calcule les opportunités signées', async () => {
    const overdue = await send<{ id: string }>('prospects/' + firstId + '/reminders', 'POST', {
      kind: 'TASK',
      title: 'Relance en retard',
      dueAt: new Date(Date.now() - 3600000).toISOString(),
    });
    const a = await send<{ unread: number; rows: { kind: string }[] }>('notifications');
    const b = await send('notifications');
    expect(b).toEqual(a);
    expect(a.rows.filter((row) => row.kind === 'REMINDER_LATE')).toHaveLength(1);
    const open = await send<{ id: string }>('prospects/' + firstId + '/opportunities', 'POST', {
      title: 'Services de test',
      estimate: 55000,
      status: 'PROPOSAL',
    });
    await send('prospects/' + firstId + '/opportunities/' + open.id, 'PATCH', {
      title: 'Services de test',
      estimate: 55000,
      finalAmount: 39000,
      status: 'WON',
    });
    await send('prospects/' + firstId + '/opportunities', 'POST', {
      title: 'Autre dossier',
      status: 'LOST',
      lossReason: 'Budget',
    });
    await send('prospects/' + firstId + '/opportunities', 'POST', { title: 'Opportunité ouverte' });
    expect(await send('dashboard')).toMatchObject({
      active: 2,
      callsToday: 1,
      overdue: 1,
      wonAmount: 39000,
      opportunitiesOpen: 1,
    });
    await send('prospects/' + firstId + '/reminders/' + overdue.id, 'PATCH', {
      kind: 'TASK',
      title: 'Relance terminée',
      dueAt: new Date(Date.now() - 3600000).toISOString(),
      status: 'DONE',
    });
    expect(await send('dashboard')).toMatchObject({ overdue: 0 });
    const quote = await send<{ id: string }>('prospects/' + firstId + '/opportunities', 'POST', {
      title: 'Devis test',
      status: 'QUOTE',
    });
    await send('prospects/' + firstId + '/opportunities/' + quote.id, 'PATCH', {
      title: 'Devis test confirmé',
      status: 'QUOTE',
    });
    const inbox = await send<{ rows: { kind: string }[] }>('notifications');
    expect(inbox.rows.filter((row) => row.kind === 'OPPORTUNITY_ACTION')).toHaveLength(1);
  });
  it('bloque les appels et conserve l’opposition après archivage, suppression et réimport', async () => {
    await send('prospects/' + secondId + '/reminders', 'POST', {
      kind: 'PHONE',
      title: 'Appel futur',
      dueAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    await send('prospects/' + secondId + '/suppression', 'POST', {
      channel: 'ALL',
      reason: 'Demande explicite du contact test',
    });
    expect(await send('prospects/' + secondId)).toMatchObject({
      prospect: { status: 'DO_NOT_CONTACT', phoneBlocked: true },
      reminders: [{ status: 'CANCELLED' }],
    });
    expect(await send('phoning/preview', 'POST', { ids: [secondId] })).toMatchObject({
      withPhone: 0,
      opposed: 1,
    });
    await send('prospects/' + secondId, 'PATCH', { status: 'TO_CONTACT' }, 409);
    await send('prospects/' + secondId, 'PATCH', { status: 'ARCHIVED' });
    await send('prospects/' + secondId + '/erase', 'POST', {
      reason: 'Suppression des données commerciales de test',
    });
    expect(
      await send('import/commit', 'POST', {
        rows: [{ siret: secondSiret, contact: 'Contact réimporté' }],
        mode: 'FILL',
        requestId: randomUUID(),
      }),
    ).toMatchObject({ created: 0, excluded: 1 });
    await send('prospects/' + secondId, 'GET', undefined, 404);
  });

  it('retire les données publiques périmées des fiches et exports en conservant les notes privées', async () => {
    await database.query('UPDATE establishments SET valid_until=now() WHERE siret=$1', [
      firstSiret,
    ]);
    expect(await send('prospects/' + firstId)).toMatchObject({
      prospect: { name: null, publicAvailable: false },
      business: null,
      notes: [{ content: 'Note privée du scénario.' }],
    });
    const csv = await owner.client.send('/crm/export/csv', 'POST', { ids: [firstId], notes: true });
    expect(csv.status).toBe(201);
    const file = await csv.text();
    expect(file).not.toContain(firstSiret);
    expect(file).not.toContain('Note privée');
  });
});

describe('Recherche d’entreprises et restrictions de diffusion', () => {
  let fixture: ReturnType<typeof installSearchFixture>;
  let worker: SearchWorker;
  const criteria: SearchCriteria = { mode: 'communes', communes: ['84003', '84118'] };

  beforeAll(async () => {
    await database.query('DELETE FROM auth_rate_limits');
    await database.query('DELETE FROM provider_cache');
    await database.query("DELETE FROM companies WHERE siren LIKE '99004000%'");
    await database.query(`UPDATE search_jobs j SET status='CANCELLED',lease_token=NULL,lease_until=NULL
      FROM users u WHERE j.user_id=u.id AND u.email LIKE '%@integration.example.test'
      AND j.status IN ('QUEUED','RUNNING','RATE_LIMITED','PAUSED')`);
    fixture = installSearchFixture(app);
    worker = app.get(SearchWorker);
  });

  afterAll(async () => {
    await database.query('DELETE FROM auth_rate_limits');
  });

  async function launch(client: BrowserSession, input: SearchCriteria) {
    const response = await client.send('/search/jobs', 'POST', input);
    expect(response.status).toBe(201);
    return (await response.json()) as SearchJob;
  }
  async function page(client: BrowserSession, job: SearchJob, query = '') {
    const response = await client.send('/search/jobs/' + job.id + '/results' + query);
    expect(response.status).toBe(200);
    return (await response.json()) as SearchPage;
  }
  async function state(client: BrowserSession, job: SearchJob) {
    return (await (await client.send('/search/jobs/' + job.id)).json()) as SearchJob;
  }

  it('actualise les deux communes une fois, partage les fiches et retire les changements de statut', async () => {
    const { client, org } = await account('BUSINESS');
    const other = await account('BUSINESS');
    const refresh = app.get(CommuneRefresh);
    const cities = ['84007', '13027'];
    const input: SearchCriteria = { mode: 'communes', communes: cities, workforce: '0-19' };
    const siren = (index: number) => '99007300' + index;
    let updated = false;
    const provider = jest
      .spyOn(app.get(BusinessProvider), 'fetchPage')
      .mockImplementation(async (url) => {
        const commune = url.searchParams.get('code_commune');
        const indices =
          url.searchParams.get('section_activite_principale') !== 'F'
            ? []
            : commune === '84007'
              ? updated
                ? [1, 2, 3, 5]
                : [1, 2, 3, 4]
              : [6];
        const results = indices.map((index) => {
          const row = {
            siret: siren(index) + '00001',
            commune,
            etat_administratif: 'A',
            statut_diffusion_etablissement: 'O',
            tranche_effectif_salarie: updated && index === 3 ? '12' : '01',
          };
          return {
            siren: siren(index),
            nom_raison_sociale: 'Commune ' + index,
            activite_principale: '43.21A',
            statut_diffusion: 'O',
            etat_administratif: updated && index === 1 ? 'C' : 'A',
            opposition_diffusion_commerciale: updated && index === 2,
            matching_etablissements: [row],
            siege: row,
          };
        });
        return normalizeBusinessPage(
          { results, total_results: results.length, total_pages: results.length ? 1 : 0 },
          1,
        );
      });
    const original = Date.now;
    try {
      refresh.communes.push(...cities);
      await Promise.all([refresh.schedule(), refresh.schedule()]);
      for (let i = 0; i < 42; i++) await worker.step();
      expect(provider).toHaveBeenCalledTimes(42);
      const first = await launch(client, input);
      expect(first).toMatchObject({
        status: 'COMPLETED',
        establishments: 5,
        apiCalls: 0,
        preliminary: false,
      });
      expect(first.snapshotAt).toBeTruthy();
      await database.query(
        "INSERT INTO suppression_lists(organization_id,siret,channel,reason) VALUES ($1,$2,'ALL','Opposition de test')",
        [org.id, siren(6) + '00001'],
      );
      expect((await page(client, first)).total).toBe(4);
      expect((await launch(other.client, input)).establishments).toBe(5);
      expect(provider).toHaveBeenCalledTimes(42);
      await database.query(
        "UPDATE search_jobs SET finished_at=now()-interval '13 hours' WHERE background_commune=ANY($1::text[])",
        [cities],
      );
      jest.spyOn(Date, 'now').mockImplementation(() => original() + 120000);
      updated = true;
      for (let i = 0; i < 42; i++) await worker.step();
      expect(provider).toHaveBeenCalledTimes(84);
      const next = await launch(other.client, input);
      expect(next).toMatchObject({ status: 'COMPLETED', establishments: 2, apiCalls: 0 });
      expect((await page(other.client, next)).rows.map((row) => row.company.siren).sort()).toEqual([
        siren(5),
        siren(6),
      ]);
      expect((await page(client, first)).total).toBe(0);
      expect((await client.send('/search/establishments/' + siren(2) + '00001')).status).toBe(404);
      await database.query('UPDATE establishments SET valid_until=now() WHERE siren=$1', [
        siren(5),
      ]);
      const partial = await launch(other.client, input);
      expect(partial).toMatchObject({ status: 'QUEUED', establishments: 1, preliminary: true });
      expect(
        (await other.client.send('/search/jobs/' + partial.id + '/state/cancel', 'POST', {}))
          .status,
      ).toBe(201);
    } finally {
      jest.restoreAllMocks();
      refresh.communes.splice(0);
      await database.query('DELETE FROM search_jobs WHERE background_commune=ANY($1::text[])', [
        cities,
      ]);
      await database.query("DELETE FROM companies WHERE siren LIKE '99007300%'");
    }
  });

  it('sert des pages progressives, réutilise le cache et filtre l’ancienneté dans PostgreSQL', async () => {
    const { client } = await account('BUSINESS');
    const first = await launch(client, criteria);
    expect((await launch(client, { ...criteria, communes: ['84118', '84003', '84118'] })).id).toBe(
      first.id,
    );
    expect((await page(client, first)).total).toBe(0);
    expect(await worker.step()).toBe(true);
    expect((await page(client, first)).total).toBe(3);
    expect((await state(client, first)).pagesFetched).toBe(1);
    await worker.step();
    await worker.step();
    const completed = await state(client, first);
    expect(completed).toMatchObject({
      status: 'COMPLETED',
      establishments: 5,
      communesProcessed: 2,
      pagesFetched: 3,
      apiCalls: 3,
      ungeolocated: 1,
    });
    expect(completed.duplicates).toBeGreaterThan(0);
    const calls = fixture.calls.length;
    expect(
      (await page(client, first, '?page=2&pageSize=2&sort=siret')).rows.map(
        (row) => row.establishment.siret,
      ),
    ).toEqual(['99004000300001', '99004000400001']);
    expect((await page(client, first, '?recent=true')).total).toBe(3);
    expect(fixture.calls).toHaveLength(calls);
    const second = await launch(client, criteria);
    await worker.step();
    await worker.step();
    await worker.step();
    expect(await state(client, second)).toMatchObject({
      establishments: 5,
      cacheHits: 3,
      apiCalls: 0,
    });
  });

  it('parcourt les secteurs des deux communes dans une recherche et exporte les dirigeants', async () => {
    const { client } = await account('BUSINESS');
    const job = await launch(client, { ...criteria, workforce: '0-19' });
    const start = fixture.calls.length;
    for (let i = 0; i < 43; i++) await worker.step();
    const actual = await state(client, job);
    expect(actual).toMatchObject({ status: 'COMPLETED', communesProcessed: 2, pagesFetched: 43 });
    const calls = fixture.calls
      .slice(start)
      .map((entry) => new URL(entry, 'https://test.local').searchParams);
    expect(
      new Set(
        calls.map(
          (params) => `${params.get('code_commune')}:${params.get('section_activite_principale')}`,
        ),
      ).size,
    ).toBe(42);
    const rows = (await page(client, job)).rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.establishment.workforce !== null)).toBe(true);
    const file = await client.send('/search/jobs/' + job.id + '/exports/csv', 'POST', {
      scope: 'filtered',
      columns: [
        'officerFirstNames',
        'officerLastNames',
        'officerRoles',
        'workforceYear',
        'communeCode',
      ],
    });
    expect(file.status).toBe(201);
    expect(await file.text()).toContain('"Léa";"Démo";"Présidente"');
  });

  it('recherche par nom, SIREN, SIRET et sépare 0 à 19 salariés des effectifs inconnus', async () => {
    const { client } = await account('BUSINESS');
    for (const query of ['Atelier Démo Apt', '990040001', '99004000100001']) {
      const job = await launch(client, { mode: 'company', query, workforce: '0-19' });
      await worker.step();
      expect((await page(client, job)).rows.map((row) => row.establishment.siret)).toEqual([
        '99004000100001',
      ]);
    }
    const unknown = await launch(client, {
      mode: 'department',
      department: '84',
      workforce: 'unknown',
    });
    await worker.step();
    await worker.step();
    expect((await page(client, unknown)).rows.map((row) => row.establishment.siret)).toEqual([
      '99004000300001',
    ]);
  });

  it('applique un rayon exact et un polygone exact, rejette les formes invalides', async () => {
    const { client } = await account('BUSINESS');
    const radius = await launch(client, {
      mode: 'radius',
      center: { lat: 43.878, lon: 5.398 },
      radiusKm: 1,
    });
    await worker.step();
    await worker.step();
    const radiusResults = await page(client, radius);
    expect(radiusResults.rows.map((row) => row.establishment.siret).sort()).toEqual([
      '99004000100001',
      '99004000200001',
      '99004000800001',
    ]);
    expect(radiusResults.rows.every((row) => row.distanceKm !== null && row.distanceKm <= 1)).toBe(
      true,
    );
    expect(await state(client, radius)).toMatchObject({ status: 'PARTIAL', ungeolocated: 1 });
    const polygon = [
      { lat: 43.877, lon: 5.394 },
      { lat: 43.882, lon: 5.394 },
      { lat: 43.882, lon: 5.401 },
      { lat: 43.877, lon: 5.401 },
    ];
    const zone = await launch(client, { mode: 'polygon', polygon });
    await worker.step();
    await worker.step();
    expect((await page(client, zone)).rows.map((row) => row.establishment.siret)).toEqual([
      '99004000100001',
    ]);
    const invalid = await client.send('/search/jobs', 'POST', {
      mode: 'polygon',
      polygon: [polygon[0], polygon[2], polygon[1], polygon[3]],
    });
    expect(invalid.status).toBe(400);
  });

  it('isole historique, résultats, exports et changements d’état entre organisations', async () => {
    const first = await account('BUSINESS');
    const second = await account('BUSINESS');
    const job = await launch(first.client, criteria);
    const path = '/search/jobs/' + job.id;
    expect((await second.client.send(path)).status).toBe(404);
    expect((await second.client.send(path + '/results')).status).toBe(404);
    for (const act of ['pause', 'cancel', 'resume'])
      expect((await second.client.send(path + '/state/' + act, 'POST', {})).status).toBe(404);
    expect(
      (await second.client.send(path + '/exports/csv', 'POST', { scope: 'filtered' })).status,
    ).toBe(404);
    expect(await (await second.client.send('/search/jobs')).json()).toEqual([]);
    expect((await first.client.send(path + '/state/pause', 'POST', {}, 'missing')).status).toBe(
      403,
    );
    expect((await first.client.send(path + '/state/pause', 'POST', {})).status).toBe(201);
    expect(await worker.step()).toBe(false);
    expect((await first.client.send(path + '/state/resume', 'POST', {})).status).toBe(201);
    await worker.step();
    expect((await first.client.send(path + '/state/cancel', 'POST', {})).status).toBe(201);
    expect(await worker.step()).toBe(false);
    expect((await state(first.client, job)).status).toBe('CANCELLED');
    expect((await first.client.send(path + '/state/resume', 'POST', {})).status).toBe(201);
    await worker.step();
    await worker.step();
    expect(await state(first.client, job)).toMatchObject({ pagesFetched: 3, establishments: 5 });
  });

  it('reprend le curseur après expiration du bail et publie le plafond de couverture', async () => {
    const { client } = await account('BUSINESS');
    const job = await launch(client, { mode: 'communes', communes: ['84003'] });
    await worker.step();
    await database.query(
      "UPDATE search_jobs SET status='RUNNING',lease_token=gen_random_uuid(),lease_until=now()-interval '1 second' WHERE id=$1",
      [job.id],
    );
    const restarted = new SearchWorker(
      database,
      app.get(BusinessProvider),
      app.get(PublicDirectory),
      app.get(GeographyService),
      app.get(CommuneRefresh),
    );
    await restarted.step();
    expect(await state(client, job)).toMatchObject({
      status: 'COMPLETED',
      pagesFetched: 2,
      establishments: 4,
    });

    const normalized = normalizeCriteria({ mode: 'communes', communes: ['84003'] });
    const url = app.get(BusinessProvider).url(normalized, { commune: '84003' }, 2);
    await database.query('UPDATE provider_cache SET expires_at=now() WHERE cache_key=$1', [
      providerPageKey(url, normalized),
    ]);
    const previous = process.env.SEARCH_STEPS_PER_BATCH;
    process.env.SEARCH_STEPS_PER_BATCH = '1';
    try {
      const bounded = new SearchWorker(
        database,
        app.get(BusinessProvider),
        app.get(PublicDirectory),
        app.get(GeographyService),
        app.get(CommuneRefresh),
      );
      const partial = await launch(client, { mode: 'communes', communes: ['84003'] });
      await bounded.step();
      expect(await state(client, partial)).toMatchObject({
        status: 'PARTIAL',
        pagesFetched: 1,
        establishments: 3,
        resumable: true,
        pagesRemaining: 1,
        cacheHits: 1,
      });
      expect(
        (await client.send('/search/jobs/' + partial.id + '/state/resume', 'POST', {})).status,
      ).toBe(201);
      await bounded.step();
      expect(await state(client, partial)).toMatchObject({
        status: 'COMPLETED',
        pagesFetched: 2,
        establishments: 4,
        partialReasons: [],
        apiCalls: 1,
        diagnostics: { expiredCachePages: 1 },
      });
    } finally {
      if (previous === undefined) delete process.env.SEARCH_STEPS_PER_BATCH;
      else process.env.SEARCH_STEPS_PER_BATCH = previous;
    }
  });

  it('parcourt sept pages et une tranche associée en gardant les secondaires sans coordonnées', async () => {
    const { client } = await account('BUSINESS');
    const job = await launch(client, { mode: 'communes', communes: ['99991'] });
    for (let i = 0; i < 8; i++) await worker.step();
    expect(await state(client, job)).toMatchObject({
      status: 'COMPLETED',
      announcedCompanies: 152,
      pagesFetched: 8,
      pagesRemaining: 0,
      companies: 152,
      establishments: 252,
      ungeolocated: 101,
      diagnostics: { rawCompanies: 152, unknownWorkforce: 101 },
    });
    expect(
      fixture.calls.some(
        (call) => call.includes('page_etablissements=2') && call.includes('code_commune=99991'),
      ),
    ).toBe(true);
    const detail = await page(client, job, '?q=99004100000102');
    expect(detail.rows[0].establishment).toMatchObject({
      headquarters: false,
      point: null,
      communeCode: '99991',
    });
    expect((await page(client, job, '?q=99004100000001')).total).toBe(0);
  });

  it('distingue un total inconnu, une page en cache et une actualisation explicite', async () => {
    const { client } = await account('BUSINESS');
    const input: SearchCriteria = { mode: 'communes', communes: ['99992'] };
    const first = await launch(client, input);
    await worker.step();
    expect(await state(client, first)).toMatchObject({
      announcedCompanies: null,
      pagesRemaining: null,
      establishments: 25,
      pagesFetched: 1,
    });
    await worker.step();
    expect(await state(client, first)).toMatchObject({
      status: 'COMPLETED',
      pagesFetched: 2,
      announcedCompanies: null,
    });
    const warm = await launch(client, input);
    await worker.step();
    await worker.step();
    expect(await state(client, warm)).toMatchObject({ apiCalls: 0, cacheHits: 2 });
    const path = '/search/jobs/' + warm.id + '/refresh';
    const response = await client.send(path, 'POST', {});
    expect(response.status).toBe(201);
    const fresh = (await response.json()) as SearchJob;
    expect(fresh.id).not.toBe(warm.id);
    await worker.step();
    await worker.step();
    expect(await state(client, fresh)).toMatchObject({
      refreshRequested: true,
      apiCalls: 2,
      cacheHits: 0,
    });
  });

  it('applique la limite du compte quand son organisation active change', async () => {
    const first = await account('BUSINESS');
    const second = await account('BUSINESS');
    await database.manager.insert(OrganizationMember, {
      organizationId: second.org.id,
      userId: first.user.id,
      role: 'SALES',
      status: 'ACTIVE',
    });
    const one = await launch(first.client, { mode: 'company', query: '990040001' });
    const two = await launch(first.client, { mode: 'company', query: '990040002' });
    expect(
      (
        await first.client.send('/auth/active-organization', 'PATCH', {
          organizationId: second.org.id,
        })
      ).status,
    ).toBe(200);
    expect(
      (await first.client.send('/search/jobs', 'POST', { mode: 'company', query: '990040003' }))
        .status,
    ).toBe(429);
    await worker.step();
    const three = await launch(first.client, { mode: 'company', query: '990040003' });
    await worker.step();
    await worker.step();
    expect((await state(first.client, three)).status).toBe('COMPLETED');
    expect((await first.client.send('/search/jobs/' + one.id)).status).toBe(404);
    expect((await first.client.send('/search/jobs/' + two.id)).status).toBe(404);
  });

  it('exporte des valeurs texuelles, filtre la sélection et révoque une restriction déjà en cache', async () => {
    const { client } = await account('BUSINESS');
    const job = await launch(client, criteria);
    await worker.step();
    await worker.step();
    await worker.step();
    const path = '/search/jobs/' + job.id + '/exports/';
    const csv = await client.send(path + 'csv', 'POST', {
      scope: 'filtered',
      columns: ['siren', 'activity'],
    });
    expect(csv.status).toBe(201);
    const contents = await csv.text();
    expect(contents).toContain(
      `"Nom de l'entreprise";"Ville";"Nom du gérant ou dirigeant";"SIRET";"Adresse complète"`,
    );
    expect(contents).toContain(`"'=SUM(1+1)"`);
    expect(contents).not.toContain('99004000500001');
    const excel = await client.send(path + 'xlsx', 'POST', {
      scope: 'selected',
      sirets: ['99004000100001'],
      columns: ['siren'],
    });
    expect(excel.status).toBe(201);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await excel.arrayBuffer());
    const sheet = book.getWorksheet(1);
    expect(sheet?.rowCount).toBe(2);
    expect(sheet?.getCell('D2').value).toBe('99004000100001');
    expect(sheet?.getCell('F2').value).toBe('990040001');
    expect((await client.send('/search/establishments/99004000100001')).status).toBe(200);
    fixture.restrictApt();
    const refreshed = await launch(client, {
      mode: 'company',
      query: '990040001',
      legalForm: '5710',
    });
    await worker.step();
    expect((await page(client, refreshed)).total).toBe(0);
    expect((await client.send('/search/establishments/99004000100001')).status).toBe(404);
    expect((await page(client, job)).total).toBe(4);
    const invalidated = await database.query(
      "SELECT cache_key FROM provider_cache WHERE sirets @> ARRAY['99004000100001']::text[]",
    );
    expect(invalidated).toEqual([]);
    const after = await client.send(path + 'csv', 'POST', { scope: 'filtered' });
    expect(await after.text()).not.toContain('99004000100001');
    await database.query('UPDATE establishments SET valid_until=now() WHERE siret=$1', [
      '99004000200001',
    ]);
    expect((await client.send('/search/establishments/99004000200001')).status).toBe(404);
    expect((await page(client, job)).total).toBe(3);
    const expired = await client.send(path + 'csv', 'POST', { scope: 'filtered' });
    expect(await expired.text()).not.toContain('99004000200001');
  });
});

describe('Inscription et email transactionnel', () => {
  it('normalise et déduplique un email, crée l’organisation et attribue OWNER dans PostgreSQL', async () => {
    const client = new BrowserSession();
    const input = registration();
    const first = await client.send('/auth/register', 'POST', {
      ...input,
      email: ` ${input.email.toUpperCase()} `,
    });
    const duplicate = await client.send('/auth/register', 'POST', {
      ...input,
      organizationName: 'Organisation en doublon',
    });
    expect(first.status).toBe(202);
    expect(duplicate.status).toBe(first.status);
    expect(await duplicate.text()).toBe(await first.text());
    expect(await database.manager.countBy(User, { email: input.email })).toBe(1);
    const user = await database.manager.findOneByOrFail(User, { email: input.email });
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.globalRole).toBe('USER');
    const member = await database.manager.findOneByOrFail(OrganizationMember, { userId: user.id });
    expect(member).toMatchObject({ role: 'OWNER', status: 'ACTIVE' });
    expect((await client.login(input.email)).status).toBe(401);
    await verify(client, input.email);
    const login = await client.login(input.email);
    expect(login.status).toBe(200);
    expect(await login.json()).toMatchObject({
      user: { email: input.email },
      activeOrganization: {
        id: member.organizationId,
        name: input.organizationName,
        role: 'OWNER',
      },
    });
  });

  it('annule l’inscription lorsque PostgreSQL refuse la création de l’organisation', async () => {
    const input = registration();
    await expect(
      app.get(AuthService).register({ ...input, organizationName: 'x'.repeat(151) }),
    ).rejects.toThrow();
    expect(await database.manager.countBy(User, { email: input.email })).toBe(0);
    await register(new BrowserSession(), input);
  });

  it('rend le jeton expiré inutilisable et permet un renvoi sans révéler le compte', async () => {
    const client = new BrowserSession();
    const { email } = await register(client);
    const first = await captureLink(email, verificationSubject);
    const token = linkToken(first);
    await database.manager.update(
      AuthToken,
      { tokenHash: digest(token) },
      { expiresAt: new Date(0) },
    );
    expect((await client.send('/auth/verify-email', 'POST', { token })).status).toBe(400);
    const sent = await client.send('/auth/resend-verification', 'POST', { email });
    const unknown = await client.send('/auth/resend-verification', 'POST', {
      email: registration().email,
    });
    expect([sent.status, await sent.text()]).toEqual([unknown.status, await unknown.text()]);
    const next = linkToken(await captureLink(email, verificationSubject, first.href));
    expect((await client.send('/auth/verify-email', 'POST', { token: next })).status).toBe(204);
  });

  it('ne consomme qu’une seule fois un jeton soumis simultanément', async () => {
    const { email } = await register();
    const token = linkToken(await captureLink(email, verificationSubject));
    const results = await Promise.all([
      new BrowserSession().send('/auth/verify-email', 'POST', { token }),
      new BrowserSession().send('/auth/verify-email', 'POST', { token }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([204, 400]);
  });
});

describe('Sessions, profil et mots de passe', () => {
  it('renvoie le même refus pour un mauvais mot de passe et un email inconnu', async () => {
    const { client, input, user } = await account();
    const invalid = await client.login(input.email, 'mot de passe incorrect');
    const unknown = await client.login(registration().email);
    expect(invalid.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await invalid.json()).toEqual(await unknown.json());
    expect(
      await database.manager.existsBy(AuditLog, { action: 'LOGIN_FAILED', actorUserId: user.id }),
    ).toBe(true);
  });

  it('hachage, rotation à la connexion, contrôle HttpOnly et déconnexion effective', async () => {
    const { client, input, user } = await account();
    const initial = client.cookies.get('pz_session');
    if (!initial) throw new Error('Cookie de session absent.');
    const saved = await database.manager.findOneByOrFail(AuthSession, {
      tokenHash: digest(initial),
    });
    expect(saved).toMatchObject({ userId: user.id, tokenHash: digest(initial) });
    expect(saved.tokenHash).not.toBe(initial);
    const login = await client.login(input.email);
    const cookie = login.headers.getSetCookie().find((item) => item.startsWith('pz_session='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(client.cookies.get('pz_session')).not.toBe(initial);
    const revoked = new BrowserSession();
    revoked.cookies.set('pz_session', initial);
    expect((await revoked.send('/auth/me')).status).toBe(401);
    expect((await client.send('/auth/logout', 'POST', {})).status).toBe(204);
    expect(client.cookies.has('pz_session')).toBe(false);
    expect((await client.send('/auth/me')).status).toBe(401);
  });

  it('renvoie le profil public, permet sa modification et rejette une élévation de rôle', async () => {
    const { client } = await account();
    const read = await client.send('/users/me');
    expect(read.status).toBe(200);
    expect(await read.json()).not.toHaveProperty('passwordHash');
    const patched = await client.send('/users/me', 'PATCH', {
      firstName: 'Alex',
      phone: '+33123456789',
    });
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({
      firstName: 'Alex',
      phone: '+33123456789',
      globalRole: 'USER',
    });
    expect((await client.send('/users/me', 'PATCH', { globalRole: 'SUPER_ADMIN' })).status).toBe(
      400,
    );
    expect(
      (
        await new BrowserSession().send('/auth/register', 'POST', {
          ...registration(),
          globalRole: 'SUPER_ADMIN',
        })
      ).status,
    ).toBe(400);
    const state = (await (await client.send('/auth/me')).json()) as AuthState;
    expect(state.user.globalRole).toBe('USER');
    expect(state.user).not.toHaveProperty('passwordHash');
  });

  it('réinitialise par email, consomme le jeton et révoque toutes les anciennes sessions', async () => {
    const { client, input } = await account();
    const other = new BrowserSession();
    expect((await other.login(input.email)).status).toBe(200);
    const guest = new BrowserSession();
    const sent = await guest.send('/auth/forgot-password', 'POST', { email: input.email });
    const unknown = await guest.send('/auth/forgot-password', 'POST', {
      email: registration().email,
    });
    expect([sent.status, await sent.text()]).toEqual([unknown.status, await unknown.text()]);
    const token = linkToken(await captureLink(input.email, resetSubject));
    expect(
      (await guest.send('/auth/reset-password', 'POST', { token, password: nextPassword })).status,
    ).toBe(204);
    expect(
      (await guest.send('/auth/reset-password', 'POST', { token, password: nextPassword })).status,
    ).toBe(400);
    expect((await client.send('/auth/me')).status).toBe(401);
    expect((await other.send('/auth/me')).status).toBe(401);
    expect((await guest.login(input.email)).status).toBe(401);
    expect((await guest.login(input.email, nextPassword)).status).toBe(200);
  });

  it('modifie le mot de passe depuis une session, renouvelle le cookie et révoque les autres sessions', async () => {
    const { client, input } = await account();
    const other = new BrowserSession();
    expect((await other.login(input.email)).status).toBe(200);
    const initial = client.cookies.get('pz_session');
    expect(
      (
        await client.send('/auth/change-password', 'POST', {
          currentPassword: initialPassword,
          password: nextPassword,
        })
      ).status,
    ).toBe(204);
    expect(client.cookies.get('pz_session')).not.toBe(initial);
    const sessions = (await (await client.send('/auth/sessions')).json()) as ActiveSession[];
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ current: true });
    expect((await other.send('/auth/me')).status).toBe(401);
    expect((await other.login(input.email, nextPassword)).status).toBe(200);
  });

  it('empêche la révocation de la session d’un autre compte et révoque une session du propriétaire', async () => {
    const first = await account();
    const second = await account();
    const [target] = (await (await second.client.send('/auth/sessions')).json()) as ActiveSession[];
    expect((await first.client.send(`/auth/sessions/${target.id}`, 'DELETE')).status).toBe(404);
    expect((await second.client.send('/auth/me')).status).toBe(200);
    expect((await second.client.send(`/auth/sessions/${target.id}`, 'DELETE')).status).toBe(204);
    expect((await second.client.send('/auth/me')).status).toBe(401);
  });
});

describe('Autorisations et isolation', () => {
  beforeAll(async () => {
    await database.query(`UPDATE users SET global_role='USER'
      WHERE global_role='SUPER_ADMIN' AND (email LIKE '%@integration.example.test' OR email LIKE '%@design.example.test')`);
  });
  it('refuse les routes privées au visiteur et l’administration au compte standard', async () => {
    const guest = new BrowserSession();
    expect((await guest.send('/auth/me')).status).toBe(401);
    expect((await guest.send('/organizations')).status).toBe(401);
    expect((await guest.send('/admin/access')).status).toBe(401);
    const { client } = await account();
    expect((await client.send('/admin/access')).status).toBe(403);
  });

  it('sépare réellement deux organisations et refuse lecture, écriture et sélection étrangères', async () => {
    const first = await account();
    const second = await account();
    expect(first.org.id).not.toBe(second.org.id);
    const accessible = (await (
      await first.client.send('/organizations')
    ).json()) as OrganizationSummary[];
    expect(accessible.map((item) => item.id)).toEqual([first.org.id]);
    expect((await first.client.send(`/organizations/${second.org.id}`)).status).toBe(404);
    expect(
      (
        await first.client.send(`/organizations/${second.org.id}`, 'PATCH', {
          name: 'Modification étrangère',
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await first.client.send('/auth/active-organization', 'PATCH', {
          organizationId: second.org.id,
        })
      ).status,
    ).toBe(404);
    const unchanged = (await (
      await second.client.send(`/organizations/${second.org.id}`)
    ).json()) as OrganizationSummary;
    expect(unchanged.name).toBe(second.org.name);
    const allowed = await first.client.send(`/organizations/${first.org.id}`, 'PATCH', {
      name: 'Organisation renommée',
      siret: '12345678901234',
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({
      name: 'Organisation renommée',
      siret: '12345678901234',
    });
  });

  it('gère plusieurs appartenances, refuse l’écriture au rôle VIEWER et protège le dernier OWNER', async () => {
    const first = await account();
    const second = await account();
    await database.manager.insert(OrganizationMember, {
      organizationId: second.org.id,
      userId: first.user.id,
      role: 'VIEWER',
      status: 'ACTIVE',
    });
    const selected = await first.client.send('/auth/active-organization', 'PATCH', {
      organizationId: second.org.id,
    });
    expect(selected.status).toBe(200);
    expect(await selected.json()).toMatchObject({
      activeOrganization: { id: second.org.id, role: 'VIEWER' },
    });
    expect(await (await first.client.send('/auth/me')).json()).toMatchObject({
      activeOrganization: { id: second.org.id },
    });
    expect(
      (
        await first.client.send(`/organizations/${second.org.id}`, 'PATCH', {
          name: 'Modification refusée',
        })
      ).status,
    ).toBe(403);

    const organizations = app.get(OrganizationsService);
    await expect(
      organizations.setMemberAccess(second.user.id, second.org.id, second.user.id, {
        role: 'VIEWER',
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      organizations.setMemberAccess(second.user.id, second.org.id, second.user.id, {
        role: 'OWNER',
        status: 'INACTIVE',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('accorde l’accès au premier super administrateur par la commande locale uniquement', async () => {
    const first = await account();
    const second = await account();
    try {
      await bootstrapSuperAdmin(database, first.input.email.toUpperCase());
      expect((await first.client.send('/admin/access')).status).toBe(200);
      await expect(bootstrapSuperAdmin(database, second.input.email)).rejects.toThrow(
        'existe déjà',
      );
      expect((await second.client.send('/admin/access')).status).toBe(403);
      expect((await first.client.send(`/organizations/${second.org.id}`)).status).toBe(404);
    } finally {
      await database.manager.update(User, { id: first.user.id }, { globalRole: 'USER' });
    }
  });

  it('refuse les écritures sans CSRF, avec une origine étrangère ou un jeton incorrect', async () => {
    const input = registration();
    const guest = new BrowserSession();
    expect((await guest.send('/auth/register', 'POST', input, 'missing')).status).toBe(403);
    expect((await guest.send('/auth/register', 'POST', input, 'wrong-origin')).status).toBe(403);
    const { client, user } = await account();
    expect(
      (await client.send('/users/me', 'PATCH', { firstName: 'Refusé' }, 'wrong-token')).status,
    ).toBe(403);
    expect(((await (await client.send('/users/me')).json()) as UserProfile).firstName).toBe(
      user.firstName,
    );
  });

  it('limite les tentatives de connexion et les demandes de réinitialisation', async () => {
    const client = new BrowserSession();
    const { email } = registration();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await client.login(email, 'test incorrect')).status).toBe(401);
    }
    expect((await client.login(email, 'test incorrect')).status).toBe(429);
    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await client.send('/auth/forgot-password', 'POST', { email })).status).toBe(202);
    }
    expect((await client.send('/auth/forgot-password', 'POST', { email })).status).toBe(429);
  });
});

describe('Facturation locale, droits et Stripe simulé', () => {
  const fixtureAdmins: string[] = [];
  beforeEach(async () => {
    await database.query('DELETE FROM auth_rate_limits');
  });
  afterEach(async () => {
    await database.query("UPDATE users SET global_role='USER' WHERE id=ANY($1::uuid[])", [
      fixtureAdmins.splice(0),
    ]);
  });
  const getAccount = async (client: BrowserSession) => {
    const response = await client.send('/billing/account');
    expect(response.status).toBe(200);
    return (await response.json()) as BillingAccount;
  };
  const lastQuota = (account: BillingAccount, code: string) =>
    account.usage.find((row) => row.code === code);
  const adminAccount = async () => {
    const actor = await account();
    await database.query("UPDATE users SET global_role='SUPER_ADMIN' WHERE id=$1", [actor.user.id]);
    fixtureAdmins.push(actor.user.id);
    return actor;
  };

  it('isole les tickets du demandeur et réserve la boîte de réception aux super administrateurs', async () => {
    const owner = await account();
    const other = await account();
    const admin = await adminAccount();
    const endpoint = '/support/tickets';
    const inbox = '/admin/support/tickets';
    const input = { subject: 'Export CSV', body: 'La colonne SIRET est vide.' };
    expect((await new BrowserSession().send(endpoint)).status).toBe(401);
    expect((await owner.client.send(inbox)).status).toBe(403);
    expect((await owner.client.send(endpoint, 'POST', input, 'missing')).status).toBe(403);
    expect(
      (await owner.client.send(endpoint, 'POST', { ...input, organizationId: other.org.id }))
        .status,
    ).toBe(400);
    expect((await owner.client.send(endpoint, 'POST', { ...input, body: '   ' })).status).toBe(400);
    const created = await owner.client.send(endpoint, 'POST', input);
    expect(created.status).toBe(201);
    const ticket = (await created.json()) as { id: string; version: number };
    const path = endpoint + '/' + ticket.id;
    const adminPath = inbox + '/' + ticket.id;
    expect((await other.client.send(path)).status).toBe(404);
    expect(
      (await other.client.send(path + '/messages', 'POST', { version: 1, body: 'Test' })).status,
    ).toBe(404);
    expect((await other.client.send(path, 'PATCH', { version: 1, status: 'CLOSED' })).status).toBe(
      404,
    );
    expect((await owner.client.send(adminPath)).status).toBe(403);
    await database.manager.insert(OrganizationMember, {
      organizationId: owner.org.id,
      userId: other.user.id,
      role: 'MANAGER',
      status: 'ACTIVE',
    });
    await other.client.send('/auth/active-organization', 'PATCH', { organizationId: owner.org.id });
    expect((await other.client.send(path)).status).toBe(404);
    expect(await (await other.client.send(endpoint)).json()).toMatchObject({ items: [] });
    const reply = { body: 'Vérifiez le format de la colonne.', version: ticket.version };
    const results = await Promise.all([
      admin.client.send(adminPath + '/messages', 'POST', reply),
      admin.client.send(adminPath + '/messages', 'POST', reply),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await (await owner.client.send(path)).json()).toMatchObject({
      status: 'ANSWERED',
      version: 2,
      messages: [
        { body: input.body, fromSupport: false },
        { body: reply.body, fromSupport: true },
      ],
    });
    expect(
      (await admin.client.send(adminPath, 'PATCH', { status: 'CLOSED', version: 2 })).status,
    ).toBe(200);
    expect(
      (await owner.client.send(path + '/messages', 'POST', { version: 3, body: 'Merci' })).status,
    ).toBe(409);
    expect((await owner.client.send(path, 'PATCH', { status: 'OPEN', version: 3 })).status).toBe(
      200,
    );
    expect(await (await admin.client.send(inbox + '?status=OPEN')).json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ id: ticket.id, requester: owner.user.email }),
      ]),
    });
  });

  it('attribue Découverte, réserve les modules premium et limite à cinq recherches civiles', async () => {
    const { client } = await account();
    const publicResponse = await new BrowserSession().send('/billing/catalog');
    const catalog = (await publicResponse.json()) as BillingCatalog;
    expect(catalog.plans.map((item) => item.code)).toEqual([
      'DECOUVERTE',
      'STARTER',
      'PRO',
      'BUSINESS',
    ]);
    expect(JSON.stringify(catalog)).not.toMatch(/stripe_price|stripe_customer/i);
    const current = await getAccount(client);
    expect(current).toMatchObject({
      status: 'FREE',
      source: 'FREE',
      stripeConfigured: false,
      features: ['EXPORT', 'SEARCH'],
    });
    expect(lastQuota(current, 'PROSPECT_TOTAL')).toMatchObject({ limit: 50 });
    expect(lastQuota(current, 'EXPORT_MONTH')).toMatchObject({ limit: 10 });
    expect((await client.send('/crm/phoning')).status).toBe(403);
    expect((await client.send('/crm/import/jobs/latest')).status).toBe(403);
    expect((await client.send('/admin/billing/dashboard')).status).toBe(403);
    expect(
      (await client.send('/billing/checkout', 'POST', { code: 'PRO', interval: 'MONTH' })).status,
    ).toBe(503);
    expect(
      (
        await client.send('/search/jobs', 'POST', {
          mode: 'communes',
          communes: ['84003', '84118'],
        })
      ).status,
    ).toBe(403);
    for (let i = 0; i < 5; i++) {
      const criteria = { mode: 'communes', communes: ['84003'] };
      const response = await client.send('/search/jobs', 'POST', criteria);
      expect(response.status).toBe(201);
      const job = (await response.json()) as SearchJob;
      if (i === 0)
        expect(await (await client.send('/search/jobs', 'POST', criteria)).json()).toMatchObject({
          id: job.id,
        });
      expect((await client.send('/search/jobs/' + job.id + '/state/cancel', 'POST')).status).toBe(
        201,
      );
    }
    const limited = await client.send('/search/jobs', 'POST', {
      mode: 'communes',
      communes: ['84003'],
    });
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      quota: { used: 5, remaining: 0, renewsAt: expect.any(String) },
    });
  });

  it('applique Starter, Pro et Business et garde les modules futurs indisponibles', async () => {
    for (const [code, limit, users] of [
      ['STARTER', 1000, 1],
      ['PRO', 5000, 1],
      ['BUSINESS', 20000, 3],
    ] as const) {
      const { client } = await account(code);
      const info = await getAccount(client);
      expect(info).toMatchObject({ plan: { code }, status: 'GIFT', source: 'GIFT' });
      expect(info.features).toEqual(
        expect.arrayContaining(['CRM', 'IMPORT', 'PHONING', 'CALENDAR', 'ADVANCED_SEARCH']),
      );
      expect(info.features).not.toContain('AI');
      expect(info.features).not.toContain('TEAM');
      expect(info.features.includes('ASSIGNMENT')).toBe(code === 'BUSINESS');
      expect(info.modules.find((item) => item.code === 'AI')).toMatchObject({ state: 'FUTURE' });
      expect(lastQuota(info, 'PROSPECT_MONTH')).toMatchObject({ limit });
      expect(lastQuota(info, 'USERS')).toMatchObject({ limit: users });
    }
  });

  it('sérialise le dernier crédit et déduplique les canaux, y compris après un effacement CRM', async () => {
    const { client, user, org } = await account('STARTER');
    const usage = app.get(Usage);
    const a = '90111111100001',
      b = '90111111100002',
      c = '90111111100003';
    await database.transaction(async (tx) =>
      usage.acquire(tx, org.id, user.id, [a], 'EXPORT', randomUUID()),
    );
    await database.transaction(async (tx) => usage.acquire(tx, org.id, user.id, [a], 'IMPORT'));
    expect(lastQuota(await getAccount(client), 'PROSPECT_MONTH')).toMatchObject({ used: 1 });
    await database.query(
      "UPDATE usage_counters SET total=999 WHERE organization_id=$1 AND code='PROSPECT_MONTH'",
      [org.id],
    );
    const additions = await Promise.allSettled(
      [b, c].map((siret) =>
        database.transaction(async (tx) => {
          await tx.query(
            "INSERT INTO prospects(organization_id,siret,source) VALUES($1,$2,'IMPORT')",
            [org.id, siret],
          );
          await usage.acquire(tx, org.id, user.id, [siret], 'IMPORT');
          return siret;
        }),
      ),
    );
    const winner = additions.find((value) => value.status === 'fulfilled');
    const rejected = additions.find((value) => value.status === 'rejected');
    expect(rejected).toMatchObject({ status: 'rejected', reason: expect.any(QuotaExceeded) });
    expect(winner?.status).toBe('fulfilled');
    const won = winner?.status === 'fulfilled' ? winner.value : '';
    expect(
      await database.query('SELECT siret FROM prospects WHERE organization_id=$1', [org.id]),
    ).toEqual([{ siret: won }]);
    await database.transaction((tx) =>
      usage.acquire(tx, org.id, user.id, [won], 'EXPORT', randomUUID()),
    );
    await database.query('DELETE FROM prospects WHERE organization_id=$1 AND siret=$2', [
      org.id,
      won,
    ]);
    await database.transaction((tx) => usage.acquire(tx, org.id, user.id, [won], 'IMPORT'));
    expect(lastQuota(await getAccount(client), 'PROSPECT_MONTH')).toMatchObject({
      used: 1000,
      remaining: 0,
    });
    const rows = await database.query(
      'SELECT siret FROM prospect_credit_registry WHERE organization_id=$1 ORDER BY siret',
      [org.id],
    );
    expect(rows).toEqual([{ siret: a }, { siret: won }]);
  });

  it('applique les deux plafonds gratuits et compte les réexports en lignes exportées', async () => {
    const { client, org, user } = await account();
    const usage = app.get(Usage);
    const ids = Array.from({ length: 50 }, (_, i) => '902222222' + String(i).padStart(5, '0'));
    await database.query(
      'INSERT INTO prospect_credit_registry(organization_id,siret) SELECT $1,unnest($2::text[])',
      [org.id, ids],
    );
    await expect(
      database.transaction((tx) =>
        usage.acquire(tx, org.id, user.id, ['90222222200099'], 'EXPORT', randomUUID()),
      ),
    ).rejects.toMatchObject({ quota: { code: 'PROSPECT_TOTAL', used: 50 } });
    await database.transaction((tx) =>
      usage.acquire(tx, org.id, user.id, ids.slice(0, 8), 'EXPORT', randomUUID()),
    );
    await database.transaction((tx) =>
      usage.acquire(tx, org.id, user.id, ids.slice(0, 2), 'EXPORT', randomUUID()),
    );
    await expect(
      database.transaction((tx) =>
        usage.acquire(tx, org.id, user.id, [ids[0]], 'EXPORT', randomUUID()),
      ),
    ).rejects.toMatchObject({ quota: { code: 'EXPORT_MONTH', used: 10 } });
    expect(lastQuota(await getAccount(client), 'PROSPECT_TOTAL')).toMatchObject({
      used: 50,
      remaining: 0,
    });
  });

  it('conserve le premier lot importé et reprend les lignes restantes après attribution de crédits', async () => {
    const owner = await account('STARTER'),
      admin = await adminAccount();
    const siren = String(950000000 + Math.floor(Math.random() * 9_000_000));
    const ids = [1, 2, 3].map((n) => siren + String(n).padStart(5, '0'));
    await database.query(
      `INSERT INTO companies(siren,profile,source,updated_at,valid_until)
      VALUES($1::text,jsonb_build_object('siren',$1::text,'name','Lot reprise'),'Test',now(),now()+interval '1 hour')`,
      [siren],
    );
    await database.query(
      `INSERT INTO establishments(siret,siren,profile,updated_at,valid_until)
      SELECT siret,$1,jsonb_build_object('siret',siret),now(),now()+interval '1 hour'
      FROM unnest($2::text[]) AS siret`,
      [siren, ids],
    );
    const usage = app.get(Usage);
    await database.transaction((tx) =>
      usage.acquire(tx, owner.org.id, owner.user.id, ['90400000100001'], 'EXPORT', randomUUID()),
    );
    await database.query(
      "UPDATE usage_counters SET total=999 WHERE organization_id=$1 AND code='PROSPECT_MONTH'",
      [owner.org.id],
    );
    const requestId = randomUUID();
    const start = await owner.client.send('/crm/import/jobs', 'POST', {
      name: 'Reprise.csv',
      file: Buffer.from(['SIRET', ...ids].join('\n')).toString('base64'),
      destination: 'NEW',
      listName: 'Liste reprise',
      requestId,
    });
    expect(start.status).toBe(201);
    async function waitFor(status: CrmImportJob['status']) {
      for (let i = 0; i < 60; i++) {
        const job = (await (
          await owner.client.send('/crm/import/jobs/' + requestId)
        ).json()) as CrmImportJob;
        if (job.status === status) return job;
        if (job.status === 'FAILED') throw new Error(job.error ?? 'Import interrompu.');
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error('Délai de reprise dépassé.');
    }
    expect(await waitFor('PAUSED_QUOTA')).toMatchObject({ created: 1, processed: 1, total: 3 });
    expect(
      (await owner.client.send('/crm/import/jobs/' + requestId + '/resume', 'POST')).status,
    ).toBe(429);
    expect(
      (
        await admin.client.send('/admin/billing/grants/credits', 'POST', {
          organizationId: owner.org.id,
          code: 'PROSPECT_MONTH',
          amount: 2,
          endsAt: new Date(Date.now() + 3600_000).toISOString(),
          reason: 'Test reprise du fichier',
        })
      ).status,
    ).toBe(201);
    expect(
      (await owner.client.send('/crm/import/jobs/' + requestId + '/resume', 'POST')).status,
    ).toBe(201);
    expect(await waitFor('DONE')).toMatchObject({
      created: 3,
      processed: 3,
      linked: 3,
      issues: [],
    });
  });

  it('audite un accès offert, des crédits et leur révocation sans mouvement financier', async () => {
    const admin = await adminAccount();
    const customer = await account();
    const id = customer.org.id;
    const readStats = async () => {
      const response = await admin.client.send('/admin/billing/dashboard');
      expect(response.status).toBe(200);
      return (await response.json()) as {
        free: number;
        gifts: number;
        mrr: number;
        distribution: { code: string; total: number }[];
      };
    };
    const before = await readStats();
    const grant = await admin.client.send('/admin/billing/grants/offers', 'POST', {
      organizationId: id,
      code: 'PRO',
      endsAt: new Date(Date.now() + 3600_000).toISOString(),
      reason: 'Compte pilote de test',
    });
    expect(grant.status).toBe(201);
    const body = (await grant.json()) as { id: string };
    const credit = await admin.client.send('/admin/billing/grants/credits', 'POST', {
      organizationId: id,
      code: 'PROSPECT_MONTH',
      amount: 3,
      endsAt: new Date(Date.now() + 3600_000).toISOString(),
      reason: 'Extension test',
    });
    expect(credit.status).toBe(201);
    expect(lastQuota(await getAccount(customer.client), 'PROSPECT_MONTH')).toMatchObject({
      limit: 5003,
    });
    const after = await readStats();
    expect(after).toMatchObject({
      free: before.free - 1,
      gifts: before.gifts + 1,
      mrr: before.mrr,
    });
    expect(after.distribution.find((p) => p.code === 'PRO')?.total).toBe(
      (before.distribution.find((p) => p.code === 'PRO')?.total ?? 0) + 1,
    );
    expect(
      (
        await admin.client.send('/admin/billing/grants/' + body.id + '/revoke', 'POST', {
          reason: 'Fin du pilote',
        })
      ).status,
    ).toBe(201);
    expect(await getAccount(customer.client)).toMatchObject({
      status: 'FREE',
      plan: { code: 'DECOUVERTE' },
    });
    const actions = await database.query(
      'SELECT action FROM billing_audit_logs WHERE organization_id=$1 ORDER BY created_at',
      [id],
    );
    expect(actions).toEqual([
      { action: 'OFFER_GRANTED' },
      { action: 'CREDIT_GRANTED' },
      { action: 'GRANT_REVOKED' },
    ]);
    expect(await (await customer.client.send('/billing/invoices')).json()).toEqual([]);
    expect((await admin.client.send('/admin/billing/dashboard')).status).toBe(200);
  });

  it('simule une activation Stripe, un impayé, une régularisation puis une résiliation', async () => {
    const { client, org, user } = await account();
    const foreign = await account();
    const [existing] = await database.query<{ id: string }[]>(
      "INSERT INTO prospects(organization_id,siret,source) VALUES($1,'90411223300017','IMPORT') RETURNING id",
      [org.id],
    );
    await database.query(
      'INSERT INTO prospect_notes(organization_id,prospect_id,author_id,content) VALUES($1,$2,$3,$4)',
      [org.id, existing.id, user.id, 'Note conservée après résiliation'],
    );
    const suffix = randomUUID().replaceAll('-', '');
    const customer = 'cus_' + suffix,
      subscription = 'sub_' + suffix,
      invoiceId = 'in_' + suffix;
    const [plan] = await database.query<
      { id: string; price: string | null }[]
    >(`SELECT x.id,x.stripe_price AS price FROM plan_prices x
     JOIN plans p ON p.id=x.plan_id WHERE p.code='STARTER' AND x.interval='MONTH' AND x.active ORDER BY x.starts_at DESC LIMIT 1`);
    const price = plan.price ?? 'price_' + suffix;
    if (!plan.price)
      await database.query('UPDATE plan_prices SET stripe_price=$2 WHERE id=$1', [plan.id, price]);
    await database.query('UPDATE subscriptions SET stripe_customer=$2 WHERE organization_id=$1', [
      org.id,
      customer,
    ]);
    const now = Math.floor(Date.now() / 1000);
    const invoice = {
      id: invoiceId,
      customer,
      livemode: false,
      status: 'open',
      number: 'FACTURE DE SIMULATION',
      amount_due: 1900,
      total: 1900,
      amount_paid: 0,
      amount_paid_off_stripe: 0,
      currency: 'eur',
      created: now,
      attempted: false,
      hosted_invoice_url: 'https://invoice.stripe.com/i/test',
    };
    const remote = {
      id: subscription,
      customer,
      livemode: false,
      status: 'incomplete',
      metadata: { pz_organization: org.id },
      items: {
        data: [
          {
            id: 'si_' + suffix,
            price: { id: price, product: 'prod_test' },
            quantity: 1,
            discounts: [],
            current_period_start: now,
            current_period_end: now + 30 * 86400,
          },
        ],
      },
      discounts: [],
      start_date: now,
      billing_cycle_anchor: now,
      cancel_at_period_end: false,
      latest_invoice: invoice,
      created: now,
      ended_at: null,
      trial_end: null,
    };
    const stub = {
      subscriptions: {
        list: jest
          .fn()
          .mockImplementation(() => Promise.resolve({ data: [remote], has_more: false })),
        retrieve: jest.fn().mockImplementation(() => Promise.resolve(remote)),
      },
      invoices: {
        list: jest.fn().mockImplementation(() => Promise.resolve({ data: [invoice] })),
        retrieve: jest.fn().mockImplementation(() => Promise.resolve(invoice)),
      },
    };
    const stripe = jest
      .spyOn(app.get(StripeGateway), 'client')
      .mockReturnValue(stub as unknown as Stripe);
    const sync = app.get(StripeReconciliation);
    try {
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({ status: 'PENDING', source: 'FREE' });
      remote.status = 'active';
      invoice.status = 'paid';
      invoice.amount_paid = 1900;
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({
        status: 'ACTIVE',
        source: 'STRIPE',
        plan: { code: 'STARTER' },
      });
      await sync.sync(org.id, null, {
        id: 'evt_delayed',
        type: 'invoice.payment_failed',
        customer,
        resource: invoiceId,
        token: randomUUID(),
        attempts: 1,
      });
      expect(await getAccount(client)).toMatchObject({ status: 'ACTIVE', source: 'STRIPE' });
      expect((await foreign.client.send('/billing/invoices/' + invoiceId)).status).toBe(404);
      expect((await client.send('/billing/invoices/' + invoiceId)).status).toBe(200);
      await database.transaction((tx) =>
        app.get(Usage).acquire(tx, org.id, user.id, ['90111111100001'], 'EXPORT', randomUUID()),
      );
      const beforeRenewal = lastQuota(await getAccount(client), 'PROSPECT_MONTH');
      expect(beforeRenewal).toMatchObject({
        used: 1,
        remaining: 999,
        renewsAt: expect.any(String),
      });
      const current = remote.items.data[0]!;
      const paidUntil = Date.parse(beforeRenewal?.renewsAt ?? '') / 1000;
      current.current_period_end = paidUntil;
      await sync.sync(org.id, user.id);
      current.current_period_start = paidUntil;
      current.current_period_end += 30 * 86400;
      const renewal = {
        ...invoice,
        id: 'in_renewal_' + suffix,
        status: 'draft',
        amount_paid: 0,
        billing_reason: 'subscription_cycle',
      };
      remote.latest_invoice = renewal;
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({
        status: 'ACTIVE',
        source: 'STRIPE',
        plan: { code: 'STARTER' },
        nextBillingAt: new Date(paidUntil * 1000).toISOString(),
      });
      remote.status = 'past_due';
      renewal.status = 'open';
      renewal.attempted = true;
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({ status: 'PAST_DUE', source: 'STRIPE' });
      await database.query(
        "UPDATE subscriptions SET grace_until=now()-interval '1 second' WHERE organization_id=$1",
        [org.id],
      );
      expect(await getAccount(client)).toMatchObject({ status: 'PAST_DUE', source: 'FREE' });
      remote.status = 'active';
      renewal.status = 'paid';
      renewal.amount_paid = 1900;
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({ status: 'ACTIVE' });
      const rights = app.get(Entitlements);
      const subscription = rights.subscription.bind(rights);
      const simulatedTime = jest
        .spyOn(rights, 'subscription')
        .mockImplementation(async (tx, id) => {
          const row = await subscription(tx, id);
          return id === org.id ? { ...row, now: new Date(paidUntil * 1000) } : row;
        });
      try {
        expect(lastQuota(await getAccount(client), 'PROSPECT_MONTH')).toMatchObject({
          used: 0,
          remaining: 1000,
        });
      } finally {
        simulatedTime.mockRestore();
      }
      remote.cancel_at_period_end = true;
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({
        status: 'CANCEL_SCHEDULED',
        source: 'STRIPE',
      });
      remote.status = 'canceled';
      await sync.sync(org.id, user.id);
      expect(await getAccount(client)).toMatchObject({
        status: 'EXPIRED',
        source: 'FREE',
        recovery: true,
      });
      const recovered = await client.send('/billing/recovery', 'POST');
      expect(recovered.status).toBe(201);
      expect(recovered.headers.get('content-disposition')).toContain('donnees-commerciales');
      expect(await recovered.text()).toContain('Note conservée après résiliation');
      expect((await client.send('/crm/prospects/' + existing.id)).status).toBe(403);
    } finally {
      stripe.mockRestore();
      await database.query('DELETE FROM billing_invoices WHERE organization_id=$1', [org.id]);
      await database.query('UPDATE plan_prices SET stripe_price=$2 WHERE id=$1', [
        plan.id,
        plan.price,
      ]);
    }
  });

  it('limite le Checkout au propriétaire, utilise le tarif du serveur et réutilise la même session', async () => {
    const owner = await account(),
      viewer = await account();
    const suffix = randomUUID().replaceAll('-', ''),
      customer = 'cus_' + suffix;
    const [plan] = await database.query<
      { id: string; price: string | null }[]
    >(`SELECT x.id,x.stripe_price AS price FROM plan_prices x
      JOIN plans p ON p.id=x.plan_id WHERE p.code='STARTER' AND x.interval='MONTH' AND x.active ORDER BY x.starts_at DESC LIMIT 1`);
    const price = plan.price ?? 'price_' + suffix;
    if (!plan.price)
      await database.query('UPDATE plan_prices SET stripe_price=$2 WHERE id=$1', [plan.id, price]);
    await database.manager.insert(OrganizationMember, {
      organizationId: owner.org.id,
      userId: viewer.user.id,
      role: 'VIEWER',
      status: 'ACTIVE',
    });
    await viewer.client.send('/auth/active-organization', 'PATCH', {
      organizationId: owner.org.id,
    });
    const checkout = {
      id: 'cs_test_' + suffix,
      url: 'https://checkout.stripe.com/c/pay/cs_test_' + suffix,
      customer,
      status: 'open',
      livemode: false,
    };
    const create = jest.fn().mockImplementation(() => Promise.resolve(checkout));
    const stripe = jest.spyOn(app.get(StripeGateway), 'client').mockReturnValue({
      customers: {
        create: jest
          .fn()
          .mockImplementation(() => Promise.resolve({ id: customer, livemode: false })),
      },
      subscriptions: {
        list: jest.fn().mockImplementation(() => Promise.resolve({ data: [], has_more: false })),
      },
      checkout: {
        sessions: {
          create,
          retrieve: jest.fn().mockImplementation(() => Promise.resolve(checkout)),
        },
      },
    } as unknown as Stripe);
    try {
      const request = { code: 'STARTER', interval: 'MONTH' };
      expect((await viewer.client.send('/billing/checkout', 'POST', request)).status).toBe(403);
      expect(
        (await owner.client.send('/billing/checkout', 'POST', { ...request, amount: 1 })).status,
      ).toBe(400);
      const first = await owner.client.send('/billing/checkout', 'POST', request);
      expect(first.status).toBe(201);
      expect(await first.json()).toEqual({ url: checkout.url });
      expect(await (await owner.client.send('/billing/checkout', 'POST', request)).json()).toEqual({
        url: checkout.url,
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ line_items: [{ price, quantity: 1 }], mode: 'subscription' }),
        expect.any(Object),
      );
      expect(await getAccount(owner.client)).toMatchObject({ status: 'FREE', source: 'FREE' });
    } finally {
      stripe.mockRestore();
      await database.query('DELETE FROM billing_checkout_requests WHERE organization_id=$1', [
        owner.org.id,
      ]);
      await database.query(
        'UPDATE subscriptions SET stripe_customer=NULL WHERE organization_id=$1',
        [owner.org.id],
      );
      await database.query('UPDATE plan_prices SET stripe_price=$2 WHERE id=$1', [
        plan.id,
        plan.price,
      ]);
    }
  });

  it('vérifie la signature HTTP sur le corps brut et enregistre chaque événement une seule fois', async () => {
    const id = 'evt_' + randomUUID().replaceAll('-', '');
    const secret = ['whsec', 'FixtureIntegrationOnly'].join('_');
    const sdk = new Stripe(['sk', 'test', 'FixtureOnly'].join('_'));
    const verifier = jest
      .spyOn(app.get(StripeGateway), 'verify')
      .mockImplementation((body, signature) => {
        try {
          return sdk.webhooks.constructEvent(body, signature ?? '', secret);
        } catch {
          throw new BadRequestException('Signature Stripe invalide.');
        }
      });
    const payload = JSON.stringify({
      id,
      type: 'customer.created',
      livemode: false,
      data: { object: { id: 'cus_fixture' } },
    });
    const send = (signature: string, body = payload) =>
      fetch(base + '/api/billing/stripe/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature },
        body,
      });
    try {
      const header = sdk.webhooks.generateTestHeaderString({ payload, secret });
      expect((await send('invalide')).status).toBe(400);
      expect((await send(header, payload + ' ')).status).toBe(400);
      expect((await send(header)).status).toBe(200);
      expect((await send(header)).status).toBe(200);
      expect(
        await database.query('SELECT id,status FROM stripe_webhook_events WHERE id=$1', [id]),
      ).toEqual([{ id, status: 'IGNORED' }]);
    } finally {
      verifier.mockRestore();
    }
  });

  it('conserve le prix et la version des accès antérieurs à une publication', async () => {
    const admin = await adminAccount(),
      customer = await account('STARTER');
    const active = (await getAccount(customer.client)).plan;
    const original = active.prices.find((row) => row.interval === 'MONTH')!.amount;
    const originalYear = active.prices.find((row) => row.interval === 'YEAR')!.amount;
    const baseVersion = {
      name: active.name,
      description: active.description,
      active: true,
      public: true,
      order: 1,
      monthly: original,
      yearly: originalYear,
      features: active.features,
      limits: Object.entries(active.limits).map(([code, amount]) => ({ code, amount })),
      reason: 'Publication isolée de test',
    };
    try {
      const response = await admin.client.send('/admin/billing/plans/STARTER/versions', 'POST', {
        ...baseVersion,
        monthly: original + 100,
      });
      expect(response.status).toBe(201);
      const next = (
        (await (await admin.client.send('/billing/catalog')).json()) as BillingCatalog
      ).plans.find((p) => p.code === 'STARTER');
      expect(next?.prices.find((row) => row.interval === 'MONTH')?.amount).toBe(original + 100);
      expect((await getAccount(customer.client)).plan).toMatchObject({
        version: active.version,
        prices: active.prices,
      });
    } finally {
      expect(
        (await admin.client.send('/admin/billing/plans/STARTER/versions', 'POST', baseVersion))
          .status,
      ).toBe(201);
    }
  });
});
describe('Tournées · droits, planification et CRM', () => {
  it('planifie une liste, préserve le quota sur échec, et journalise une visite une seule fois', async () => {
    const { client, user, org } = await account('PRO');
    const outsider = await account('BUSINESS');
    const starter = await account('STARTER');
    expect((await starter.client.send('/routes')).status).toBe(403);
    const point = { label: '788 avenue Victor Hugo Apt', lat: 43.878, lon: 5.385 };
    const [list] = await database.query<{ id: string }[]>(
      `INSERT INTO prospect_lists(organization_id,name,creator_id) VALUES($1,'Terrain',$2) RETURNING id`,
      [org.id, user.id],
    );
    const [prospect] = await database.query<{ id: string }[]>(
      `INSERT INTO prospects(organization_id,siret,source)
        VALUES($1,'99004000100001','SEARCH') RETURNING id`,
      [org.id],
    );
    await database.query(
      'INSERT INTO prospect_list_members(organization_id,list_id,prospect_id) VALUES($1,$2,$3)',
      [org.id, list.id, prospect.id],
    );
    await database.query(`INSERT INTO companies(siren,profile,source,updated_at,valid_until)
       VALUES('990040001','{"name":"Atelier test"}','FIXTURE',now(),now()+interval '1 day') ON CONFLICT(siren)
       DO UPDATE SET valid_until=excluded.valid_until`);
    await database.query(`INSERT INTO establishments(siret,siren,profile,commune_code,location,updated_at,valid_until)
       VALUES('99004000100001','990040001','{"address":"10 Rue des Ateliers 84400 Apt","status":"A"}','84003',ST_SetSRID(ST_MakePoint(5.398,43.879),4326),now(),now()+interval '1 day')
       ON CONFLICT(siret) DO UPDATE SET valid_until=excluded.valid_until`);
    const input: RouteInput = {
      name: 'Tournée de recette',
      date: '2027-01-18',
      start: point,
      returns: true,
      startTime: '08:30',
      endTime: '17:30',
      visitMinutes: 20,
      breakStart: '12:00',
      breakLatest: '12:00',
      breakMinutes: 60,
      marginMinutes: 3,
      timezone: 'Europe/Paris',
      listIds: [list.id],
      prospectIds: [],
      appointmentIds: [],
      exclusions: [],
      overrides: [],
      maxVisits: 8,
      avoidTolls: false,
    };
    const {
      start,
      returns,
      startTime,
      endTime,
      visitMinutes,
      breakStart,
      breakLatest,
      breakMinutes,
      marginMinutes,
      timezone,
    } = input;
    const prefs = {
      start,
      returns,
      startTime,
      endTime,
      visitMinutes,
      breakStart,
      breakLatest,
      breakMinutes,
      marginMinutes,
      timezone,
    };
    expect((await client.send('/routes/preferences', 'PUT', prefs)).status).toBe(200);
    expect(await (await client.send('/routes/preferences')).json()).toEqual(prefs);
    expect(await (await outsider.client.send('/routes/preferences')).text()).toBe('');
    const made = await client.send('/routes', 'POST', input);
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: string };
    expect((await outsider.client.send('/routes/' + id)).status).toBe(404);
    const checkBilling = async () =>
      ((await (await client.send('/billing/account')).json()) as BillingAccount).usage.find(
        (row) => row.code === 'ROUTES_MONTH',
      );
    expect(await checkBilling()).toMatchObject({ limit: 50, used: 0 });
    const business = (await (
      await outsider.client.send('/billing/account')
    ).json()) as BillingAccount;
    expect(business.usage.find((row) => row.code === 'ROUTES_MONTH')).toMatchObject({
      limit: 200,
      used: 0,
    });
    const waitFor = async (status: RouteJob['status']) => {
      for (let i = 0; i < 50; i++) {
        const row = (await (await client.send('/routes/' + id)).json()) as RouteDetail;
        if (row.job?.status === status) return row;
        if (row.job?.status === 'FAILED') throw new Error(row.job.message ?? 'Calcul échoué');
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      throw new Error('Délai de calcul dépassé');
    };
    const plan = async (key: string, order?: string[]) =>
      client.send('/routes/' + id + '/calculate', 'POST', {
        requestId: key,
        allowCredit: false,
        order,
      });
    const provider = app.get(OsrmProvider);
    const failed = jest
      .spyOn(provider, 'matrix')
      .mockRejectedValueOnce(new BadRequestException('Erreur fournisseur de test.'));
    expect((await plan(randomUUID())).status).toBe(201);
    await waitFor('FAILED');
    failed.mockRestore();
    expect(await checkBilling()).toMatchObject({ used: 0 });
    const key = randomUUID();
    const [first, repeat] = await Promise.all([plan(key), plan(key)]);
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ id: ((await repeat.json()) as RouteJob).id });
    const route = await waitFor('DONE');
    expect(route.plan?.stops.map((s) => s.type)).toEqual(['START', 'VISIT', 'BREAK', 'END']);
    expect(await checkBilling()).toMatchObject({ used: 1 });
    expect((await plan(randomUUID(), [prospect.id])).status).toBe(201);
    for (let i = 0; i < 50; i++) {
      const row = (await (await client.send('/routes/' + id)).json()) as RouteDetail;
      if (row.version === 2) {
        expect(row.recalculations).toBe(1);
        break;
      }
      if (i === 49) throw new Error(row.job?.message ?? 'Le recalcul n’a pas abouti');
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    expect(await checkBilling()).toMatchObject({ used: 1 });
    expect(
      (await client.send('/routes/' + id + '/state', 'POST', { action: 'start' })).status,
    ).toBe(201);
    const result = '/routes/' + id + '/visits/' + prospect.id;
    const visit = {
      outcome: 'FOLLOW_UP',
      note: 'Note privée issue du terrain',
      reminderAt: '2027-01-20T09:00',
    };
    const dupe = await Promise.all([
      client.send(result, 'POST', visit),
      client.send(result, 'POST', visit),
    ]);
    expect(dupe.map((r) => r.status)).toEqual([201, 201]);
    const [{ total }] = await database.query<{ total: number }[]>(
      `SELECT count(*)::int AS total FROM activities WHERE organization_id=$1 AND kind='FIELD_VISIT'`,
      [org.id],
    );
    const [{ reminders }] = await database.query<{ reminders: number }[]>(
      'SELECT count(*)::int AS reminders FROM reminders WHERE organization_id=$1',
      [org.id],
    );
    expect(total).toBe(1);
    expect(reminders).toBe(1);
    expect(
      (await client.send('/routes/' + id + '/state', 'POST', { action: 'finish' })).status,
    ).toBe(201);
    expect((await (await client.send('/routes/' + id)).json()) as RouteDetail).toMatchObject({
      status: 'FINISHED',
      done: 1,
      version: 2,
    });
    await database.query(
      "UPDATE usage_counters SET total=49 WHERE organization_id=$1 AND code='ROUTES_MONTH'",
      [org.id],
    );
    const make = async (name: string) =>
      ((await (await client.send('/routes', 'POST', { ...input, name })).json()) as { id: string })
        .id;
    const competitors = await Promise.all([make('Dernier crédit A'), make('Dernier crédit B')]);
    const submissions = await Promise.all(
      competitors.map((routeId) =>
        client.send('/routes/' + routeId + '/calculate', 'POST', {
          requestId: randomUUID(),
          allowCredit: false,
        }),
      ),
    );
    expect(submissions.every((r) => [201, 429].includes(r.status))).toBe(true);
    for (let i = 0; i < 50; i++) {
      const outcomes = await Promise.all(
        competitors.map(
          async (routeId) =>
            (await (await client.send('/routes/' + routeId)).json()) as RouteDetail,
        ),
      );
      if (outcomes.every((row) => !row.job || ['DONE', 'FAILED'].includes(row.job.status))) {
        expect(outcomes.filter((row) => row.version === 1)).toHaveLength(1);
        break;
      }
      if (i === 49) throw new Error('Résultats concurrents non finalisés');
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    expect(await checkBilling()).toMatchObject({ used: 50, remaining: 0 });
    const dates = app.get(RouteCandidates);
    await expect(dates.local('2027-03-28T02:30', 'Europe/Paris')).rejects.toThrow('inexistant');
    await expect(dates.local('2027-10-31T02:30', 'Europe/Paris')).rejects.toThrow('ambigu');
  });
});
describe('Recette du MVP commercial', () => {
  it('publie trois offres, estime les crédits, limite Découverte et isole les modules pilotes', async () => {
    const legacy = process.env.BILLING_TEST_LEGACY;
    process.env.BILLING_TEST_LEGACY = 'false';
    try {
      const guest = await account();
      const starter = await account('STARTER');
      const pilot = await account('BUSINESS');
      const anonymous = await new BrowserSession().send('/billing/catalog');
      const catalog = (await anonymous.json()) as BillingCatalog;
      expect(catalog.plans.map((plan) => plan.code)).toEqual(['DECOUVERTE', 'STARTER', 'PRO']);
      expect(catalog.plans.map((plan) => plan.prices.map((price) => price.amount))).toEqual([
        [0],
        [1900, 19000],
        [3900, 39000],
      ]);
      expect((await starter.client.send('/crm/lists')).status).toBe(403);
      expect(
        (
          await pilot.client.send('/admin/billing/launch-modules/' + pilot.org.id, 'PATCH', {
            features: ['CRM'],
          })
        ).status,
      ).toBe(403);
      await database.query("UPDATE users SET global_role='SUPER_ADMIN' WHERE id=$1", [
        pilot.user.id,
      ]);
      try {
        expect(
          (
            await pilot.client.send('/admin/billing/launch-modules/' + pilot.org.id, 'PATCH', {
              features: ['CRM'],
            })
          ).status,
        ).toBe(200);
        expect((await pilot.client.send('/crm/lists')).status).toBe(200);
        expect((await starter.client.send('/crm/lists')).status).toBe(403);
      } finally {
        await database.query("UPDATE users SET global_role='USER' WHERE id=$1", [pilot.user.id]);
      }

      await database.query(`INSERT INTO companies(siren,profile,source,updated_at,valid_until)
      SELECT '991'||lpad(n::text,6,'0'),jsonb_build_object('name','Établissement MVP '||n),'FIXTURE',now(),now()+interval '1 day'
      FROM generate_series(1,320) n ON CONFLICT(siren) DO UPDATE SET valid_until=excluded.valid_until`);
      await database.query(`INSERT INTO establishments(siret,siren,profile,commune_code,updated_at,valid_until)
      SELECT siren||'00001',siren,jsonb_build_object('siret',siren||'00001','address','1 rue de test','communeName','Apt','status','A'),
      '84003',now(),now()+interval '1 day' FROM companies WHERE siren BETWEEN '991000001' AND '991000320'
      ON CONFLICT(siret) DO UPDATE SET valid_until=excluded.valid_until`);
      const fill = async (actor: typeof guest, count: number) => {
        const search = await actor.client.send('/search/jobs', 'POST', {
          mode: 'communes',
          communes: ['84003'],
        });
        expect(search.status).toBe(201);
        const { id } = (await search.json()) as SearchJob;
        await database.query(
          "UPDATE search_jobs SET status='COMPLETED',finished_at=now() WHERE id=$1",
          [id],
        );
        await database.query(
          `INSERT INTO search_results(job_id,siret) SELECT $1,siret FROM establishments WHERE siren BETWEEN '991000001' AND '991000320' ORDER BY siret LIMIT $2`,
          [id, count],
        );
        return '/search/jobs/' + id;
      };
      const freePath = await fill(guest, 10);
      const paidPath = await fill(starter, 320);
      expect((await guest.client.send(paidPath + '/results')).status).toBe(404);
      const quote = await guest.client.send(freePath + '/export-quote', 'POST', {
        scope: 'filtered',
      });
      expect(await quote.json()).toMatchObject({
        rows: 10,
        quotas: expect.arrayContaining([
          expect.objectContaining({ code: 'EXPORT_MONTH', remaining: 10 }),
        ]),
      });
      const free = await guest.client.send(freePath + '/exports/csv', 'POST', {
        scope: 'filtered',
      });
      expect(free.status).toBe(201);
      expect((await free.text()).trim().split('\r\n')).toHaveLength(11);
      expect(
        (await guest.client.send(freePath + '/exports/csv', 'POST', { scope: 'filtered' })).status,
      ).toBe(429);
      const estimated = await starter.client.send(paidPath + '/export-quote', 'POST', {
        scope: 'filtered',
      });
      expect(await estimated.json()).toMatchObject({ rows: 320, newCredits: 320 });
      const excel = await starter.client.send(paidPath + '/exports/xlsx', 'POST', {
        scope: 'filtered',
      });
      expect(excel.status).toBe(201);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await excel.arrayBuffer());
      expect(workbook.worksheets[0].rowCount).toBe(321);
      expect(typeof workbook.worksheets[0].getCell('D2').value).toBe('string');
      const repeated = await starter.client.send(paidPath + '/export-quote', 'POST', {
        scope: 'filtered',
      });
      expect(await repeated.json()).toMatchObject({ rows: 320, newCredits: 0 });
      expect(
        (await starter.client.send(paidPath + '/exports/csv', 'POST', { scope: 'filtered' }))
          .status,
      ).toBe(201);
      const billing = (await (
        await starter.client.send('/billing/account')
      ).json()) as BillingAccount;
      expect(billing.usage.find((q) => q.code === 'PROSPECT_MONTH')).toMatchObject({
        used: 320,
        remaining: 680,
      });
      await database.query(
        "INSERT INTO suppression_lists(organization_id,siret,channel,reason) VALUES($1,'99100000100001','ALL','Opposition de recette')",
        [starter.org.id],
      );
      expect((await starter.client.send('/search/establishments/99100000100001')).status).toBe(404);
      expect(
        await (
          await starter.client.send(paidPath + '/export-quote', 'POST', { scope: 'filtered' })
        ).json(),
      ).toMatchObject({ rows: 319, newCredits: 0 });
      expect((await guest.client.send('/search/establishments/99100000100001')).status).toBe(200);
      await database.query(
        `INSERT INTO auth_rate_limits(bucket,hits,expires_at) VALUES($1,60,now()+interval '15 minutes')
        ON CONFLICT(bucket) DO UPDATE SET hits=60,expires_at=excluded.expires_at`,
        [digest(JSON.stringify(['search-browse', guest.org.id]))],
      );
      expect((await guest.client.send(freePath + '/results')).status).toBe(429);
    } finally {
      process.env.BILLING_TEST_LEGACY = legacy;
    }
  }, 30000);
});
