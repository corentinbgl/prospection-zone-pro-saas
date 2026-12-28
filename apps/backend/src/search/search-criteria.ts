import { BadRequestException } from '@nestjs/common';
import type {
  GeoPoint,
  PublicCompany,
  PublicEstablishment,
  SearchCriteria,
  Workforce,
} from '@prospection/shared';
import { DataSource } from 'typeorm';
import { dateOnly } from './data-providers/normalize-business.js';
import type { ProviderScope } from './data-providers/enterprises.provider.js';
import { nafRev2 } from './naf-rev2.js';

export const countsUnder20 = ['NN', '00', '01', '02', '03', '11'];
const counts50Plus = ['21', '22', '31', '32', '41', '42', '51', '52', '53'];
const sections = [
  [1, 3],
  [5, 9],
  [10, 33],
  [35, 35],
  [36, 39],
  [41, 43],
  [45, 47],
  [49, 53],
  [55, 56],
  [58, 63],
  [64, 66],
  [68, 68],
  [69, 75],
  [77, 82],
  [84, 84],
  [85, 85],
  [86, 88],
  [90, 93],
  [94, 96],
  [97, 98],
  [99, 99],
];

export const activitySections = sections.map((_, index) => String.fromCharCode(65 + index));

export function splitByActivity(criteria: SearchCriteria): boolean {
  return (
    criteria.mode === 'communes' &&
    criteria.workforce === '0-19' &&
    !criteria.section &&
    !criteria.naf?.length
  );
}

export function matchesWorkforce(filter: Workforce | undefined, value: string | null): boolean {
  if (!filter || filter === 'all') return true;
  if (filter === 'unknown') return value === null;
  if (filter === '00') return value === '00' || value === 'NN';
  if (filter === '0-19') return value !== null && countsUnder20.includes(value);
  if (filter === '50+') return value !== null && counts50Plus.includes(value);
  return value === filter;
}

