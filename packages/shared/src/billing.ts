export type PlanCode = 'DECOUVERTE' | 'STARTER' | 'PRO' | 'BUSINESS';
export type BillingInterval = 'MONTH' | 'YEAR';
export type BillingFeature =
  | 'SEARCH'
  | 'ADVANCED_SEARCH'
  | 'EXPORT'
  | 'CRM'
  | 'IMPORT'
  | 'PHONING'
  | 'CALENDAR'
  | 'GPS'
  | 'AI'
  | 'ROUTES'
  | 'RADAR'
  | 'SCORING'
  | 'ANALYTICS'
  | 'TEAM'
  | 'ASSIGNMENT'
  | 'SHARED_TERRITORIES'
  | 'MANAGER_DASHBOARD'
  | 'PRIORITY_SUPPORT';
export type QuotaCode =
  | 'USERS'
  | 'SEARCH_DAY'
  | 'PROSPECT_MONTH'
  | 'PROSPECT_TOTAL'
  | 'EXPORT_MONTH'
  | 'AI_MONTH'
  | 'ROUTES_MONTH'
  | 'RADAR_ACTIVE';
export interface CommercialModule {
  code: BillingFeature;
  label: string;
  description: string;
  state: 'AVAILABLE' | 'DISABLED' | 'FUTURE';
  audience?: 'PUBLIC' | 'PILOT' | 'DEVELOPMENT';
  visible?: boolean;
  minimum: PlanCode;
}
export interface PublishedPlan {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  version: number;
  features: BillingFeature[];
  limits: Partial<Record<QuotaCode, number>>;
  prices: { interval: BillingInterval; amount: number; currency: 'EUR' }[];
}
export interface BillingCatalog {
  plans: PublishedPlan[];
  modules: CommercialModule[];
  supportEmail?: string;
}
export type SubscriptionStatus =
  | 'FREE'
  | 'GIFT'
  | 'TRIAL'
  | 'ACTIVE'
  | 'PENDING'
  | 'PAST_DUE'
  | 'CANCEL_SCHEDULED'
  | 'EXPIRED'
  | 'SUSPENDED';
export interface QuotaView {
  code: QuotaCode;
  limit: number | null;
  used: number;
  remaining: number | null;
  renewsAt: string | null;
}
export interface BillingAccount {
  organizationId: string;
  plan: PublishedPlan;
  features: BillingFeature[];
  modules: CommercialModule[];
  status: SubscriptionStatus;
  source: 'FREE' | 'GIFT' | 'STRIPE';
  owner: boolean;
  stripeConfigured: boolean;
  linkedToStripe: boolean;
  period: BillingInterval | null;
  amount: number;
  startsAt: string;
  endsAt: string | null;
  nextBillingAt: string | null;
  cancelScheduled: boolean;
  recovery: boolean;
  usage: QuotaView[];
}
export interface BillingInvoice {
  id: string;
  number: string | null;
  status: string;
  amount: number;
  currency: string;
  issuedAt: string;
  paid: number;
  refunded: number;
}
