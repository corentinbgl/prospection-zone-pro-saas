import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { normalizeBusinessPage } from './data-providers/normalize-business.js';
import { ProviderHttp, retryAfter } from './data-providers/provider-http.js';
import { matchesWorkforce, normalizeCriteria, twoYearsBefore } from './search-criteria.js';
import { csvCell } from './search-export.service.js';
import { nextCursor, providerWindowReason, unavailableBranches } from './search-pagination.js';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Contrats de recherche', () => {
  it('continue après une page pleine et détecte la borne officielle', () => {
    const info = normalizeBusinessPage(
      { results: [], total_pages: 153, total_results: 3823 },
      1,
    ).info;
    const cursor = { scope: 0, page: 153, branch: 1, signatures: [] };
    expect(nextCursor(cursor, { ...info, rawCompanies: 25 }, 'ignored')).toMatchObject({
      cursor: { page: 154 },
      doneScope: false,
    });
    expect(
      nextCursor(
        { ...cursor, page: 400 },
        { ...info, rawCompanies: 25, totalResults: 10000, totalPages: 400 },
        'ignored',
      ),
    ).toMatchObject({
      doneScope: true,
      reasons: [providerWindowReason],
    });
  });

  it('repère une tranche associée répétée sans bloquer la page suivante', () => {
    const info = normalizeBusinessPage({ results: [], total_pages: 7, total_results: 157 }, 1).info;
    const main = nextCursor(
      { scope: 0, page: 1, branch: 1, signatures: [] },
      { ...info, truncated: true, rawCompanies: 25 },
      'same',
    );
    expect(main.cursor).toMatchObject({ page: 1, branch: 2 });
    expect(
      nextCursor(main.cursor, { ...info, truncated: true, rawCompanies: 25 }, 'same'),
    ).toMatchObject({
      cursor: { page: 2, branch: 1 },
      doneScope: false,
      reasons: [unavailableBranches],
    });
  });
  it('distingue les tranches officielles, zéro et inconnu', () => {
    expect(
      ['NN', '00', '01', '02', '03', '11'].every((code) => matchesWorkforce('0-19', code)),
    ).toBe(true);
    expect(matchesWorkforce('0-19', '12')).toBe(false);
    expect(matchesWorkforce('0-19', null)).toBe(false);
    expect(matchesWorkforce('unknown', null)).toBe(true);
    expect(matchesWorkforce('unknown', '00')).toBe(false);
    expect(matchesWorkforce('00', 'NN')).toBe(true);
    expect(matchesWorkforce('unknown', 'NN')).toBe(false);
    expect(matchesWorkforce('50+', '21')).toBe(true);
  });

  it('normalise les communes par code, les identifiants et les filtres par défaut', () => {
    expect(
      normalizeCriteria({ mode: 'communes', communes: ['2A004', '84003', '84003'] }),
    ).toMatchObject({
      communes: ['2A004', '84003'],
      activeCompanies: true,
      openEstablishments: true,
    });
    expect(normalizeCriteria({ mode: 'company', query: '123 456 789' }).query).toBe('123456789');
    expect(() =>
      normalizeCriteria({ mode: 'company', query: '123456789', companyFrom: '2025-02-29' }),
    ).toThrow();
    expect(twoYearsBefore(new Date('2024-02-29T00:00:00Z'))).toBe('2022-02-28');
  });

  it('écarte les statuts ambigus, les identités protégées et les centroïdes', () => {
    const row = {
      siret: '12345678900001',
      statut_diffusion_etablissement: 'O',
      tranche_effectif_salarie: 'NN',
      latitude: 43.9,
      longitude: 5.4,
      commune: '84003',
      geo_id: '84003',
    };
    const legal = {
      siren: '123456789',
      nom_raison_sociale: 'Fixture',
      statut_diffusion: 'O',
      opposition_diffusion_commerciale: false,
      dirigeants: [{ type_dirigeant: 'personne physique', nom: '[PROTÉGÉ]' }],
      matching_etablissements: [row, row],
      siege: row,
    };
    const page = normalizeBusinessPage(
      {
        results: [legal, { ...legal, siren: '123456780', opposition_diffusion_commerciale: null }],
        total_pages: 1,
      },
      1,
    );
    expect(page.records[0].establishments).toHaveLength(1);
    expect(page.records[0].establishments[0].point).toBeNull();
    expect(page.records[0].establishments[0].workforce).toBe('NN');
    expect(page.records[0].officers).toEqual([]);
    expect(page.excludedCompanies).toEqual(['123456780']);
    expect(page.info.duplicates).toBe(2);
  });

  it('conserve à la fois les guillemets, les identifiants et la protection CSV', () => {
    expect(csvCell('08400300000000')).toBe('"08400300000000"');
    expect(csvCell('A "B"; C')).toBe('"A ""B""; C"');
    expect(csvCell(' =1+1').slice(0, 2)).toBe('"\x27');
    expect(csvCell('\ttexte').slice(0, 2)).toBe('"\x27');
  });
});

describe('Débit du fournisseur', () => {
  it('respecte Retry-After et déduplique des demandes concurrentes', async () => {
    const request = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '4' } }))
      .mockImplementation(async () => Response.json({ ok: true }));
    const provider = new ProviderHttp();
    const url = new URL('https://fixture.example/first');
    const before = Date.now();
    const first = await Promise.allSettled([
      provider.get('enterprises', url),
      provider.get('enterprises', url),
    ]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(first[0]).toMatchObject({
      status: 'rejected',
      reason: { calls: 1, retryAt: expect.any(Number) },
    });
    if (first[0].status !== 'rejected') throw new Error('Retour 429 attendu.');
    expect(first[0].reason.retryAt).toBeGreaterThanOrEqual(before + 4000);
    await expect(
      provider.get('enterprises', new URL('https://fixture.example/other')),
    ).rejects.toMatchObject({ calls: 0 });
    expect(request).toHaveBeenCalledTimes(1);
    expect(retryAfter('Wed, 01 Jan 2031 00:01:00 GMT', Date.UTC(2031, 0, 1))).toBe(
      Date.UTC(2031, 0, 1, 0, 1),
    );
  });

  it('récupère une erreur réseau et espace les appels globaux', async () => {
    const times: number[] = [];
    let fail = true;
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      times.push(Date.now());
      if (fail) {
        fail = false;
        throw new Error('network');
      }
      return Response.json({ ok: true });
    });
    const provider = new ProviderHttp();
    const first = new URL('https://fixture.example/first');
    const requests = await Promise.all([
      provider.get('enterprises', first),
      provider.get('enterprises', first),
      provider.get('enterprises', new URL('https://fixture.example/second')),
    ]);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(requests.map((r) => r.calls)).toEqual([2, 0, 1]);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(310);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(310);
  });
});
