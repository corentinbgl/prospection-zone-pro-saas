import type { Routes } from '@angular/router';
import { information, type InformationPage } from './content';
import { PublicLayout } from '../layout/public.layout';

const credentials = () => import('../public.pages').then((pages) => pages.CredentialsPage);
const recovery = () => import('../public.pages').then((pages) => pages.RecoveryPage);
const status = () => import('../status.page').then((pages) => pages.StatusPage);
const infos = Object.entries(information).map(([path, value]) => {
  const page: InformationPage = value;
  return {
    path,
    title: page.title,
    data: { page, description: page.description, noindex: page.draft === true },
    loadComponent: () => import('./marketing.pages').then((pages) => pages.Information),
  };
});

export const publicRoutes: Routes = [
  {
    path: '',
    component: PublicLayout,
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Prospection Zone Pro',
        data: {
          description:
            'Prospectez mieux et préparez vos déplacements avec Prospection Zone Pro, plateforme B2B en développement.',
        },
        loadComponent: () => import('./marketing.pages').then((pages) => pages.HomePage),
      },
      {
        path: 'fonctionnalites',
        title: 'Fonctionnalités',
        data: {
          description:
            'Découvrez les modules disponibles et les outils de prospection en préparation.',
        },
        loadComponent: () => import('./marketing.pages').then((pages) => pages.FeaturesPage),
      },
      {
        path: 'solutions',
        title: 'Solutions',
        data: {
          description: 'Cas d’usage envisagés pour les commerciaux terrain et les services B2B.',
        },
        loadComponent: () => import('./marketing.pages').then((pages) => pages.SolutionsPage),
      },
      {
        path: 'tarifs',
        title: 'Tarifs',
        data: {
          description:
            'Comparez les quatre formules de prospection provisoires, au mois ou à l’année.',
        },
        loadComponent: () => import('./pricing.page').then((pages) => pages.PricingPage),
      },
      {
        path: 'demonstration',
        title: 'Démonstration',
        data: { description: 'Maquette du parcours de prospection et de préparation de tournée.' },
        loadComponent: () => import('./marketing.pages').then((pages) => pages.DemonstrationPage),
      },
      ...infos,
      {
        path: 'etat',
        title: 'État du service',
        data: { noindex: true },
        loadComponent: () => import('../app').then((pages) => pages.App),
      },
      {
        path: 'connexion',
        title: 'Se connecter',
        data: { noindex: true },
        loadComponent: credentials,
      },
      {
        path: 'inscription',
        title: 'Créer un compte',
        data: { noindex: true, register: true },
        loadComponent: credentials,
      },
      {
        path: 'verification-email',
        title: 'Vérifier mon email',
        data: { noindex: true, mode: 'verify' },
        loadComponent: recovery,
      },
      {
        path: 'mot-de-passe-oublie',
        title: 'Mot de passe oublié',
        data: { noindex: true, mode: 'forgot' },
        loadComponent: recovery,
      },
      {
        path: 'reinitialisation-mot-de-passe',
        title: 'Nouveau mot de passe',
        data: { noindex: true, mode: 'reset' },
        loadComponent: recovery,
      },
      {
        path: '403',
        title: 'Accès refusé',
        loadComponent: status,
        data: {
          noindex: true,
          title: 'Accès refusé',
          message: 'Votre compte ne dispose pas des droits requis.',
        },
      },
      {
        path: '**',
        title: 'Page introuvable',
        loadComponent: status,
        data: {
          noindex: true,
          title: 'Page introuvable',
          message: 'Vérifiez l’adresse ou revenez à l’accueil.',
        },
      },
    ],
  },
];
