import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError } from 'rxjs';
import { decodeDownloadError } from '../billing/billing-api';
import type {
  AddressSuggestion,
  BusinessResult,
  Commune,
  SearchCriteria,
  SearchJob,
  SearchPage,
  SearchReferences,
} from '@prospection/shared';

export type SearchAction = 'pause' | 'cancel' | 'resume';
export type Sort = 'name' | 'date' | 'distance' | 'siret';
export interface ResultFilters {
  q: string;
  recent: 'true' | 'false';
  sort: Sort;
  direction: 'asc' | 'desc';
}
export const advancedColumns = [
  ['siren', 'SIREN'],
  ['tradeName', 'Nom commercial du siège'],
  ['establishmentName', 'Enseigne ou nom commercial'],
  ['officerFirstNames', 'Prénoms des dirigeants'],
  ['officerLastNames', 'Noms des dirigeants'],
  ['officerRoles', 'Fonctions des dirigeants'],
  ['postcode', 'Code postal'],
  ['communeCode', 'Code INSEE commune'],
  ['department', 'Département'],
  ['region', 'Code région'],
  ['activity', 'Activité'],
  ['naf', 'Code NAF'],
  ['companyActivity', 'Activité de l’entreprise'],
  ['companyNaf', 'Code NAF de l’entreprise'],
  ['createdOn', 'Date de création'],
  ['establishmentCreatedOn', 'Création de l’établissement'],
  ['workforce', 'Effectif'],
  ['workforceYear', 'Année de l’effectif'],
  ['companyWorkforce', 'Effectif de l’entreprise'],
  ['companyWorkforceYear', 'Année de l’effectif de l’entreprise'],
  ['legalForm', 'Forme juridique'],
  ['status', 'Statut'],
  ['headquarters', 'Siège social'],
  ['latitude', 'Latitude'],
  ['longitude', 'Longitude'],
  ['coordinateSource', 'Source des coordonnées'],
  ['distance', 'Distance géographique'],
  ['source', 'Source'],
  ['updatedAt', 'Actualisation dans Prospection Zone Pro'],
] as const;
export type AdvancedColumn = (typeof advancedColumns)[number][0];

@Injectable({ providedIn: 'root' })
export class SearchApi {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/search';
  history() {
    return this.http.get<SearchJob[]>(this.base + '/jobs');
  }
  references() {
    return this.http.get<SearchReferences>(this.base + '/references');
  }
  communes(q: string) {
    return this.http.get<Commune[]>(this.base + '/geography/communes', { params: { q } });
  }
  addresses(q: string) {
    return this.http.get<AddressSuggestion[]>(this.base + '/geography/addresses', {
      params: { q },
    });
  }
  start(criteria: SearchCriteria) {
    return this.http.post<SearchJob>(this.base + '/jobs', criteria);
  }
  job(id: string) {
    return this.http.get<SearchJob>(this.base + '/jobs/' + id);
  }
  results(id: string, page: number, filters: ResultFilters) {
    return this.http.get<SearchPage>(this.base + '/jobs/' + id + '/results', {
      params: { ...filters, page },
    });
  }
  action(id: string, action: SearchAction) {
    return this.http.post<SearchJob>(this.base + '/jobs/' + id + '/state/' + action, {});
  }
  detail(id: string) {
    return this.http.get<BusinessResult>(
      this.base + (id.length === 9 ? '/companies/' : '/establishments/') + encodeURIComponent(id),
    );
  }
  refresh(id: string) {
    return this.http.post<SearchJob>(this.base + '/jobs/' + id + '/refresh', {});
  }
  export(
    id: string,
    format: 'xlsx' | 'csv',
    filters: ResultFilters,
    columns: AdvancedColumn[],
    sirets?: string[],
  ) {
    return this.http
      .post(
        this.base + '/jobs/' + id + '/exports/' + format,
        { ...filters, columns, scope: sirets ? 'selected' : 'filtered', sirets },
        { responseType: 'blob' },
      )
      .pipe(
        catchError(async (error: unknown) => {
          throw await decodeDownloadError(error);
        }),
      );
  }
  quote(id: string, filters: ResultFilters, columns: AdvancedColumn[], sirets?: string[]) {
    return this.http.post<{
      rows: number;
      newCredits: number;
      quotas: { code: string; remaining: number | null; requested: number }[];
    }>(this.base + '/jobs/' + id + '/export-quote', {
      ...filters,
      columns,
      scope: sirets ? 'selected' : 'filtered',
      sirets,
    });
  }
}

export function searchError(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse) {
    if (typeof error.error?.message === 'string') return error.error.message;
    if (Array.isArray(error.error?.message)) return 'Vérifiez les critères saisis.';
    if (error.status === 403) return 'Votre rôle ne permet pas cette opération.';
    if (error.status === 413) return 'Réduisez le nombre de résultats à exporter.';
    if (error.status === 429) return 'Limite de recherches atteinte. Réessayez plus tard.';
  }
  return fallback;
}

const workforceNames: Record<string, string> = {
  NN: '0 salarié · non employeur',
  '00': '0 salarié',
  '01': '1 à 2 salariés',
  '02': '3 à 5 salariés',
  '03': '6 à 9 salariés',
  '11': '10 à 19 salariés',
  '12': '20 à 49 salariés',
  '21': '50 à 99 salariés',
  '22': '100 à 199 salariés',
  '31': '200 à 249 salariés',
  '32': '250 à 499 salariés',
  '41': '500 à 999 salariés',
  '42': '1 000 à 1 999 salariés',
  '51': '2 000 à 4 999 salariés',
  '52': '5 000 à 9 999 salariés',
  '53': '10 000 salariés ou plus',
};
export function workforceLabel(code: string | null, year?: string | null): string {
  const name = (code && workforceNames[code]) || 'Inconnu';
  return code && workforceNames[code] && year ? name + ' (' + year + ')' : name;
}

export function officerLabel(row: BusinessResult): string {
  return (
    row.officers.map((o) => [o.firstName, o.lastName].filter(Boolean).join(' ')).join(', ') ||
    'Non disponible'
  );
}
