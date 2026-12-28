import type { INestApplication } from '@nestjs/common';
import { ProviderHttp, type ProviderName } from '../search/data-providers/provider-http.js';

function establishment(siren: string, commune = '84003', overrides: Record<string, unknown> = {}) {
  const apt = commune === '84003';
  return {
    siret: siren + '00001',
    adresse: apt
      ? '10 Rue des Ateliers 84400 Apt'
      : '5 Rue des Ateliers 84490 Saint-Saturnin-lès-Apt',
    commune,
    code_postal: apt ? '84400' : '84490',
    libelle_commune: apt ? 'Apt' : 'Saint-Saturnin-lès-Apt',
    region: '93',
    latitude: apt ? '43.879' : '43.945',
    longitude: apt ? '5.398' : '5.385',
    est_siege: true,
    etat_administratif: 'A',
    statut_diffusion_etablissement: 'O',
    tranche_effectif_salarie: '01',
    activite_principale: '43.21A',
    date_creation: '2025-02-01',
    ...overrides,
  };
}

function company(
  siren: string,
  name: string,
  row: ReturnType<typeof establishment>,
  fields: Record<string, unknown> = {},
) {
  return {
    siren,
    nom_raison_sociale: name,
    statut_diffusion: 'O',
    opposition_diffusion_commerciale: false,
    etat_administratif: 'A',
    activite_principale: '43.21A',
    nature_juridique: '5710',
    date_creation: new Date().toISOString().slice(0, 10),
    dirigeants: [
      { type_dirigeant: 'personne physique', nom: 'Démo', prenoms: 'Léa', qualite: 'Présidente' },
    ],
    siege: row,
    matching_etablissements: [row],
    ...fields,
  };
}
const apt = company('990040001', 'Atelier Démo Apt', establishment('990040001'));
const nearby = company(
  '990040002',
  'Atelier Démo Calavon',
  establishment('990040002', '84003', {
    latitude: 43.873,
    longitude: 5.407,
    tranche_effectif_salarie: '00',
  }),
  { date_creation: '2017-01-01' },
);
const distant = company(
  '990040003',
  'Atelier Démo Saturnin',
  establishment('990040003', '84118', { date_creation: null, tranche_effectif_salarie: null }),
  { date_creation: null },
);
const withoutPoint = company(
  '990040004',
  'Atelier Adresse Sans Coordonnées',
  establishment('990040004', '84003', {
    latitude: null,
    longitude: null,
    adresse: null,
    tranche_effectif_salarie: '03',
  }),
);
const blocked = company('990040005', 'Entreprise restreinte', establishment('990040005'), {
  opposition_diffusion_commerciale: true,
});
const closed = company(
  '990040006',
  'Atelier Fermé',
  establishment('990040006', '84003', { etat_administratif: 'F' }),
);
const partial = company(
  '990040007',
  'Établissement masqué',
  establishment('990040007', '84003', { statut_diffusion_etablissement: 'P' }),
);
const formula = company(
  '990040008',
  '=SUM(1+1)',
  establishment('990040008', '84003', {
    latitude: 43.875,
    longitude: 5.4,
    tranche_effectif_salarie: '11',
  }),
);
const companies = [apt, nearby, distant, withoutPoint, blocked, closed, partial, formula];
const secondarySiren = '990041000';
const externalHeadquarters = establishment(secondarySiren, '84118');
const branches = Array.from({ length: 101 }, (_, index) =>
  establishment(secondarySiren, '99991', {
    siret: secondarySiren + String(index + 2).padStart(5, '0'),
    est_siege: false,
    tranche_effectif_salarie: null,
    latitude: null,
    longitude: null,
    adresse: null,
  }),
);
const regional = Array.from({ length: 151 }, (_, index) => {
  const siren = String(990041001 + index);
  return company(siren, 'Unité légale de test ' + index, establishment(siren, '99991'));
});

export function installSearchFixture(app: INestApplication) {
  const calls: string[] = [];
  let restrict = false;
  const provider = app.get(ProviderHttp);
  provider.get = async (target: ProviderName, url: URL) => {
    calls.push(target + url.pathname + url.search);
    if (target === 'ign') return { data: { features: [] }, calls: 1 };
    if (target === 'geo') {
      if (url.pathname === '/departements') {
        return {
          data: Array.from({ length: 96 }, (_, i) => ({
            code: String(i + 1).padStart(2, '0'),
            nom: i === 83 ? 'Vaucluse' : 'Département ' + (i + 1),
          })),
          calls: 1,
        };
      }
      const places = [
        { code: '84003', nom: 'Apt', codeDepartement: '84', codesPostaux: ['84400'] },
        {
          code: '84118',
          nom: 'Saint-Saturnin-lès-Apt',
          codeDepartement: '84',
          codesPostaux: ['84490'],
        },
        { code: '80028', nom: 'Apt', codeDepartement: '80', codesPostaux: ['80000'] },
      ];
      return {
        data:
          url.pathname === '/communes'
            ? places
            : (places.find((place) => url.pathname.endsWith('/' + place.code)) ?? null),
        calls: 1,
      };
    }
    const query = url.searchParams.get('q');
    const page = Number(url.searchParams.get('page'));
    const commune = url.searchParams.get('code_commune');
    const branchPage = Number(url.searchParams.get('page_etablissements') ?? 1);
    if (commune === '99991') {
      const current =
        page === 1
          ? [
              company(secondarySiren, 'Secondaires dans la commune', externalHeadquarters, {
                matching_etablissements:
                  branchPage === 1 ? branches.slice(0, 100) : branches.slice(100),
              }),
              ...regional.slice(0, 24),
            ]
          : regional.slice((page - 1) * 25 - 1, page * 25 - 1);
      return { data: { results: current, total_results: 152, total_pages: 7 }, calls: 1 };
    }
    if (commune === '99992') {
      const results =
        page === 1
          ? Array.from({ length: 25 }, (_, index) => {
              const siren = String(990042001 + index);
              return company(siren, 'Total inconnu ' + index, establishment(siren, '99992'));
            })
          : [];
      return { data: { results }, calls: 1 };
    }
    let values = companies.filter(
      (row) =>
        !query ||
        (query.match(/^\d+$/)
          ? row.siren === query || row.siege.siret === query
          : row.nom_raison_sociale.toLowerCase().includes(query.toLowerCase())),
    );
    if (commune) values = values.filter((row) => row.siege.commune === commune);
    const section = url.searchParams.get('section_activite_principale');
    if (section)
      values = values.filter((row) => section === 'F' && row.activite_principale === '43.21A');
    if (restrict)
      values = values.map((row) =>
        row.siren === apt.siren ? { ...row, opposition_diffusion_commerciale: true } : row,
      );
    const total = Math.ceil(values.length / 4);
    return {
      data: {
        results: values.slice((page - 1) * 4, page * 4),
        total_pages: total,
        total_results: values.length,
      },
      calls: 1,
    };
  };
  return {
    calls,
    restrictApt: () => {
      restrict = true;
    },
  };
}
