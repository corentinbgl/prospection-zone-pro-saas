import type { Routes } from '@angular/router';
import type { IconName } from '../design/primitives';

export interface NavigationItem {
  path: string;
  label: string;
  icon: IconName;
  planned?: string;
}
export interface NavigationGroup {
  title: string;
  items: readonly NavigationItem[];
}

export const clientNavigation: readonly NavigationGroup[] = [
  {
    title: 'Général',
    items: [
      {
        path: 'dashboard',
        label: 'Tableau de bord',
        icon: 'layout-dashboard',
      },
    ],
  },
  {
    title: 'Prospection',
    items: [
      {
        path: 'recherche',
        label: 'Rechercher',
        icon: 'search',
      },
      {
        path: 'carte',
        label: 'Carte',
        icon: 'map',
      },
      { path: 'historique', label: 'Historique des recherches', icon: 'search' },
      { path: 'exports', label: 'Exports', icon: 'search' },
      {
        path: 'prospects',
        label: 'Mes prospects',
        icon: 'users',
      },
    ],
  },
  {
    title: 'Activité commerciale',
    items: [
      {
        path: 'phoning',
        label: 'Phoning',
        icon: 'phone',
      },
      {
        path: 'calendrier',
        label: 'Calendrier',
        icon: 'calendar-days',
      },
      {
        path: 'relances',
        label: 'Relances',
        icon: 'bell',
      },
    ],
  },
  {
    title: 'Terrain',
    items: [
      {
        path: 'tournees',
        label: 'Mes tournées',
        icon: 'route',
      },
    ],
  },
  {
    title: 'Intelligence commerciale',
    items: [
      {
        path: 'radar',
        label: 'Radar entreprises',
        icon: 'radar',
        planned: 'Repérer les nouvelles entreprises dans les zones suivies.',
      },
      {
        path: 'copilote',
        label: 'Copilote IA',
        icon: 'sparkles',
        planned: 'Préparer ses recherches et ses échanges grâce à une assistance commerciale.',
      },
      {
        path: 'statistiques',
        label: 'Statistiques',
        icon: 'chart-no-axes-column',
        planned: 'Consulter les indicateurs issus de son activité réelle.',
      },
    ],
  },
  {
    title: 'Organisation',
    items: [
      {
        path: 'equipe',
        label: 'Mon équipe',
        icon: 'users',
        planned: 'Inviter des collaborateurs et gérer leurs accès à l’organisation.',
      },
    ],
  },
  {
    title: 'Compte',
    items: [
      {
        path: 'abonnement',
        label: 'Mon abonnement',
        icon: 'credit-card',
      },
      {
        path: 'profil',
        label: 'Mon profil',
        icon: 'user-round',
      },
      {
        path: 'parametres',
        label: 'Paramètres',
        icon: 'settings',
      },
      {
        path: 'support',
        label: 'Support',
        icon: 'life-buoy',
      },
    ],
  },
];
export const adminNavigation: readonly NavigationGroup[] = [
  {
    title: 'Administration',
    items: [
      {
        path: 'dashboard',
        label: 'Tableau de bord',
        icon: 'layout-dashboard',
      },
      {
        path: 'utilisateurs',
        label: 'Utilisateurs',
        icon: 'user-round',
      },
      {
        path: 'organisations',
        label: 'Organisations',
        icon: 'building-2',
      },
      { path: 'offres', label: 'Offres', icon: 'credit-card' },
      {
        path: 'abonnements',
        label: 'Abonnements',
        icon: 'credit-card',
      },
      {
        path: 'paiements',
        label: 'Paiements',
        icon: 'credit-card',
      },
      { path: 'promotions', label: 'Promotions', icon: 'credit-card' },
    ],
  },
  {
    title: 'Exploitation',
    items: [
      {
        path: 'consommation',
        label: 'Consommation',
        icon: 'activity',
      },
      {
        path: 'consommation-ia',
        label: 'Consommation IA',
        icon: 'sparkles',
        planned: 'Suivre la consommation des services IA.',
      },
      {
        path: 'support',
        label: 'Support',
        icon: 'life-buoy',
      },
      {
        path: 'journaux',
        label: 'Journaux',
        icon: 'scroll-text',
      },
      {
        path: 'configuration',
        label: 'Configuration',
        icon: 'settings',
      },
      { path: 'tournees', label: 'Tournées · Indicateurs', icon: 'route' },
      { path: 'modules', label: 'Disponibilité des modules', icon: 'settings' },
    ],
  },
];

export function plannedRoutes(groups: readonly NavigationGroup[]): Routes {
  return groups.flatMap(({ items }) =>
    items
      .filter((item) => item.planned)
      .map((item) => ({
        path: item.path,
        title: item.label,
        data: { item },
        loadComponent: () => import('./coming-soon.page').then((pages) => pages.ComingSoonPage),
      })),
  );
}
