import { EntitySchema, type EntitySchemaColumnOptions } from 'typeorm';

const text = { type: 'text' } as const;
const timestamp = { type: 'timestamptz' } as const;
const uuid = { type: 'uuid' } as const;
const integer = { type: 'int' } as const;
const boolean = { type: 'boolean' } as const;
const json = { type: 'jsonb' } as const;
const optional = (column: EntitySchemaColumnOptions): EntitySchemaColumnOptions => ({
  ...column,
  nullable: true,
});
const primary = (column: EntitySchemaColumnOptions): EntitySchemaColumnOptions => ({
  ...column,
  primary: true,
});
const name = (
  column: EntitySchemaColumnOptions,
  databaseName: string,
): EntitySchemaColumnOptions => ({ ...column, name: databaseName });
const id = { ...primary(uuid), generated: 'uuid' } as const;
const org = name(uuid, 'organization_id');
const version = name(uuid, 'version_id');
const plan = name(uuid, 'plan_id');
const created = name(timestamp, 'created_at');
const row = (tableName: string, columns: Record<string, EntitySchemaColumnOptions>) =>
  new EntitySchema({ name: tableName, tableName, columns });

export const billingEntities = [
  row('plans', {
    id,
    code: text,
    name: text,
    description: text,
    displayOrder: name(integer, 'display_order'),
    active: boolean,
    public: boolean,
    stripeProduct: optional(name(text, 'stripe_product')),
    createdAt: created,
    updatedAt: name(timestamp, 'updated_at'),
  }),
  row('plan_versions', { id, planId: plan, version: integer, createdAt: created }),
  row('plan_prices', {
    id,
    planId: plan,
    versionId: version,
    amount: integer,
    currency: text,
    interval: text,
    active: boolean,
    stripePrice: optional(name(text, 'stripe_price')),
    stripeEnvironment: name(text, 'stripe_environment'),
    startsAt: name(timestamp, 'starts_at'),
  }),
  row('plan_features', { versionId: primary(version), code: primary(text) }),
  row('plan_limits', { versionId: primary(version), code: primary(text), amount: integer }),
  row('subscriptions', {
    organizationId: primary(org),
    versionId: version,
    priceId: optional(name(uuid, 'price_id')),
    source: text,
    status: text,
    stripeStatus: optional(name(text, 'stripe_status')),
    stripeCustomer: optional(name(text, 'stripe_customer')),
    stripeSubscription: optional(name(text, 'stripe_subscription')),
    startsAt: name(timestamp, 'starts_at'),
    periodStart: optional(name(timestamp, 'period_start')),
    periodEnd: optional(name(timestamp, 'period_end')),
    endsAt: optional(name(timestamp, 'ends_at')),
    usageAnchor: optional(name(timestamp, 'usage_anchor')),
    trialEnd: optional(name(timestamp, 'trial_end')),
    graceUntil: optional(name(timestamp, 'grace_until')),
    cancelScheduled: name(boolean, 'cancel_scheduled'),
    hasPaid: name(boolean, 'has_paid'),
    currentPaid: name(boolean, 'current_paid'),
    syncedAt: optional(name(timestamp, 'synced_at')),
    recurringAmount: optional(name(integer, 'recurring_amount')),
  }),
  row('usage_periods', {
    id,
    organizationId: org,
    kind: text,
    startsAt: name(timestamp, 'starts_at'),
    endsAt: optional(name(timestamp, 'ends_at')),
  }),
  row('usage_events', {
    id,
    organizationId: org,
    userId: optional(name(uuid, 'user_id')),
    periodId: name(uuid, 'period_id'),
    code: text,
    quantity: integer,
    resourceId: optional(name(text, 'resource_id')),
    siret: optional(text),
    eventKey: name(text, 'event_key'),
    happenedAt: name(timestamp, 'happened_at'),
  }),
  row('usage_counters', {
    organizationId: primary(org),
    periodId: primary(name(uuid, 'period_id')),
    code: primary(text),
    total: integer,
  }),
  row('entitlement_grants', {
    id,
    organizationId: org,
    versionId: optional(version),
    creditCode: optional(name(text, 'credit_code')),
    creditAmount: optional(name(integer, 'credit_amount')),
    reason: text,
    adminId: name(uuid, 'admin_id'),
    startsAt: name(timestamp, 'starts_at'),
    endsAt: optional(name(timestamp, 'ends_at')),
    revokedAt: optional(name(timestamp, 'revoked_at')),
  }),
  row('stripe_webhook_events', {
    id: primary(text),
    type: text,
    environment: text,
    customer: optional(text),
    resource: optional(text),
    receivedAt: name(timestamp, 'received_at'),
    status: text,
    attempts: integer,
    lastError: optional(name(text, 'last_error')),
    processedAt: optional(name(timestamp, 'processed_at')),
    nextAttemptAt: name(timestamp, 'next_attempt_at'),
    leaseToken: optional(name(uuid, 'lease_token')),
  }),
  row('billing_invoices', {
    id: primary(text),
    organizationId: org,
    number: optional(text),
    status: text,
    amount: integer,
    paid: integer,
    refunded: integer,
    currency: text,
    issuedAt: name(timestamp, 'issued_at'),
    syncedAt: name(timestamp, 'synced_at'),
  }),
  row('billing_audit_logs', {
    id,
    organizationId: optional(org),
    actorId: optional(name(uuid, 'actor_id')),
    action: text,
    target: optional(text),
    detail: json,
    createdAt: created,
  }),
];
