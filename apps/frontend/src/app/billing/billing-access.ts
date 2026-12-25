import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import type { BillingFeature } from '@prospection/shared';
import { firstValueFrom } from 'rxjs';
import { BillingApi } from './billing-api';
import { AuthService } from '../auth.service';

export const routeFeatures: Partial<Record<string, BillingFeature>> = {
  recherche: 'SEARCH',
  carte: 'ADVANCED_SEARCH',
  prospects: 'CRM',
  listes: 'CRM',
  import: 'IMPORT',
  phoning: 'PHONING',
  calendrier: 'CALENDAR',
  relances: 'CALENDAR',
  tournees: 'ROUTES',
  radar: 'RADAR',
  copilote: 'AI',
  statistiques: 'ANALYTICS',
  equipe: 'TEAM',
  historique: 'SEARCH',
  exports: 'EXPORT',
};
const core = new Set<BillingFeature>(['SEARCH', 'ADVANCED_SEARCH', 'EXPORT']);
export const coreRouteFeature = (feature: BillingFeature) => core.has(feature);
export const commercialGuard: CanActivateFn = async (route) => {
  const billing = inject(BillingApi);
  const auth = inject(AuthService);
  const router = inject(Router);
  const path = route.routeConfig?.path?.split('/')[0] ?? '';
  const module = routeFeatures[path];
  if (!module) return true;
  try {
    const state = await firstValueFrom(auth.sessionForNavigation());
    if (!state) return router.createUrlTree(['/connexion']);
    if (!state.activeOrganization) return router.createUrlTree(['/app/dashboard']);
    const data = await billing.load();
    if (data.organizationId === billing.org() && data.features.includes(module)) return true;
    if (!coreRouteFeature(module) && !data.modules.some((item) => item.code === module))
      return router.createUrlTree(['/app/dashboard']);
  } catch {
    if (!billing.org()) return router.createUrlTree(['/app/dashboard']);
    return router.createUrlTree(['/app/abonnement']);
  }
  return router.createUrlTree(['/app/fonctionnalite'], { queryParams: { module, retour: path } });
};
