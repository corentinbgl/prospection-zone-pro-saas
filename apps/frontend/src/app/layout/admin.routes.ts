import type { Routes } from '@angular/router';
import { administratorGuard } from '../access.guards';
import { adminNavigation, plannedRoutes } from './navigation';
import { AdminLayout } from './workspace.layout';
const billingSections = [
  ['dashboard', 'Super administration', 'dashboard'],
  ['utilisateurs', 'Utilisateurs', 'users'],
  ['organisations', 'Organisations', 'organizations'],
  ['offres', 'Offres', 'plans'],
  ['abonnements', 'Abonnements', 'subscriptions'],
  ['paiements', 'Paiements', 'payments'],
  ['promotions', 'Promotions', 'promotions'],
  ['consommation', 'Consommation', 'usage'],
  ['journaux', 'Journaux', 'logs'],
  ['configuration', 'Configuration', 'configuration'],
] as const;

export const adminRoutes: Routes = [
  {
    path: '',
    component: AdminLayout,
    canActivateChild: [administratorGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'support',
        title: 'Support',
        data: { admin: true },
        loadComponent: () => import('../support/support.page').then((p) => p.SupportPage),
      },
      {
        path: 'modules',
        title: 'Disponibilité des modules',
        loadComponent: () =>
          import('../billing/launch-modules.page').then((p) => p.LaunchModulesPage),
      },
      {
        path: 'tournees',
        title: 'Tournées · Indicateurs',
        loadComponent: () => import('../routes/route-admin-page').then((p) => p.RouteAdminPage),
      },
      ...billingSections.map(([path, title, section]) => ({
        path,
        title,
        data: { section },
        loadComponent: () => import('../billing/admin.page').then((p) => p.BillingAdminPage),
      })),
      { path: 'consommation-api', redirectTo: 'consommation', pathMatch: 'full' },
      ...plannedRoutes(adminNavigation),
    ],
  },
];
