import type { BillingFeature, CommercialModule, PlanCode, QuotaCode } from '@prospection/shared';
import { osrmOrigin } from '../routes/osrm.provider.js';
import type { EntityManager } from 'typeorm';

export const planCodes = ['DECOUVERTE', 'STARTER', 'PRO', 'BUSINESS'] as const;
export const futureSeat = {
  code: 'BUSINESS_SEAT',
  monthlyAmount: 1900,
  currency: 'EUR',
  available: false,
} as const;
export const quotas: QuotaCode[] = [
  'USERS',
  'SEARCH_DAY',
  'PROSPECT_MONTH',
  'PROSPECT_TOTAL',
  'EXPORT_MONTH',
  'AI_MONTH',
  'ROUTES_MONTH',
  'RADAR_ACTIVE',
];

const entries: [BillingFeature, string, string, PlanCode, boolean][] = [
  [
    'SEARCH',
    'Recherche',
    'Rechercher des établissements et consulter leurs fiches publiques.',
    'DECOUVERTE',
    true,
  ],
  [
    'ADVANCED_SEARCH',
    'Carte et filtres avancés',
    'Rechercher sur plusieurs communes, par rayon ou polygone.',
    'STARTER',
    true,
  ],
  [
    'EXPORT',
    'Export Excel et CSV',
    'Télécharger les établissements éligibles.',
    'DECOUVERTE',
    true,
  ],
  [
    'CRM',
    'CRM et listes',
    'Organiser les prospects, contacts, notes et opportunités.',
    'STARTER',
    true,
  ],
  [
    'IMPORT',
    'Import Excel et CSV',
    'Rapprocher et ranger vos fichiers de prospection.',
    'STARTER',
    true,
  ],
  ['PHONING', 'Phoning', 'Préparer les appels et enregistrer leurs résultats.', 'STARTER', true],
  [
    'CALENDAR',
    'Calendrier et relances',
    'Planifier les visites, les rendez-vous et les relances.',
    'STARTER',
    true,
  ],
  ['GPS', 'Navigation GPS', 'Ouvrir une adresse dans un service de navigation.', 'STARTER', true],
  ['AI', 'Copilote IA', 'Préparer les échanges commerciaux.', 'PRO', false],
  ['ROUTES', 'Tournées optimisées', 'Préparer des itinéraires de prospection.', 'PRO', false],
  ['RADAR', 'Radar entreprises', 'Suivre les nouvelles entreprises dans une zone.', 'PRO', false],
  ['SCORING', 'Scoring des prospects', 'Aider à prioriser les prospects.', 'PRO', false],
  ['ANALYTICS', 'Statistiques avancées', 'Analyser les résultats commerciaux.', 'PRO', false],
  [
    'PRIORITY_SUPPORT',
    'Support prioritaire',
    'Accéder à une file d’assistance prioritaire.',
    'PRO',
    false,
  ],
  ['TEAM', 'Gestion d’équipe', 'Inviter et gérer les collaborateurs.', 'BUSINESS', false],
  [
    'ASSIGNMENT',
    'Attribution des prospects',
    'Attribuer les prospects de l’organisation.',
    'BUSINESS',
    true,
  ],
  [
    'SHARED_TERRITORIES',
    'Secteurs partagés',
    'Partager les secteurs dans une organisation.',
    'BUSINESS',
    false,
  ],
  [
    'MANAGER_DASHBOARD',
    'Tableau de bord manager',
    'Suivre l’activité des collaborateurs.',
    'BUSINESS',
    false,
  ],
];
export const featureCodes = entries.map(([code]) => code);
export const launchFeatures: readonly BillingFeature[] = ['SEARCH', 'ADVANCED_SEARCH', 'EXPORT'];
export const launchMode = () =>
  !(process.env.NODE_ENV === 'test' && process.env.BILLING_TEST_LEGACY === 'true');

export async function effectiveModules(
  tx: EntityManager,
  org?: string,
  activeSubscription?: string | null,
): Promise<CommercialModule[]> {
  const modules = commercialModules();
  if (!launchMode()) return modules;
  const keys = org
    ? ['launch_modules', 'launch_pilot:' + org, 'launch_legacy:' + org]
    : ['launch_modules'];
  const rows = await tx.query<{ key: string; value: string }[]>(
    'SELECT key,value FROM billing_settings WHERE key=ANY($1::text[])',
    [keys],
  );
  const setting = (key: string) =>
    new Set((rows.find((r) => r.key === key)?.value ?? '').split(','));
  const published = setting(keys[0]);
  const pilot = setting(keys[1] ?? '');
  const grandfathered =
    !!activeSubscription && rows.some((r) => r.key === keys[2] && r.value === activeSubscription);
  return modules.map((module) => {
    const publicModule = launchFeatures.includes(module.code) || published.has(module.code);
    const visible = publicModule || pilot.has(module.code) || grandfathered;
    return {
      ...module,
      visible,
      audience: publicModule ? 'PUBLIC' : module.state === 'AVAILABLE' ? 'PILOT' : 'DEVELOPMENT',
      state: visible ? module.state : 'DISABLED',
    };
  });
}
export function commercialModules(): CommercialModule[] {
  const disabled = new Set(
    (process.env.BILLING_DISABLED_MODULES ?? '').split(',').map((code) => code.trim()),
  );
  return entries.map(([code, label, description, minimum, available]) => ({
    code,
    label,
    description,
    minimum,
    state: disabled.has(code)
      ? 'DISABLED'
      : available || (code === 'ROUTES' && osrmOrigin())
        ? 'AVAILABLE'
        : 'FUTURE',
  }));
}
