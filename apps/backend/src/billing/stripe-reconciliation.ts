import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type Stripe from 'stripe';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { SubscriptionStatus } from '@prospection/shared';
import { Entitlements } from './entitlements.service.js';
import { StripeGateway } from './stripe-gateway.js';
import { StripeLock } from './stripe-lock.js';
import { Usage } from './usage.service.js';
import { auditBilling } from './billing-audit.js';
import { stripeId } from './stripe-checkout.js';

const managedEvents = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.pending_update_applied',
  'customer.subscription.pending_update_expired',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_action_required',
  'charge.refunded',
]);
const terminal = new Set(['canceled', 'incomplete_expired']);
const date = (n: number | null | undefined) => (typeof n === 'number' ? new Date(n * 1000) : null);
type PendingEvent = {
  id: string;
  type: string;
  customer: string;
  resource: string | null;
  token: string;
  attempts: number;
};
type RemotePrice = { id: string; versionId: string; amount: number };

@Injectable()
export class StripeReconciliation implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private tick = 0;
  private closed = false;
  private readonly logger = new Logger(StripeReconciliation.name);
  constructor(
    private readonly rights: Entitlements,
    private readonly gateway: StripeGateway,
    private readonly lock: StripeLock,
    private readonly usage: Usage,
  ) {}
  private get db() {
    return this.rights.database.manager;
  }
  onModuleInit() {
    if (!this.gateway.configured) return;
    this.timer = setInterval(() => this.kick(), 5000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    this.closed = true;
    clearInterval(this.timer);
    await this.pending;
  }
  kick() {
    if (this.closed || this.pending || !this.gateway.configured) return;
    this.pending = this.runBatch()
      .catch(() => this.logger.warn('La réconciliation Stripe de test sera reprise.'))
      .finally(() => {
        this.pending = undefined;
      });
  }
  async enqueue(event: Stripe.Event) {
    const object = event.data.object;
    const customer =
      'customer' in object
        ? stripeId(object.customer as string | { id: string } | null)
        : undefined;
    const useful = managedEvents.has(event.type) && !!customer;
    const resource =
      event.type === 'charge.refunded'
        ? stripeId(event.data.object.payment_intent)
        : 'id' in object
          ? String(object.id)
          : null;
    await this.db.query(
      `INSERT INTO stripe_webhook_events(id,type,customer,resource,status,processed_at)
       VALUES($1,$2,$3,$4,$5,CASE WHEN $5='IGNORED' THEN now() END) ON CONFLICT(id) DO NOTHING`,
      [event.id, event.type, customer ?? null, resource ?? null, useful ? 'PENDING' : 'IGNORED'],
    );
    this.kick();
  }
  private async runBatch() {
    for (let i = 0; i < 8 && !this.closed; i++) {
      const token = randomUUID();
      const [event] = await this.db.query<PendingEvent[]>(
        `WITH chosen AS (
        SELECT id FROM stripe_webhook_events WHERE status IN ('PENDING','RUNNING','FAILED')
        AND next_attempt_at<=now() AND attempts<12 ORDER BY next_attempt_at FOR UPDATE SKIP LOCKED LIMIT 1
      ), taken AS (UPDATE stripe_webhook_events e SET status='RUNNING',lease_token=$1,attempts=attempts+1,
        next_attempt_at=now()+interval '3 minutes' FROM chosen WHERE e.id=chosen.id
        RETURNING e.id,e.type,e.customer,e.resource,e.attempts,e.lease_token AS token) SELECT * FROM taken`,
        [token],
      );
      if (!event) break;
      try {
        const [owner] = await this.db.query<{ org: string }[]>(
          'SELECT organization_id AS org FROM subscriptions WHERE stripe_customer=$1',
          [event.customer],
        );
        if (owner) await this.sync(owner.org, null, event);
        await this.db.query(
          'UPDATE stripe_webhook_events SET status=$3,processed_at=now(),last_error=NULL,lease_token=NULL WHERE id=$1 AND lease_token=$2',
          [event.id, token, owner ? 'DONE' : 'IGNORED'],
        );
      } catch {
        await this.db.query(
          `UPDATE stripe_webhook_events SET status='FAILED',lease_token=NULL,last_error='Synchronisation à reprendre',
          next_attempt_at=now()+make_interval(secs=>$3) WHERE id=$1 AND lease_token=$2`,
          [event.id, token, Math.min(3600, 15 * 2 ** event.attempts)],
        );
      }
    }
    if (this.closed || Date.now() - this.tick < 60_000) return;
    this.tick = Date.now();
    const due = await this.db.query<
      { org: string }[]
    >(`SELECT organization_id AS org FROM subscriptions
      WHERE stripe_customer IS NOT NULL AND coalesce(synced_at,'epoch')<now()-interval '30 minutes'
      ORDER BY synced_at NULLS FIRST LIMIT 4`);
    for (const entry of due) {
      if (this.closed) return;
      await this.sync(entry.org, null).catch(() =>
        this.logger.warn('Une organisation Stripe attend une nouvelle synchronisation.'),
      );
    }
  }

  private async recurring(
    stripe: Stripe,
    item: Stripe.SubscriptionItem,
    remote: Stripe.Subscription,
    base: number,
  ) {
    let result = base;
    for (const reference of [...remote.discounts, ...item.discounts]) {
      if (typeof reference === 'string') continue;
      if (reference.end && reference.end * 1000 <= Date.now()) continue;
      const source = reference.source.coupon;
      if (!source) continue;
      const coupon = typeof source === 'string' ? await stripe.coupons.retrieve(source) : source;
      if (coupon.duration === 'once') continue;
      if (
        coupon.applies_to?.products.length &&
        !coupon.applies_to.products.includes(stripeId(item.price.product) ?? '')
      )
        continue;
      if (coupon.percent_off) result = Math.round((result * (100 - coupon.percent_off)) / 100);
      else if (coupon.currency === 'eur') result -= coupon.amount_off ?? 0;
    }
    return Math.max(0, result);
  }
  private async projectInvoice(
    tx: EntityManager,
    org: string,
    invoice: Stripe.Invoice,
    refunded: number | null,
  ) {
    const paid = Math.max(0, invoice.amount_paid - (invoice.amount_paid_off_stripe ?? 0));
    await tx.query(
      `INSERT INTO billing_invoices(id,organization_id,number,status,amount,paid,refunded,currency,issued_at)
      VALUES($1,$2,$3,$4,$5,$6,coalesce($7,0),$8,$9) ON CONFLICT(id) DO UPDATE SET number=excluded.number,
      status=excluded.status,amount=excluded.amount,paid=excluded.paid,refunded=coalesce($7,billing_invoices.refunded),synced_at=now()
      WHERE billing_invoices.organization_id=excluded.organization_id`,
      [
        invoice.id,
        org,
        invoice.number,
        invoice.status ?? 'unknown',
        invoice.total,
        paid,
        refunded === null ? null : Math.min(refunded, paid),
        invoice.currency.toUpperCase(),
        date(invoice.created),
      ],
    );
  }
  async sync(org: string, user: string | null, event?: PendingEvent) {
    const stripe = this.gateway.client();
    return this.lock.run(org, async () => {
      const initial = await this.rights.subscription(this.db, org);
      if (!initial.stripeCustomer)
        throw new NotFoundException('Compte Stripe de test introuvable.');
      const customer = initial.stripeCustomer;
      const all = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 });
      if (all.has_more || all.data.some((item) => item.livemode))
        throw new ConflictException('Inventaire Stripe incohérent.');
      const managed = all.data.filter(
        (item) => item.metadata.pz_organization === org && stripeId(item.customer) === customer,
      );
      const live = managed.filter((item) => !terminal.has(item.status));
      if (live.length > 1)
        throw new ConflictException(
          'Plusieurs abonnements Stripe nécessitent une réconciliation manuelle.',
        );
      const candidate =
        live[0] ?? managed.find((item) => item.id === initial.stripeSubscription) ?? managed[0];
      const remote = candidate
        ? await stripe.subscriptions.retrieve(candidate.id, {
            expand: ['latest_invoice', 'discounts', 'items.data.discounts'],
          })
        : null;
      if (
        remote &&
        (remote.livemode ||
          stripeId(remote.customer) !== customer ||
          remote.metadata.pz_organization !== org)
      )
        throw new ConflictException('Abonnement Stripe incohérent.');
      const item = remote?.items.data[0];
      if (remote && (!item || remote.items.data.length !== 1 || item.quantity !== 1))
        throw new ConflictException('Tarif Stripe extérieur au catalogue.');
      const [price] = item
        ? await this.db.query<RemotePrice[]>(
            'SELECT id,version_id AS "versionId",amount FROM plan_prices WHERE stripe_price=$1 AND stripe_environment=$2',
            [item.price.id, 'TEST'],
          )
        : [];
      if (remote && !price) throw new ConflictException('Tarif Stripe extérieur au catalogue.');
      const invoice =
        typeof remote?.latest_invoice === 'string'
          ? await stripe.invoices.retrieve(remote.latest_invoice)
          : (remote?.latest_invoice ?? null);
      const list = await stripe.invoices.list({ customer, limit: 10 });
      const invoices = new Map(
        list.data
          .filter((value) => !value.livemode && stripeId(value.customer) === customer)
          .map((value) => [value.id, value]),
      );
      if (invoice && !invoice.livemode && stripeId(invoice.customer) === customer)
        invoices.set(invoice.id, invoice);
      const refunds = new Map<string, number>();
      if (event?.type.startsWith('invoice.') && event.resource) {
        const exact = await stripe.invoices.retrieve(event.resource);
        if (!exact.livemode && stripeId(exact.customer) === customer) invoices.set(exact.id, exact);
      }
      if (event?.type === 'charge.refunded' && event.resource) {
        const payments = await stripe.invoicePayments.list({
          payment: { type: 'payment_intent', payment_intent: event.resource },
          limit: 100,
        });
        for (const payment of payments.data) {
          const invoiceId = stripeId(payment.invoice);
          if (!invoiceId) continue;
          const exact = await stripe.invoices.retrieve(invoiceId);
          if (exact.livemode || stripeId(exact.customer) !== customer) continue;
          const associated = await stripe.invoicePayments.list({
            invoice: invoiceId,
            status: 'paid',
            limit: 100,
            expand: ['data.payment.payment_intent.latest_charge', 'data.payment.charge'],
          });
          const sum = associated.data.reduce((total, row) => {
            const intent = row.payment.payment_intent;
            const charge =
              row.payment.charge ?? (typeof intent === 'object' ? intent.latest_charge : null);
            return (
              total +
              (charge && typeof charge === 'object'
                ? Math.min(row.amount_paid ?? 0, charge.amount_refunded)
                : 0)
            );
          }, 0);
          invoices.set(exact.id, exact);
          refunds.set(exact.id, sum);
        }
      }
      const recurring =
        remote && item && price ? await this.recurring(stripe, item, remote, price.amount) : null;
      return this.rights.database.transaction(async (tx) => {
        await this.rights.lock(tx, org);
        const access = await this.rights.effective(tx, org);
        for (const doc of invoices.values())
          await this.projectInvoice(tx, org, doc, refunds.get(doc.id) ?? null);
        if (!remote || !item || !price) {
          await tx.query(
            "UPDATE subscriptions SET synced_at=now(),status=CASE WHEN source='STRIPE' AND status<>'SUSPENDED' THEN 'EXPIRED' ELSE status END WHERE organization_id=$1",
            [org],
          );
          if (user) await auditBilling(tx, org, user, 'STRIPE_RECONCILED', null);
          return { status: access.subscription.source === 'STRIPE' ? 'EXPIRED' : access.status };
        }
        const same = access.subscription.stripeSubscription === remote.id;
        const hadPayment = same && access.subscription.currentPaid;
        const invoiceValid =
          invoice && !invoice.livemode && stripeId(invoice.customer) === customer;
        // Une facture de renouvellement en brouillon ne remplace pas la période déjà payée.
        // Conserver sa date de fin évite de donner accès à la période suivante avant paiement.
        const previous = access.subscription;
        if (
          hadPayment &&
          previous.status === 'ACTIVE' &&
          previous.priceId === price.id &&
          previous.periodEnd &&
          previous.periodEnd > previous.now &&
          previous.periodEnd.getTime() === item.current_period_start * 1000 &&
          remote.status === 'active' &&
          !remote.cancel_at_period_end &&
          invoiceValid &&
          invoice.status === 'draft' &&
          invoice.billing_reason === 'subscription_cycle'
        ) {
          await tx.query('UPDATE subscriptions SET synced_at=now() WHERE organization_id=$1', [
            org,
          ]);
          if (user)
            await auditBilling(tx, org, user, 'STRIPE_RECONCILED', remote.id, {
              status: previous.status,
              priceUpdated: false,
            });
          return { status: previous.status };
        }
        const paid = !!(
          invoiceValid &&
          invoice.status === 'paid' &&
          (invoice.amount_due === 0 || invoice.amount_paid > 0)
        );
        const active = remote.status === 'active' && paid;
        const trial = remote.status === 'trialing' && !!remote.trial_end;
        const unpaid =
          remote.status === 'past_due' ||
          remote.status === 'unpaid' ||
          (remote.status === 'active' && !paid && !!invoice?.attempted);
        const status: Exclude<SubscriptionStatus, 'GIFT'> =
          access.subscription.status === 'SUSPENDED'
            ? 'SUSPENDED'
            : terminal.has(remote.status)
              ? 'EXPIRED'
              : trial
                ? 'TRIAL'
                : active
                  ? remote.cancel_at_period_end
                    ? 'CANCEL_SCHEDULED'
                    : 'ACTIVE'
                  : unpaid
                    ? 'PAST_DUE'
                    : 'PENDING';
        const grace =
          unpaid && hadPayment
            ? (access.subscription.graceUntil ??
              new Date(
                (invoice?.created ?? Math.floor(Date.now() / 1000)) * 1000 +
                  this.gateway.graceDays * 86_400_000,
              ))
            : null;
        const updatePrice = active || trial || (!same && status === 'PENDING');
        if (active) {
          await this.usage.anchor(tx, org, access, date(remote.billing_cycle_anchor) ?? new Date());
          if (date(item.current_period_end)! > date(item.current_period_start)!)
            await this.usage.billingPeriod(
              tx,
              org,
              date(item.current_period_start)!,
              date(item.current_period_end)!,
            );
        }
        await tx.query(
          `UPDATE subscriptions SET source='STRIPE',stripe_subscription=$2,stripe_status=$3,status=$4,
          version_id=CASE WHEN $15 THEN $5 ELSE version_id END,price_id=CASE WHEN $15 THEN $6 ELSE price_id END,
          starts_at=CASE WHEN stripe_subscription IS DISTINCT FROM $2 THEN $7 ELSE starts_at END,
          period_start=$8,period_end=$9,trial_end=$10,grace_until=$11,ends_at=$12,cancel_scheduled=$13,
          has_paid=has_paid OR $14,current_paid=(stripe_subscription=$2 AND current_paid) IS TRUE OR $14,
          synced_at=now(),recurring_amount=CASE WHEN $15 THEN $16 ELSE recurring_amount END
          WHERE organization_id=$1`,
          [
            org,
            remote.id,
            remote.status,
            status,
            price.versionId,
            price.id,
            date(remote.start_date),
            date(item.current_period_start),
            date(item.current_period_end),
            date(remote.trial_end),
            grace,
            date(remote.ended_at),
            remote.cancel_at_period_end,
            paid,
            updatePrice,
            recurring,
          ],
        );
        if (status === 'PAST_DUE' && access.subscription.status !== 'PAST_DUE')
          await tx.query(
            `INSERT INTO notifications(organization_id,user_id,kind,resource_id,occurrence,title,target)
            SELECT $1,m.user_id,'BILLING_PAST_DUE',$1,$2,'Un paiement d’abonnement demande votre attention.','/app/abonnement'
            FROM organization_members m WHERE m.organization_id=$1 AND m.role='OWNER' AND m.status='ACTIVE' ON CONFLICT DO NOTHING`,
            [org, date(invoice?.created ?? remote.created)],
          );
        if (
          active &&
          remote.metadata.pz_promotion &&
          /^[0-9a-f-]{36}$/i.test(remote.metadata.pz_promotion)
        )
          await tx.query(
            `INSERT INTO billing_promotion_redemptions(promotion_id,organization_id)
            SELECT id,$1 FROM billing_promotions WHERE id=$2 ON CONFLICT DO NOTHING`,
            [org, remote.metadata.pz_promotion],
          );
        if (
          user ||
          status !== access.subscription.status ||
          (updatePrice && price.id !== access.subscription.priceId)
        )
          await auditBilling(tx, org, user, 'STRIPE_RECONCILED', remote.id, {
            status,
            priceUpdated: updatePrice,
          });
        return { status };
      });
    });
  }
}
