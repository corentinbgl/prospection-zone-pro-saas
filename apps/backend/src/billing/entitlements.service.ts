import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BillingFeature,
  BillingInterval,
  PublishedPlan,
  QuotaCode,
  SubscriptionStatus,
} from '@prospection/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { Catalog } from './catalog.service.js';
import { commercialModules, effectiveModules } from './modules.js';

export interface SubscriptionRow {
  versionId: string;
  priceId: string | null;
  source: 'FREE' | 'STRIPE';
  status: Exclude<SubscriptionStatus, 'GIFT'>;
  startsAt: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
  trialEnd: Date | null;
  graceUntil: Date | null;
  endsAt: Date | null;
  usageAnchor: Date | null;
  cancelScheduled: boolean;
  hasPaid: boolean;
  currentPaid: boolean;
  stripeCustomer: string | null;
  stripeSubscription: string | null;
  stripeStatus: string | null;
  interval: BillingInterval | null;
  amount: number;
  now: Date;
  recovery: boolean;
  organizationStatus: string;
}
export interface EffectiveAccess {
  subscription: SubscriptionRow;
  plan: PublishedPlan;
  features: BillingFeature[];
  modules: Awaited<ReturnType<typeof effectiveModules>>;
  status: SubscriptionStatus;
  source: 'FREE' | 'STRIPE' | 'GIFT';
  grantEnd: Date | null;
  grantStart: Date | null;
  credits: Partial<Record<QuotaCode, number>>;
}
export const subscriptionFields = `s.version_id AS "versionId",s.price_id AS "priceId",s.source,s.status,
 s.starts_at AS "startsAt",s.period_start AS "periodStart",s.period_end AS "periodEnd",s.trial_end AS "trialEnd",
 s.grace_until AS "graceUntil",s.ends_at AS "endsAt",s.usage_anchor AS "usageAnchor",
 s.cancel_scheduled AS "cancelScheduled",s.has_paid AS "hasPaid",s.current_paid AS "currentPaid",
 s.stripe_customer AS "stripeCustomer",s.stripe_subscription AS "stripeSubscription",s.stripe_status AS "stripeStatus",
 pp.interval,coalesce(pp.amount,0) AS amount,transaction_timestamp() AS now,o.status AS "organizationStatus",
 s.has_paid OR EXISTS(SELECT 1 FROM prospects c WHERE c.organization_id=s.organization_id) AS recovery`;

@Injectable()
export class Entitlements {
  constructor(
    readonly database: DataSource,
    private readonly catalog: Catalog,
  ) {}
  lock(tx: EntityManager, org: string) {
    return tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 55))', [org]);
  }
  async subscription(tx: EntityManager, org: string) {
    const [subscription] = await tx.query<SubscriptionRow[]>(
      `SELECT ${subscriptionFields} FROM subscriptions s JOIN organizations o ON o.id=s.organization_id
       LEFT JOIN plan_prices pp ON pp.id=s.price_id WHERE s.organization_id=$1`,
      [org],
    );
    if (!subscription) throw new NotFoundException('Abonnement introuvable.');
    return subscription;
  }
  async effective(tx: EntityManager, org: string): Promise<EffectiveAccess> {
    const s = await this.subscription(tx, org);
    const future = (date: Date | null) => date !== null && date > s.now;
    const suspended = s.status === 'SUSPENDED' || s.organizationStatus !== 'ACTIVE';
    const eligible =
      s.source === 'STRIPE' &&
      ((s.status === 'TRIAL' && future(s.trialEnd)) ||
        (s.currentPaid &&
          ((['ACTIVE', 'CANCEL_SCHEDULED'].includes(s.status) && future(s.periodEnd)) ||
            (s.status === 'PAST_DUE' && future(s.graceUntil)))));
    const grants = suspended
      ? []
      : await tx.query<
          {
            versionId: string | null;
            startsAt: Date;
            endsAt: Date | null;
            creditCode: QuotaCode | null;
            amount: number | null;
          }[]
        >(
          `SELECT g.version_id AS "versionId",g.starts_at AS "startsAt",g.ends_at AS "endsAt",g.credit_code AS "creditCode",g.credit_amount AS amount
       FROM entitlement_grants g LEFT JOIN plan_versions v ON v.id=g.version_id LEFT JOIN plans p ON p.id=v.plan_id
       WHERE g.organization_id=$1 AND g.revoked_at IS NULL AND g.starts_at<=now() AND (g.ends_at IS NULL OR g.ends_at>now())
       ORDER BY p.display_order DESC NULLS LAST,g.starts_at DESC,g.id`,
          [org],
        );
    const grant =
      !eligible &&
      !['PENDING', 'PAST_DUE', 'TRIAL', 'ACTIVE', 'CANCEL_SCHEDULED'].includes(s.status)
        ? grants.find((item) => item.versionId)
        : undefined;
    const version =
      eligible && !suspended
        ? s.versionId
        : (grant?.versionId ??
          (s.source === 'FREE' ? s.versionId : await this.catalog.freeVersion(tx)));
    const plan = await this.catalog.version(tx, version);
    const credits: EffectiveAccess['credits'] = {};
    for (const { creditCode, amount } of grants)
      if (creditCode && amount) credits[creditCode] = (credits[creditCode] ?? 0) + amount;
    const modules = await effectiveModules(
      tx,
      org,
      eligible && s.stripeSubscription ? s.stripeSubscription + ':' + s.versionId : null,
    );
    return {
      subscription: s,
      plan,
      grantEnd: grant?.endsAt ?? null,
      grantStart: grant?.startsAt ?? null,
      credits,
      modules,
      status: suspended
        ? 'SUSPENDED'
        : grant
          ? 'GIFT'
          : ['ACTIVE', 'CANCEL_SCHEDULED', 'TRIAL'].includes(s.status) && !eligible
            ? 'EXPIRED'
            : s.status,
      source: grant ? 'GIFT' : eligible ? 'STRIPE' : 'FREE',
      features: suspended
        ? []
        : plan.features.filter((feature) =>
            modules.some((module) => module.code === feature && module.state === 'AVAILABLE'),
          ),
    };
  }
  require(access: EffectiveAccess, feature: BillingFeature) {
    if (access.features.includes(feature)) return;
    const module = (access.modules ?? commercialModules()).find((item) => item.code === feature);
    const message =
      module?.state === 'FUTURE'
        ? 'Cette fonctionnalité est prévue pour une prochaine phase.'
        : module?.state === 'DISABLED'
          ? 'Cette fonctionnalité est temporairement indisponible.'
          : 'Cette fonctionnalité requiert une offre supérieure.';
    throw new ForbiddenException({
      message,
      code: 'ENTITLEMENT_REQUIRED',
      feature,
      minimum: module?.minimum,
    });
  }
  async authorize(org: string, feature: BillingFeature, tx = this.database.manager) {
    const access = await this.effective(tx, org);
    this.require(access, feature);
    return access;
  }
}
