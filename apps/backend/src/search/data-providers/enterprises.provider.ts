import { Injectable } from '@nestjs/common';
import type { GeoPoint, SearchCriteria } from '@prospection/shared';
import { branchLimit, normalizeBusinessPage, type ProviderPage } from './normalize-business.js';
import { ProviderHttp } from './provider-http.js';

export interface ProviderScope {
  commune?: string;
  section?: string;
  circle?: GeoPoint & { radiusKm: number };
}

export abstract class BusinessProvider {
  abstract url(
    criteria: SearchCriteria,
    scope: ProviderScope,
    page: number,
    branchPage?: number,
  ): URL;
  abstract fetchPage(url: URL): Promise<ProviderPage>;
}

@Injectable()
export class EnterprisesProvider implements BusinessProvider {
  constructor(private readonly http: ProviderHttp) {}

  url(criteria: SearchCriteria, scope: ProviderScope, page: number, branchPage = 1): URL {
    const url = new URL(
      scope.circle ? '/near_point' : '/search',
      'https://recherche-entreprises.api.gouv.fr',
    );
    const params = url.searchParams;
    params.set('page', String(page));
    params.set('per_page', '25');
    params.set('limite_matching_etablissements', String(branchLimit));
    if (branchPage > 1 || (criteria.mode === 'company' && /^\d{9}$/.test(criteria.query ?? ''))) {
      params.set('page_etablissements', String(branchPage));
    }
    params.set('minimal', 'true');
    params.set('include', 'siege,matching_etablissements,dirigeants');
    if (criteria.naf?.length) params.set('activite_principale', criteria.naf.join(','));
    const section = criteria.section ?? scope.section;
    if (section) params.set('section_activite_principale', section);
    if (scope.circle) {
      params.set('lat', String(scope.circle.lat));
      params.set('long', String(scope.circle.lon));
      params.set('radius', String(scope.circle.radiusKm));
    } else {
      if (criteria.mode === 'company' && criteria.query) params.set('q', criteria.query);
      if (scope.commune) params.set('code_commune', scope.commune);
      if (criteria.department) params.set('departement', criteria.department);
      if (criteria.legalForm) params.set('nature_juridique', criteria.legalForm);
      if (criteria.activeCompanies !== false) params.set('etat_administratif', 'A');
    }
    return url;
  }

  async fetchPage(url: URL): Promise<ProviderPage> {
    const http = await this.http.get('enterprises', url);
    const exactSiren =
      /^\d{9}$/.test(url.searchParams.get('q') ?? '') &&
      Number(url.searchParams.get('page_etablissements')) <= 1;
    return normalizeBusinessPage(http.data, http.calls, exactSiren);
  }
}
