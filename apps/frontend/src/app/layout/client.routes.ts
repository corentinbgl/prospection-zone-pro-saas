import type { Routes } from '@angular/router';
import { authenticatedGuard } from '../access.guards';
import { commercialGuard } from '../billing/billing-access';
import { clientNavigation, plannedRoutes } from './navigation';
import { ClientLayout } from './workspace.layout';

export const clientRoutes: Routes = [
  {
    path: '',
    component: ClientLayout,
    canActivateChild: [authenticatedGuard, commercialGuard],
    children: [
      {
        path: 'support',
        title: 'Support',
        loadComponent: () => import('../support/support.page').then((p) => p.SupportPage),
      },
      {
        path: 'historique',
        title: 'Historique des recherches',
        loadComponent: () => import('../search/history.page').then((p) => p.SearchHistoryPage),
      },
      {
        path: 'exports',
        title: 'Exports',
        data: { exports: true },
        loadComponent: () => import('../search/history.page').then((p) => p.SearchHistoryPage),
      },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'abonnement',
        title: 'Mon abonnement',
        loadComponent: () => import('../billing/subscription.page').then((p) => p.SubscriptionPage),
      },
      {
        path: 'fonctionnalite',
        title: 'Offres et droits',
        loadComponent: () => import('../billing/locked.page').then((p) => p.LockedPage),
      },
      {
        path: 'prospects',
        title: 'Mes prospects',
        loadComponent: () => import('../crm/prospects-page').then((page) => page.ProspectsPage),
      },
      {
        path: 'prospects/:id',
        title: 'Fiche prospect',
        loadComponent: () => import('../crm/prospect-detail').then((page) => page.ProspectDetail),
      },
      {
        path: 'listes',
        title: 'Listes de prospects',
        loadComponent: () => import('../crm/lists-page').then((page) => page.ListsPage),
      },
      {
        path: 'import',
        title: 'Importer des prospects',
        loadComponent: () => import('../crm/import-page').then((page) => page.ImportPage),
      },
      {
        path: 'tournees',
        title: 'Mes tournées',
        loadComponent: () => import('../routes/routes-page').then((p) => p.RoutesPage),
      },
      {
        path: 'phoning',
        title: 'Phoning',
        loadComponent: () => import('../crm/phoning-page').then((page) => page.PhoningPage),
      },
      {
        path: 'calendrier',
        title: 'Calendrier commercial',
        loadComponent: () => import('../crm/calendar-page').then((page) => page.CalendarPage),
      },
      {
        path: 'relances',
        title: 'Relances',
        data: { reminders: true },
        loadComponent: () => import('../crm/calendar-page').then((page) => page.CalendarPage),
      },
      {
        path: 'recherche',
        title: 'Recherche d’entreprises',
        loadComponent: () =>
          import('../search/search-page').then((page) => page.BusinessSearchPage),
      },
      {
        path: 'carte',
        title: 'Carte de prospection',
        data: { map: true },
        loadComponent: () =>
          import('../search/search-page').then((page) => page.BusinessSearchPage),
      },
      {
        path: 'entreprises/:identifier',
        title: 'Fiche entreprise',
        loadComponent: () =>
          import('../search/business-detail').then((page) => page.BusinessDetail),
      },
      {
        path: 'dashboard',
        title: 'Tableau de bord',
        loadComponent: () => import('../account.pages').then((pages) => pages.DashboardPage),
      },
      {
        path: 'profil',
        title: 'Mon profil',
        loadComponent: () => import('../account.pages').then((pages) => pages.ProfilePage),
      },
      {
        path: 'parametres',
        title: 'Paramètres du compte',
        loadComponent: () => import('../account.pages').then((pages) => pages.SettingsPage),
      },
      ...plannedRoutes(clientNavigation),
    ],
  },
];
