import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type Stripe from 'stripe';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { CancelChange, CheckoutChoice, OfferChoice } from './billing.dto.js';
import { auditBilling } from './billing-audit.js';
import { Catalog } from './catalog.service.js';
import { Entitlements } from './entitlements.service.js';
import { StripeGateway } from './stripe-gateway.js';
import { StripeLock } from './stripe-lock.js';

const seconds = (date: Date) => Math.floor(+date / 1000);
const asDate = (timestamp: number) => new Date(timestamp * 1000);
export const stripeId = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : value?.id;

interface PendingCheckout {
  id: string;
  priceId: string;
  session: string | null;
  expiresAt: Date;
  promotionId: string | null;
}
interface Quote {
  quoteId: string;
  priceId: string;
  previousPrice: string;
  effectiveAt: Date;
  at: number;
  amount: number;
  due: number;
  deferred: boolean;
  expiresAt: Date;
  appliedAt: Date | null;
  stripePrice: string;
  interval: 'MONTH' | 'YEAR';
}
@Injectable()
export class StripeCheckout {
  constructor(
    private readonly rights: Entitlements,
    private readonly catalog: Catalog,
    private readonly gateway: StripeGateway,
    private readonly locks: StripeLock,
  ) {}
  private get db() {
    return this.rights.database.manager;
  }
  private stripe() {
    return this.gateway.client();
  }