export function twoYearsBefore(today: Date): string {
  const year = today.getUTCFullYear() - 2;
  const month = today.getUTCMonth();
  const day = Math.min(today.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

function withinDate(date: string | null, from?: string, to?: string): boolean {
  return (!from && !to) || (date !== null && (!from || date >= from) && (!to || date <= to));
}
export function matchesCriteria(
  criteria: SearchCriteria,
  company: PublicCompany,
  row: PublicEstablishment,
): boolean {
  const identifier = criteria.mode === 'company' ? criteria.query : undefined;
  if (identifier && /^\d{9}$/.test(identifier) && identifier !== company.siren) return false;
  if (identifier && /^\d{14}$/.test(identifier) && identifier !== row.siret) return false;
  if (criteria.activeCompanies !== false && company.status !== 'A') return false;
  if (criteria.openEstablishments !== false && row.status !== 'A') return false;
  if (
    criteria.communes?.length &&
    (!row.communeCode || !criteria.communes.includes(row.communeCode))
  )
    return false;
  if (criteria.department && row.department !== criteria.department) return false;
  if (criteria.establishmentKind === 'headquarters' && row.headquarters !== true) return false;
  if (criteria.establishmentKind === 'branches' && row.headquarters !== false) return false;
  if (criteria.legalForm && company.legalForm !== criteria.legalForm) return false;
  if (criteria.naf?.length && (!company.naf || !criteria.naf.includes(company.naf))) return false;
  if (criteria.section) {
    const division = Number(company.naf?.slice(0, 2));
    const [first, last] = sections[criteria.section.charCodeAt(0) - 65] ?? [];
    if (!(division >= first && division <= last)) return false;
  }
  return (
    matchesWorkforce(criteria.workforce, row.workforce) &&
    withinDate(company.createdOn, criteria.companyFrom, criteria.companyTo) &&
    withinDate(row.createdOn, criteria.establishmentFrom, criteria.establishmentTo)
  );
}

export function normalizeCriteria(input: SearchCriteria): SearchCriteria {
  const query = input.query?.trim().replace(/\s+/g, ' ');
  const compact = query?.replaceAll(' ', '');
  const cleanedQuery = compact && /^\d+$/.test(compact) ? compact : query;
  const communes = [...new Set(input.communes ?? [])].sort();
  const naf = [...new Set(input.naf ?? [])].sort();
  if (naf.some((code) => !Object.hasOwn(nafRev2, code)))
    throw new BadRequestException('Utilisez des codes officiels NAF rév. 2.');
  const center = input.mode === 'radius' ? input.center : undefined;
  const radiusKm = input.mode === 'radius' ? input.radiusKm : undefined;
  const polygon = input.mode === 'polygon' ? input.polygon : undefined;
  if (
    input.mode === 'company' &&
    (!cleanedQuery ||
      cleanedQuery.length < 2 ||
      (/^\d+$/.test(cleanedQuery) && ![9, 14].includes(cleanedQuery.length)))
  ) {
    throw new BadRequestException(
      'Saisissez un nom, un SIREN de 9 chiffres ou un SIRET de 14 chiffres.',
    );
  }
  if (input.mode === 'communes' && !communes.length)
    throw new BadRequestException('Sélectionnez une commune.');
  if (input.mode === 'department' && !input.department)
    throw new BadRequestException('Sélectionnez un département.');
  if (input.mode === 'radius' && (!center || !radiusKm))
    throw new BadRequestException('Indiquez le centre et le rayon.');
  if (input.mode === 'polygon' && (!polygon || polygon.length < 3))
    throw new BadRequestException('Saisissez au moins trois sommets.');

  for (const [from, to] of [
    [input.companyFrom, input.companyTo],
    [input.establishmentFrom, input.establishmentTo],
  ]) {
    if ((from && !dateOnly(from)) || (to && !dateOnly(to)) || (from && to && from > to)) {
      throw new BadRequestException('Les dates de création doivent former un intervalle valide.');
    }
  }
  return {
    mode: input.mode,
    query: input.mode === 'company' ? cleanedQuery : undefined,
    communes: communes.length ? communes : undefined,
    department: input.department,
    center,
    radiusKm,
    polygon,
    naf: naf.length ? naf : undefined,
    section: input.section,
    workforce: input.workforce ?? 'all',
    establishmentKind: input.establishmentKind ?? 'all',
    legalForm: input.legalForm,
    activeCompanies: input.activeCompanies ?? true,
    openEstablishments: input.openEstablishments ?? true,
    companyFrom: input.companyFrom,
    companyTo: input.companyTo,
    establishmentFrom: input.establishmentFrom,
    establishmentTo: input.establishmentTo,
  };
}

type Zone =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'Polygon'; coordinates: [Array<[number, number]>] };
export interface PreparedArea {
  zone: Zone | null;
  radiusMeters: number | null;
}
function coordinate(point: GeoPoint): [number, number] {
  return [point.lon, point.lat];
}

export async function prepareArea(
  database: DataSource,
  criteria: SearchCriteria,
): Promise<PreparedArea> {
  if (criteria.center && criteria.radiusKm) {
    return {
      zone: { type: 'Point', coordinates: coordinate(criteria.center) },
      radiusMeters: Math.round(criteria.radiusKm * 1000),
    };
  }
  if (!criteria.polygon?.length) return { zone: null, radiusMeters: null };
  const points = criteria.polygon.map(coordinate);
  if (points[0][0] !== points.at(-1)?.[0] || points[0][1] !== points.at(-1)?.[1])
    points.push(points[0]);
  const zone: Zone = { type: 'Polygon', coordinates: [points] };
  const [dimensions] = await database.query<{ valid: boolean; area: number }[]>(
    `WITH shape AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) AS g)
     SELECT ST_IsValid(g) AS valid,
            CASE WHEN ST_IsValid(g) THEN ST_Area(g::geography) ELSE 0 END AS area
     FROM shape`,
    [JSON.stringify(zone)],
  );
  if (!dimensions?.valid || dimensions.area < 1 || dimensions.area > 2_000_000_000) {
    throw new BadRequestException(
      'Le polygone doit être simple, valide et mesurer au plus 2 000 km².',
    );
  }
  if (!(await coveringCircle(database, JSON.stringify(zone)))) {
    throw new BadRequestException('La zone doit tenir dans un rayon de recherche de 50 km.');
  }
  return { zone, radiusMeters: null };
}

export async function coveringCircle(
  database: DataSource,
  zone: string,
): Promise<ProviderScope['circle']> {
  const [row] = await database.query<{ lat: number; lon: number; radius: number }[]>(
    `WITH s AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) AS g),
     center AS (SELECT g, ST_Centroid(ST_Envelope(g)) AS c FROM s)
     SELECT ST_Y(c) AS lat, ST_X(c) AS lon,
     (SELECT max(ST_Distance(c::geography,p.geom::geography)) FROM ST_DumpPoints(g) p) / 1000 AS radius
     FROM center`,
    [zone],
  );
  if (!row) return undefined;
  const radiusKm = Math.max(1, Math.ceil(row.radius * 1.02 + 0.1));
  return radiusKm <= 50 ? { lat: row.lat, lon: row.lon, radiusKm } : undefined;
}
