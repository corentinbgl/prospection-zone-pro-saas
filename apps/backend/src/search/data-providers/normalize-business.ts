import type {
  CompanyOfficer,
  GeoPoint,
  PublicCompany,
  PublicEstablishment,
} from '@prospection/shared';
import { ProviderError } from './provider-http.js';
import { nafRev2 } from '../naf-rev2.js';

export interface NormalizedCompany {
  company: PublicCompany;
  officers: CompanyOfficer[];
  establishments: PublicEstablishment[];
}
export interface PageInfo {
  totalPages: number | null;
  totalResults: number | null;
  rawCompanies: number;
  rawEstablishments: number;
  restrictedCompanies: number;
  restrictedEstablishments: number;
  truncated: boolean;
  invalid: number;
  duplicates: number;
}
export interface ProviderPage {
  records: NormalizedCompany[];
  excludedCompanies: string[];
  excludedEstablishments: string[];
  info: PageInfo;
  calls: number;
}

export const BUSINESS_SOURCE = 'API Recherche d’entreprises';
export const branchLimit = 100;

export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function text(value: unknown, length = 200): string | null {
  if (typeof value !== 'string' || /\[(?:PROT[ÉE]G[ÉE]|ND)\]/iu.test(value)) return null;
  return value.trim().slice(0, length) || null;
}

export function code(value: unknown, pattern: RegExp): string | null {
  const label = text(value, 32);
  return label && pattern.test(label) ? label : null;
}

export function dateOnly(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

export function geoPoint(lat: unknown, lon: unknown): GeoPoint | null {
  const parse = (input: unknown) =>
    typeof input === 'number' || (typeof input === 'string' && /^-?\d+(?:\.\d+)?$/.test(input))
      ? Number(input)
      : NaN;
  const point = { lat: parse(lat), lon: parse(lon) };
  return Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lon) <= 180 &&
    (point.lat !== 0 || point.lon !== 0)
    ? point
    : null;
}

function publicOfficers(value: unknown): CompanyOfficer[] {
  return Array.isArray(value)
    ? value.slice(0, 60).flatMap((raw: unknown) => {
        const officer = record(raw);
        if (!officer || officer.type_dirigeant !== 'personne physique') return [];
        const lastName = text(officer.nom, 180);
        const firstName = text(officer.prenoms, 140);
        if (!lastName || (typeof officer.prenoms === 'string' && !firstName)) return [];
        return [{ firstName, lastName, role: text(officer.qualite, 180) }];
      })
    : [];
}

function establish(
  raw: Record<string, unknown>,
  siren: string,
  siret: string,
): PublicEstablishment {
  const communeCode = code(raw.commune, /^(?:\d{5}|2[AB]\d{3})$/);
  const positionIsCommune =
    Boolean(communeCode && raw.geo_id === communeCode) ||
    raw.geo_type === 'municipality' ||
    raw.geo_type === 'locality';
  const point = positionIsCommune ? null : geoPoint(raw.latitude, raw.longitude);
  const auxiliaryNames = raw.liste_enseignes;
  const naf = code(raw.activite_principale, /^\d{2}\.\d{2}[A-Z]$/);
  return {
    siret,
    siren,
    name:
      text(raw.nom_commercial) ?? (Array.isArray(auxiliaryNames) ? text(auxiliaryNames[0]) : null),
    address: text(raw.adresse, 360),
    postcode: code(raw.code_postal, /^\d{5}$/),
    communeCode,
    communeName: text(raw.libelle_commune),
    department:
      code(raw.departement, /^(?:\d{2,3}|2[AB])$/) ??
      (communeCode
        ? communeCode.startsWith('97')
          ? communeCode.slice(0, 3)
          : communeCode.slice(0, 2)
        : null),
    region: code(raw.region, /^\d{2}$/),
    naf,
    activityLabel: naf ? (nafRev2[naf] ?? null) : null,
    createdOn: dateOnly(raw.date_creation),
    status: code(raw.etat_administratif, /^[AF]$/),
    workforce: code(raw.tranche_effectif_salarie, /^(?:NN|\d{2})$/),
    workforceYear: code(raw.annee_tranche_effectif_salarie, /^\d{4}$/),
    headquarters: typeof raw.est_siege === 'boolean' ? raw.est_siege : null,
    point,
    coordinateSource: point ? 'SIRENE' : null,
    precision: point ? 'provider' : null,
  };
}

