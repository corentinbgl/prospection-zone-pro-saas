export type SearchMode = 'company' | 'communes' | 'department' | 'radius' | 'polygon';
export type SearchStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'RATE_LIMITED'
  | 'PAUSED'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'CANCELLED'
  | 'FAILED';
export type Workforce =
  'all' | '00' | '01' | '02' | '03' | '11' | '0-19' | '12' | '50+' | 'unknown';
export interface GeoPoint {
  lat: number;
  lon: number;
}
export interface Commune {
  code: string;
  name: string;
  department: string | null;
  postcodes: string[];
}
export interface AddressSuggestion extends GeoPoint {
  label: string;
}
export interface SearchCriteria {
  mode: SearchMode;
  query?: string;
  communes?: string[];
  department?: string;
  center?: GeoPoint;
  radiusKm?: number;
  polygon?: GeoPoint[];
  section?: string;
  naf?: string[];
  workforce?: Workforce;
  legalForm?: string;
  activeCompanies?: boolean;
  openEstablishments?: boolean;
  establishmentKind?: 'all' | 'headquarters' | 'branches';
  companyFrom?: string;
  companyTo?: string;
  establishmentFrom?: string;
  establishmentTo?: string;
}
export interface CompanyOfficer {
  firstName: string | null;
  lastName: string;
  role: string | null;
}
export interface PublicCompany {
  siren: string;
  name: string;
  tradeName: string | null;
  legalForm: string | null;
  naf: string | null;
  activityLabel?: string | null;
  nafVersion: string | null;
  createdOn: string | null;
  status: string | null;
  workforce: string | null;
  workforceYear: string | null;
}
export interface PublicEstablishment {
  siret: string;
  siren: string;
  name: string | null;
  address: string | null;
  postcode: string | null;
  communeCode: string | null;
  communeName: string | null;
  department: string | null;
  region: string | null;
  naf: string | null;
  activityLabel?: string | null;
  createdOn: string | null;
  status: string | null;
  workforce: string | null;
  workforceYear: string | null;
  headquarters: boolean | null;
  point: GeoPoint | null;
  coordinateSource: 'SIRENE' | 'IGN_BAN' | null;
  precision: 'provider' | 'housenumber' | null;
}
export interface BusinessResult {
  company: PublicCompany;
  establishment: PublicEstablishment;
  officers: CompanyOfficer[];
  distanceKm: number | null;
  updatedAt: string;
  source: string;
}
export interface SearchJob {
  id: string;
  status: SearchStatus;
  criteria: SearchCriteria;
  establishments: number;
  companies: number;
  ungeolocated: number;
  communesProcessed: number;
  pagesFetched: number;
  pagesRemaining: number | null;
  apiCalls: number;
  cacheHits: number;
  duplicates: number;
  skipped: number;
  partialReasons: string[];
  announcedCompanies: number | null;
  diagnostics: Partial<SearchDiagnostics>;
  refreshRequested: boolean;
  snapshotAt?: string | null;
  preliminary?: boolean;
  strategyVersion: number;
  resumable: boolean;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}
export interface SearchDiagnostics {
  rawCompanies: number;
  rawEstablishments: number;
  restrictedCompanies: number;
  restrictedEstablishments: number;
  closedEstablishments: number;
  outsideArea: number;
  otherFilters: number;
  unknownWorkforce: number;
  invalid: number;
  expiredCachePages: number;
  obsoleteCachePages: number;
}
export interface SearchPage {
  rows: BusinessResult[];
  page: number;
  pageSize: number;
  total: number;
}
export interface SearchReferences {
  departments: { code: string; name: string }[];
  sections: { code: string; label: string }[];
  naf?: { code: string; label: string }[];
  workforce: { code: Workforce; label: string }[];
  tiles: { url: string; attribution: string } | null;
}