  private async promotion(tx: EntityManager, org: string, planId: string, input: CheckoutChoice) {
    if (!input.promotion) return undefined;
    if (input.interval !== 'MONTH')
      throw new BadRequestException('Ce code s’applique à la facturation mensuelle.');
    const [promotion] = await tx.query<{ id: string; remote: string }[]>(
      `SELECT b.id,b.stripe_promotion AS remote FROM billing_promotions b WHERE b.code=$1 AND b.plan_id=$2
       AND b.active AND b.stripe_promotion IS NOT NULL AND (b.expires_at IS NULL OR b.expires_at>now())
       AND NOT EXISTS(SELECT 1 FROM billing_promotion_redemptions r WHERE r.promotion_id=b.id AND r.organization_id=$3)`,
      [input.promotion, planId, org],
    );
    if (!promotion) throw new BadRequestException('Code promotionnel indisponible.');
    return promotion;
  }
  async start(org: string, user: string, input: CheckoutChoice) {
    const stripe = this.stripe();
    return this.locks.run(org, async () => {
      const access = await this.rights.effective(this.db, org);
      const { subscription } = access;
      if (subscription.status === 'SUSPENDED' || subscription.organizationStatus !== 'ACTIVE')
        throw new ConflictException('La facturation de cette organisation est suspendue.');
      if (access.source === 'GIFT')
        throw new ConflictException(
          'L’accès offert doit arriver à son terme avant la souscription.',
        );
      const price = await this.catalog.price(this.db, input.code, input.interval);
      if (!price.stripePrice)
        throw new ServiceUnavailableException('Le tarif de test doit être synchronisé.');
      if (subscription.stripeCustomer) {
        const known = await stripe.subscriptions.list({
          customer: subscription.stripeCustomer,
          status: 'all',
          limit: 100,
        });
        if (
          known.has_more ||
          known.data.some((item) => !['canceled', 'incomplete_expired'].includes(item.status))
        )
          throw new ConflictException('Un abonnement existe déjà. Utilisez sa page de gestion.');
      }
      const promotion = await this.promotion(this.db, org, price.planId, input);
      const request = await this.rights.database.transaction(async (tx) => {
        await this.rights.lock(tx, org);
        const [current] = await tx.query<PendingCheckout[]>(
          `SELECT id,price_id AS "priceId",stripe_session AS session,expires_at AS "expiresAt",promotion_id AS "promotionId"
           FROM billing_checkout_requests WHERE organization_id=$1 AND expires_at>now()`,
          [org],
        );
        if (current) {
          if (current.priceId !== price.id || current.promotionId !== (promotion?.id ?? null))
            throw new ConflictException('Une autre session de paiement est encore ouverte.');
          return current;
        }
        const value = {
          id: randomUUID(),
          priceId: price.id,
          session: null,
          expiresAt: asDate(seconds(new Date()) + 45 * 60),
          promotionId: promotion?.id ?? null,
        };
        await tx.query(
          `INSERT INTO billing_checkout_requests(organization_id,id,price_id,expires_at,promotion_id)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id) DO UPDATE SET id=excluded.id,price_id=excluded.price_id,
          stripe_session=NULL,expires_at=excluded.expires_at,promotion_id=excluded.promotion_id`,
          [org, value.id, price.id, value.expiresAt, value.promotionId],
        );
        return value;
      });
      let customer = subscription.stripeCustomer;
      if (!customer) {
        const [company] = await this.db.query<{ name: string }[]>(
          'SELECT name FROM organizations WHERE id=$1',
          [org],
        );
        const saved = await stripe.customers.create(
          { name: company.name, metadata: { pz_organization: org } },
          { idempotencyKey: 'pz-customer-' + org },
        );
        if (saved.livemode)
          throw new ConflictException('Client Stripe hors environnement de test.');
        customer = saved.id;
        await this.db.query(
          'UPDATE subscriptions SET stripe_customer=$2 WHERE organization_id=$1',
          [org, customer],
        );
      }
      const metadata = {
        pz_organization: org,
        ...(promotion ? { pz_promotion: promotion.id } : {}),
      };
      const session = request.session
        ? await stripe.checkout.sessions.retrieve(request.session)
        : await stripe.checkout.sessions.create(
            {
              customer,
              mode: 'subscription',
              line_items: [{ price: price.stripePrice, quantity: 1 }],
              client_reference_id: org,
              metadata,
              subscription_data: { metadata },
              billing_address_collection: 'required',
              customer_update: { name: 'auto', address: 'auto' },
              tax_id_collection: { enabled: true },
              success_url: this.gateway.returnUrl + '?paiement=confirmation',
              cancel_url: this.gateway.returnUrl + '?paiement=retour',
              expires_at: seconds(request.expiresAt),
              discounts: promotion ? [{ promotion_code: promotion.remote }] : undefined,
            },
            { idempotencyKey: 'pz-checkout-' + request.id },
          );
      if (
        session.livemode ||
        stripeId(session.customer) !== customer ||
        !session.url ||
        session.status !== 'open'
      )
        throw new ConflictException(
          'La session de paiement est fermée ou en cours de confirmation.',
        );
      if (!request.session) {
        await this.db.query(
          'UPDATE billing_checkout_requests SET stripe_session=$3 WHERE organization_id=$1 AND id=$2',
          [org, request.id, session.id],
        );
        await auditBilling(this.db, org, user, 'CHECKOUT_STARTED', request.id, {
          code: price.code,
          interval: price.interval,
        });
      }
      return this.gateway.redirect(session.url, 'checkout.stripe.com');
    });
  }
  async portal(org: string) {
    const stripe = this.stripe();
    const s = await this.rights.subscription(this.db, org);
    if (!s.stripeCustomer) throw new NotFoundException('Compte de facturation indisponible.');
    const [setting] = await this.db.query<{ value: string }[]>(
      "SELECT value FROM billing_settings WHERE key='stripe_portal'",
    );
    if (!setting)
      throw new ServiceUnavailableException('Le portail de test doit être synchronisé.');
    const session = await stripe.billingPortal.sessions.create({
      customer: s.stripeCustomer,
      configuration: setting.value,
      return_url: this.gateway.returnUrl,
    });
    if (session.livemode) throw new ConflictException('Portail Stripe hors environnement de test.');
    return this.gateway.redirect(session.url, 'billing.stripe.com');
  }
  private async managed(org: string) {
    const local = await this.rights.subscription(this.db, org);
    if (!local.stripeSubscription || !local.stripeCustomer)
      throw new NotFoundException('Abonnement Stripe introuvable.');
    const remote = await this.stripe().subscriptions.retrieve(local.stripeSubscription, {
      expand: ['latest_invoice'],
    });
    if (
      remote.livemode ||
      stripeId(remote.customer) !== local.stripeCustomer ||
      remote.metadata.pz_organization !== org
    )
      throw new ConflictException('Abonnement Stripe incohérent.');
    if (!['active', 'trialing', 'past_due'].includes(remote.status))
      throw new ConflictException('Cet abonnement ne peut pas être modifié.');
    const item = remote.items.data[0];
    if (remote.items.data.length !== 1 || !item)
      throw new ConflictException('Composition de l’abonnement indisponible.');
    return { local, remote, item };
  }
  async quote(org: string, input: OfferChoice) {
    return this.locks.run(org, async () => {
      const { remote, item } = await this.managed(org);
      if (
        remote.status === 'past_due' ||
        remote.pending_update ||
        remote.schedule ||
        remote.cancel_at_period_end
      )
        throw new ConflictException(
          'Terminez l’opération de facturation actuelle avant de changer d’offre.',
        );
      const target = await this.catalog.price(this.db, input.code, input.interval);
      if (!target.stripePrice || target.stripePrice === item.price.id)
        throw new BadRequestException('Choisissez un tarif différent et synchronisé.');
      const [current] = await this.db.query<{ order: number }[]>(
        'SELECT p.display_order AS "order" FROM plan_prices x JOIN plans p ON p.id=x.plan_id WHERE x.stripe_price=$1',
        [item.price.id],
      );
      if (!current) throw new ConflictException('Tarif actuel non reconnu.');
      const deferred =
        target.order < current.order ||
        (target.order === current.order &&
          item.price.recurring?.interval === 'year' &&
          target.interval === 'MONTH');
      const at = seconds(new Date());
      const due = deferred
        ? 0
        : (
            await this.stripe().invoices.createPreview({
              subscription: remote.id,
              subscription_details: {
                items: [{ id: item.id, price: target.stripePrice, quantity: 1 }],
                proration_date: at,
                proration_behavior: 'always_invoice',
              },
            })
          ).amount_due;
      const quoteId = randomUUID(),
        effectiveAt = asDate(deferred ? item.current_period_end : at);
      await this.db.query(
        `INSERT INTO billing_change_quotes(organization_id,id,price_id,previous_price,effective_at,proration_at,due,deferred,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '10 minutes')`,
        [org, quoteId, target.id, item.price.id, effectiveAt, at, due, deferred],
      );
      return {
        quoteId,
        effectiveAt,
        due,
        amount: target.amount,
        interval: target.interval,
        deferred,
      };
    });
  }
  async confirm(org: string, user: string, id: string) {
    return this.locks.run(org, async () => {
      const stripe = this.stripe();
      const [q] = await this.db.query<Quote[]>(
        `SELECT q.id AS "quoteId",q.price_id AS "priceId",q.previous_price AS "previousPrice",
       q.effective_at AS "effectiveAt",q.proration_at AS at,q.due,q.deferred,q.expires_at AS "expiresAt",q.applied_at AS "appliedAt",
       p.stripe_price AS "stripePrice",p.interval,p.amount FROM billing_change_quotes q JOIN plan_prices p ON p.id=q.price_id
       WHERE q.organization_id=$1 AND q.id=$2`,
        [org, id],
      );
      if (!q) throw new NotFoundException('Estimation introuvable.');
      if (q.appliedAt) return { deferred: q.deferred, effectiveAt: q.effectiveAt };
      if (q.expiresAt <= new Date()) throw new BadRequestException('Cette estimation a expiré.');
      const { remote, item } = await this.managed(org);
      if (item.price.id !== q.previousPrice || remote.pending_update || remote.cancel_at_period_end)
        throw new ConflictException('L’abonnement a changé. Demandez une nouvelle estimation.');
      if (q.deferred) {
        const known = stripeId(remote.schedule);
        const schedule = known
          ? await stripe.subscriptionSchedules.retrieve(known)
          : await stripe.subscriptionSchedules.create(
              { from_subscription: remote.id },
              { idempotencyKey: 'pz-schedule-' + id },
            );
        if (
          !schedule.current_phase ||
          (schedule.metadata?.pz_quote && schedule.metadata.pz_quote !== id)
        )
          throw new ConflictException('Un changement est déjà programmé.');
        const phases: Stripe.SubscriptionScheduleUpdateParams.Phase[] = [
          {
            start_date: schedule.current_phase.start_date,
            end_date: item.current_period_end,
            items: [{ price: item.price.id, quantity: 1 }],
            proration_behavior: 'none',
          },
          {
            start_date: item.current_period_end,
            duration: { interval: q.interval === 'MONTH' ? 'month' : 'year', interval_count: 1 },
            items: [{ price: q.stripePrice, quantity: 1 }],
            proration_behavior: 'none',
          },
        ];
        await stripe.subscriptionSchedules.update(
          schedule.id,
          {
            phases,
            proration_behavior: 'none',
            end_behavior: 'release',
            metadata: { pz_quote: id },
          },
          { idempotencyKey: 'pz-schedule-phases-' + id },
        );
      } else {
        if (remote.schedule) throw new ConflictException('Un changement est déjà programmé.');
        const preview = await stripe.invoices.createPreview({
          subscription: remote.id,
          subscription_details: {
            items: [{ id: item.id, price: q.stripePrice, quantity: 1 }],
            proration_date: q.at,
            proration_behavior: 'always_invoice',
          },
        });
        if (preview.amount_due !== q.due)
          throw new ConflictException('Le montant a changé. Demandez une nouvelle estimation.');
        await stripe.subscriptions.update(
          remote.id,
          {
            items: [{ id: item.id, price: q.stripePrice, quantity: 1 }],
            proration_date: q.at,
            proration_behavior: 'always_invoice',
            payment_behavior: 'pending_if_incomplete',
          },
          { idempotencyKey: 'pz-change-' + id },
        );
      }
      await this.rights.database.transaction(async (tx) => {
        await tx.query(
          'UPDATE billing_change_quotes SET applied_at=now() WHERE organization_id=$1 AND id=$2',
          [org, id],
        );
        await auditBilling(tx, org, user, 'CHANGE_REQUESTED', id, {
          due: q.due,
          deferred: q.deferred,
        });
      });
      return { deferred: q.deferred, effectiveAt: q.effectiveAt };
    });
  }
  async cancel(org: string, user: string, input: CancelChange) {
    return this.locks.run(org, async () => {
      const { remote, item } = await this.managed(org);
      if (remote.schedule) throw new ConflictException('Un changement est déjà programmé.');
      if (remote.cancel_at_period_end !== input.cancel) {
        await this.stripe().subscriptions.update(
          remote.id,
          { cancel_at_period_end: input.cancel },
          { idempotencyKey: 'pz-cancel-' + randomUUID() },
        );
        await auditBilling(
          this.db,
          org,
          user,
          input.cancel ? 'CANCELLATION_REQUESTED' : 'CANCELLATION_REVERSED',
          remote.id,
        );
      }
      return {
        scheduled: input.cancel,
        endsAt: input.cancel ? asDate(item.current_period_end) : null,
      };
    });
  }
}