function total(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function normalizeBusinessPage(
  value: unknown,
  calls: number,
  exactSiren = false,
): ProviderPage {
  const payload = record(value);
  const pageCount = total(payload?.total_pages);
  if (
    !payload ||
    !Array.isArray(payload.results) ||
    payload.results.length > 25 ||
    (payload.results.length > 0 && pageCount === 0)
  )
    throw new ProviderError('Format de la recherche officielle invalide.', calls);

  const excludedCompanies = new Set<string>();
  const excludedEstablishments = new Set<string>();
  const records = new Map<string, NormalizedCompany>();
  const info: PageInfo = {
    totalPages: pageCount,
    totalResults: total(payload.total_results),
    rawCompanies: payload.results.length,
    rawEstablishments: 0,
    restrictedCompanies: 0,
    restrictedEstablishments: 0,
    truncated: false,
    invalid: 0,
    duplicates: 0,
  };

  for (const entry of payload.results as unknown[]) {
    const raw = record(entry);
    const siren = code(raw?.siren, /^\d{9}$/);
    if (!raw || !siren) {
      info.invalid++;
      continue;
    }
    const headquarters = record(raw.siege);
    const list: unknown[] = Array.isArray(raw.matching_etablissements)
      ? raw.matching_etablissements
      : [];
    const candidates = [...list.slice(0, branchLimit), ...(headquarters ? [headquarters] : [])];
    info.rawEstablishments += candidates.length;
    if (raw.statut_diffusion !== 'O' || raw.opposition_diffusion_commerciale !== false) {
      info.restrictedCompanies++;
      info.restrictedEstablishments += candidates.length;
      excludedCompanies.add(siren);
      continue;
    }
    const name = text(raw.nom_raison_sociale) ?? text(raw.nom_complet);
    if (!name) {
      info.invalid++;
      continue;
    }
    if (!Array.isArray(raw.matching_etablissements)) info.invalid++;
    const disclosedCount = new Set(
      candidates
        .map((candidate) => record(candidate)?.siret)
        .filter((siret) => typeof siret === 'string'),
    ).size;
    if (
      list.length >= branchLimit ||
      (exactSiren && (total(raw.nombre_etablissements) ?? 0) > disclosedCount)
    )
      info.truncated = true;

    const found = records.get(siren);
    const establishments = new Map(found?.establishments.map((entry) => [entry.siret, entry]));
    for (const entry of candidates) {
      const row = record(entry);
      const siret = code(row?.siret, /^\d{14}$/);
      if (!row || !siret || !siret.startsWith(siren)) {
        info.invalid++;
        continue;
      }
      if (row.statut_diffusion_etablissement !== 'O') {
        info.restrictedEstablishments++;
        excludedEstablishments.add(siret);
        continue;
      }
      if (establishments.has(siret)) {
        info.duplicates++;
        continue;
      }
      establishments.set(siret, establish(row, siren, siret));
    }
    const naf = code(raw.activite_principale, /^\d{2}\.\d{2}[A-Z]$/);
    records.set(siren, {
      company: {
        siren,
        name,
        tradeName:
          headquarters?.statut_diffusion_etablissement === 'O'
            ? text(headquarters.nom_commercial)
            : null,
        legalForm: code(raw.nature_juridique, /^\d{4}$/),
        naf,
        nafVersion: naf ? 'NAFRev2' : null,
        activityLabel: naf ? (nafRev2[naf] ?? null) : null,
        createdOn: dateOnly(raw.date_creation),
        status: code(raw.etat_administratif, /^[AC]$/),
        workforce: code(raw.tranche_effectif_salarie, /^(?:NN|\d{2})$/),
        workforceYear: code(raw.annee_tranche_effectif_salarie, /^\d{4}$/),
      },
      officers: publicOfficers(raw.dirigeants),
      establishments: [...establishments.values()],
    });
  }
  return {
    records: [...records.values()]
      .filter((row) => !excludedCompanies.has(row.company.siren))
      .map((row) => ({
        ...row,
        establishments: row.establishments.filter(
          (entry) => !excludedEstablishments.has(entry.siret),
        ),
      })),
    excludedCompanies: [...excludedCompanies],
    excludedEstablishments: [...excludedEstablishments],
    info,
    calls,
  };
}
