import type { IconName } from '../design/primitives';
import type { BillingFeature } from '@prospection/shared';
import { legalContent } from './legal-content';

export const features: readonly {
  code: BillingFeature;
  icon: IconName;
  title: string;
  description: string;
}[] = [
  {
    code: 'ADVANCED_SEARCH',
    icon: 'search',
    title: 'Recherche géographique',
    description: 'Cibler des entreprises par secteur, distance et zone de prospection.',
  },
  {
    code: 'ADVANCED_SEARCH',
    icon: 'map',
    title: 'Cartographie',
    description: 'Visualiser les établissements géolocalisés, tracer un rayon ou un polygone.',
  },
  {
    code: 'SEARCH',
    icon: 'building-2',
    title: 'Fiches entreprises',
    description: 'Retrouver les informations publiques essentielles sur une entreprise.',
  },
  {
    code: 'CRM',
    icon: 'users',
    title: 'CRM',
    description: 'Organiser ses prospects et retrouver l’historique des échanges.',
  },
  {
    code: 'PHONING',
    icon: 'phone',
    title: 'Phoning',
    description: 'Préparer ses appels et consigner les échanges commerciaux.',
  },
  {
    code: 'CALENDAR',
    icon: 'calendar-days',
    title: 'Calendrier',
    description: 'Planifier ses rendez-vous et visualiser son activité.',
  },
  {
    code: 'CALENDAR',
    icon: 'bell',
    title: 'Relances',
    description: 'Retrouver les actions à reprendre et suivre les réponses.',
  },
  {
    code: 'ROUTES',
    icon: 'route',
    title: 'Tournées',
    description: 'Regrouper les visites et construire un itinéraire par secteur.',
  },
  {
    code: 'RADAR',
    icon: 'radar',
    title: 'Radar entreprises',
    description: 'Repérer les nouvelles entreprises dans les zones suivies.',
  },
  {
    code: 'AI',
    icon: 'sparkles',
    title: 'Copilote IA',
    description: 'Préparer des recherches et des échanges avec une assistance commerciale.',
  },
  {
    code: 'TEAM',
    icon: 'users',
    title: 'Gestion d’équipe',
    description: 'Inviter des collaborateurs et organiser les accès.',
  },
  {
    code: 'IMPORT',
    icon: 'users',
    title: 'Import Excel et CSV',
    description: 'Rapprocher vos fichiers et les ranger dans une liste.',
  },
  {
    code: 'EXPORT',
    icon: 'users',
    title: 'Export Excel et CSV',
    description: 'Télécharger les établissements éligibles dans un tableur.',
  },
];
export const solutions = [
  {
    title: 'Commerciaux terrain',
    description: 'Repérer les entreprises à visiter dans un secteur.',
  },
  {
    title: 'Agences commerciales',
    description: 'Préparer un fichier d’entreprises pour chaque zone de prospection.',
  },
  {
    title: 'Agences web',
    description:
      'Identifier les entreprises locales pertinentes et structurer les prises de contact.',
  },
  {
    title: 'Télécommunications',
    description: 'Préparer une campagne dédiée à une zone commerciale.',
  },
  {
    title: 'Énergie',
    description: 'Identifier les établissements des secteurs visés dans votre zone.',
  },
  {
    title: 'Assurance professionnelle',
    description: 'Rechercher des professionnels par activité et par territoire.',
  },
  {
    title: 'Services B2B',
    description: 'Filtrer les entreprises à contacter et télécharger un fichier de secteur.',
  },
];

export const questions = [
  {
    question: 'Que puis-je utiliser aujourd’hui ?',
    answer:
      'Vous pouvez créer un compte, vérifier votre adresse, accéder à un espace et gérer votre organisation, votre profil et vos sessions.',
  },
  {
    question: 'La recherche géographique est-elle disponible ?',
    answer:
      'La recherche par commune est disponible dès Découverte. Les formules payantes ajoutent plusieurs communes, le rayon, le polygone et les filtres avancés.',
  },
  {
    question: 'Puis-je acheter un abonnement ?',
    answer:
      'Découverte est gratuite. Starter et Pro sont présentés avec leurs tarifs mensuels et annuels. Le paiement de cette instance est en mode test.',
  },
  {
    question: 'À qui s’adresse Prospection Zone Pro ?',
    answer:
      'Le produit est conçu pour les commerciaux terrain, les indépendants, les TPE, les PME et les équipes commerciales B2B.',
  },
];

export interface InformationPage {
  title: string;
  description: string;
  sections: readonly { title: string; text: string }[];
  draft?: boolean;
  link?: { path: string; label: string };
}

export const information = {
  'a-propos': {
    title: 'À propos de Prospection Zone Pro',
    description:
      'Une plateforme de prospection commerciale B2B pensée pour les équipes de terrain.',
    sections: [
      {
        title: 'Notre objectif',
        text: 'Rapprocher le ciblage géographique, le suivi commercial et les déplacements dans un même espace.',
      },
      {
        title: 'Le produit aujourd’hui',
        text: 'Le compte, les organisations, la recherche d’entreprises et le suivi commercial sont disponibles.',
      },
    ],
    link: { path: '/fonctionnalites', label: 'Explorer le produit' },
  },
  contact: {
    title: 'Contact',
    description: 'Le canal de contact est en préparation.',
    sections: [
      {
        title: 'Disponibilité',
        text: 'Le service de contact sera ouvert à une prochaine étape du projet.',
      },
    ],
    link: { path: '/aide', label: 'Consulter l’aide' },
  },
  aide: {
    title: 'Aide',
    description: 'Accéder à son compte et débuter avec son organisation.',
    sections: [
      {
        title: 'Vérifier mon adresse',
        text: 'Ouvrez le message de vérification reçu après l’inscription. Vous pouvez demander un nouveau lien depuis la page de connexion.',
      },
      {
        title: 'Retrouver mon accès',
        text: 'Utilisez le parcours Mot de passe oublié pour demander un lien de réinitialisation.',
      },
      {
        title: 'Changer d’organisation',
        text: 'Le sélecteur apparaît dans la barre supérieure lorsque votre compte est rattaché à plusieurs organisations.',
      },
    ],
    link: { path: '/connexion', label: 'Accéder à mon compte' },
  },
  ...legalContent,
} satisfies Record<string, InformationPage>;
