export type {
  AccountStatus,
  ActiveSession,
  AuthState,
  GlobalRole,
  OrganizationRole,
  OrganizationSummary,
  UserProfile,
} from './auth.js';
export type {
  AddressSuggestion,
  BusinessResult,
  Commune,
  CompanyOfficer,
  GeoPoint,
  PublicCompany,
  PublicEstablishment,
  SearchCriteria,
  SearchDiagnostics,
  SearchJob,
  SearchMode,
  SearchPage,
  SearchReferences,
  SearchStatus,
  Workforce,
} from './search.js';
export type * from './crm.js';
export type * from './billing.js';
export * from './routes.js';
export type * from './support.js';

export type HealthResponse =
  { status: 'ok'; database: 'up' } | { status: 'unavailable'; database: 'down' };
