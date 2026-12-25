import type { MigrationInterface, QueryRunner } from 'typeorm';

const starter = [
  'SEARCH',
  'ADVANCED_SEARCH',
  'EXPORT',
  'CRM',
  'IMPORT',
  'PHONING',
  'CALENDAR',
  'GPS',
];
const pro = [...starter, 'AI', 'ROUTES', 'RADAR', 'SCORING', 'ANALYTICS', 'PRIORITY_SUPPORT'];
const initial = [
  {
    code: 'DECOUVERTE',
    name: 'Découverte',
    description: 'Explorez les entreprises d’une commune.',
    prices: [0],
    features: ['SEARCH', 'EXPORT'],
    limits: { USERS: 1, SEARCH_DAY: 5, PROSPECT_TOTAL: 50, EXPORT_MONTH: 10 },
  },
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'Organisez vos prospects et votre suivi commercial.',
    prices: [1900, 19000],
    features: starter,
    limits: { USERS: 1, PROSPECT_MONTH: 1000 },
  },
  {
    code: 'PRO',
    name: 'Pro',
    description: 'Développez votre portefeuille avec des quotas plus élevés.',
    prices: [3900, 39000],
    features: pro,
    limits: { USERS: 1, PROSPECT_MONTH: 5000, AI_MONTH: 50, ROUTES_MONTH: 50, RADAR_ACTIVE: 10 },
  },
  {
    code: 'BUSINESS',
    name: 'Business',
    description: 'Préparez vos opérations commerciales en équipe.',
    prices: [9900, 99000],
    features: [...pro, 'TEAM', 'ASSIGNMENT', 'SHARED_TERRITORIES', 'MANAGER_DASHBOARD'],
    limits: { USERS: 3, PROSPECT_MONTH: 20000, AI_MONTH: 250, ROUTES_MONTH: 200, RADAR_ACTIVE: 30 },
  },
];

export class AddBilling1796601600000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
CREATE TABLE plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL,
 name varchar(100) NOT NULL, description varchar(500) NOT NULL,
 display_order int CHECK(display_order>=0) NOT NULL, active boolean NOT NULL DEFAULT true,
 public boolean NOT NULL DEFAULT true, stripe_product text UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE plan_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL REFERENCES plans(id),
 version int NOT NULL CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(plan_id,version),UNIQUE(plan_id,id)
);
CREATE TABLE plan_prices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL, version_id uuid NOT NULL,
 amount int NOT NULL CHECK(amount>=0), currency varchar(3) DEFAULT 'EUR' CHECK(currency='EUR') NOT NULL,
 interval text NOT NULL CHECK(interval IN ('MONTH','YEAR')), active boolean NOT NULL DEFAULT true,
 stripe_price text UNIQUE, stripe_environment text NOT NULL DEFAULT 'TEST' CHECK(stripe_environment='TEST'),
 starts_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(plan_id,version_id) REFERENCES plan_versions(plan_id,id),
 UNIQUE(version_id,interval), UNIQUE(version_id,id)
);
CREATE TABLE plan_features (
 version_id uuid REFERENCES plan_versions(id) ON DELETE CASCADE, code text,
 PRIMARY KEY(version_id,code)
);
CREATE TABLE plan_limits (
 version_id uuid REFERENCES plan_versions(id) ON DELETE CASCADE, code text,
 amount int CHECK(amount>=0) NOT NULL, PRIMARY KEY(version_id,code)
);
CREATE TABLE subscriptions (
 organization_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
 version_id uuid NOT NULL REFERENCES plan_versions(id), price_id uuid,
 source text NOT NULL CHECK(source IN ('FREE','STRIPE')) DEFAULT 'FREE',
 status text NOT NULL DEFAULT 'FREE' CHECK(status IN ('FREE','TRIAL','ACTIVE','PENDING','PAST_DUE','CANCEL_SCHEDULED','EXPIRED','SUSPENDED')),
 stripe_status text, stripe_customer text UNIQUE, stripe_subscription text UNIQUE,
 starts_at timestamptz NOT NULL DEFAULT now(), period_start timestamptz, period_end timestamptz,
 usage_anchor timestamptz, trial_end timestamptz, grace_until timestamptz, ends_at timestamptz,
 cancel_scheduled boolean NOT NULL DEFAULT false, has_paid boolean NOT NULL DEFAULT false, current_paid boolean NOT NULL DEFAULT false,
 synced_at timestamptz, recurring_amount int CHECK(recurring_amount>=0),
 FOREIGN KEY(version_id,price_id) REFERENCES plan_prices(version_id,id)
);
CREATE TABLE entitlement_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 version_id uuid REFERENCES plan_versions(id), credit_code text, credit_amount int,
 reason varchar(500) NOT NULL, admin_id uuid NOT NULL REFERENCES users(id),
 starts_at timestamptz DEFAULT now() NOT NULL, ends_at timestamptz, revoked_at timestamptz,
 CHECK(ends_at IS NULL OR ends_at>starts_at),
 CHECK((version_id IS NOT NULL AND credit_code IS NULL AND credit_amount IS NULL) OR
       (version_id IS NULL AND credit_code IS NOT NULL AND credit_amount IS NOT NULL AND credit_amount>0))
);
CREATE INDEX entitlement_grant_org_idx ON entitlement_grants(organization_id,starts_at) WHERE revoked_at IS NULL;
CREATE TABLE usage_periods (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('DAY','MONTH','TOTAL','BILLING')),
 starts_at timestamptz NOT NULL, ends_at timestamptz,
 UNIQUE(organization_id,kind,starts_at), UNIQUE(organization_id,id)
);
CREATE TABLE usage_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL,
 user_id uuid REFERENCES users(id) ON DELETE SET NULL, period_id uuid NOT NULL,
 code text NOT NULL, quantity int NOT NULL CHECK(quantity>0), resource_id text, siret varchar(14),
 event_key text NOT NULL, happened_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,period_id) REFERENCES usage_periods(organization_id,id) ON DELETE CASCADE,
 UNIQUE(organization_id,period_id,code,event_key)
);
CREATE INDEX usage_events_recent_idx ON usage_events(organization_id,code,happened_at DESC);
CREATE TABLE usage_counters (
 organization_id uuid NOT NULL, period_id uuid NOT NULL, code text NOT NULL, total int NOT NULL CHECK(total>=0),
 PRIMARY KEY(organization_id,period_id,code),
 FOREIGN KEY(organization_id,period_id) REFERENCES usage_periods(organization_id,id) ON DELETE CASCADE
);
CREATE TABLE prospect_credit_registry (
 organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE, siret varchar(14) CHECK(siret ~ '^[0-9]{14}$'),
 first_acquired_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,siret)
);
CREATE TABLE stripe_webhook_events (
 id varchar(255) PRIMARY KEY, type text NOT NULL, environment text NOT NULL DEFAULT 'TEST' CHECK(environment='TEST'),
 customer text, resource text, received_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RUNNING','DONE','IGNORED','FAILED')),
 attempts int NOT NULL DEFAULT 0, last_error text, processed_at timestamptz,
 next_attempt_at timestamptz NOT NULL DEFAULT now(), lease_token uuid
);
CREATE INDEX webhook_pending_idx ON stripe_webhook_events(next_attempt_at) WHERE status IN ('PENDING','RUNNING','FAILED');
CREATE TABLE billing_invoices (
 id varchar(255) PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 number text, status text NOT NULL, amount int NOT NULL, paid int NOT NULL DEFAULT 0, refunded int NOT NULL DEFAULT 0,
 currency varchar(3) NOT NULL, issued_at timestamptz NOT NULL, synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_invoice_org_idx ON billing_invoices(organization_id,issued_at DESC);
CREATE TABLE billing_audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action text NOT NULL, target text,
 detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_audit_date_idx ON billing_audit_logs(created_at DESC);
CREATE TABLE billing_promotions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) UNIQUE NOT NULL,
 plan_id uuid NOT NULL REFERENCES plans(id), discount int CHECK(discount>0) NOT NULL,
 months int CHECK(months>0) NOT NULL, max_uses int CHECK(max_uses>0) NOT NULL,
 expires_at timestamptz, active boolean DEFAULT false NOT NULL,
 stripe_promotion text UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing_promotion_redemptions (
 promotion_id uuid REFERENCES billing_promotions(id), organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(promotion_id,organization_id)
);
CREATE TABLE billing_settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE billing_checkout_requests (
 organization_id uuid PRIMARY KEY REFERENCES subscriptions(organization_id) ON DELETE CASCADE,
 id uuid NOT NULL UNIQUE, price_id uuid NOT NULL REFERENCES plan_prices(id),
 stripe_session text UNIQUE, expires_at timestamptz NOT NULL,
 promotion_id uuid REFERENCES billing_promotions(id)
);
CREATE TABLE billing_change_quotes (
 organization_id uuid NOT NULL REFERENCES subscriptions(organization_id) ON DELETE CASCADE,
 id uuid NOT NULL, price_id uuid NOT NULL REFERENCES plan_prices(id), previous_price text NOT NULL,
 effective_at timestamptz NOT NULL, proration_at int NOT NULL, due int NOT NULL,
 deferred boolean NOT NULL, expires_at timestamptz NOT NULL, applied_at timestamptz,
 PRIMARY KEY(organization_id,id)
);`);
    await q.query(`
      ALTER TABLE crm_import_jobs DROP CONSTRAINT crm_import_jobs_status_check;
      ALTER TABLE crm_import_jobs ADD CONSTRAINT crm_import_jobs_status_check CHECK(status IN ('QUEUED','RUNNING','DONE','FAILED','PAUSED_QUOTA'));
      ALTER TABLE crm_import_jobs ADD COLUMN batch_cap int NOT NULL DEFAULT 25 CHECK(batch_cap BETWEEN 1 AND 25);
    `);
    for (const [i, plan] of initial.entries()) {
      const {
        records: [p],
      } = await q.query(
        'INSERT INTO plans(code,name,description,display_order) VALUES($1,$2,$3,$4) RETURNING id',
        [plan.code, plan.name, plan.description, i],
        true,
      );
      const {
        records: [v],
      } = await q.query(
        'INSERT INTO plan_versions(plan_id,version) VALUES($1,1) RETURNING id',
        [p.id],
        true,
      );
      for (const [index, price] of plan.prices.entries())
        await q.query(
          'INSERT INTO plan_prices(plan_id,version_id,amount,interval) VALUES($1,$2,$3,$4)',
          [p.id, v.id, price, index ? 'YEAR' : 'MONTH'],
        );
      await q.query('INSERT INTO plan_features(version_id,code) SELECT $1,unnest($2::text[])', [
        v.id,
        plan.features,
      ]);
      for (const [code, amount] of Object.entries(plan.limits))
        await q.query('INSERT INTO plan_limits(version_id,code,amount) VALUES($1,$2,$3)', [
          v.id,
          code,
          amount,
        ]);
    }
    await q.query(`
CREATE FUNCTION initialize_free_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO subscriptions(organization_id,version_id,price_id)
 SELECT NEW.id,v.id,price.id FROM plans p JOIN plan_versions v ON v.plan_id=p.id
 JOIN plan_prices price ON price.version_id=v.id AND price.interval='MONTH'
 WHERE p.code='DECOUVERTE' ORDER BY v.version DESC LIMIT 1;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_subscription_on_create AFTER INSERT ON organizations
 FOR EACH ROW EXECUTE FUNCTION initialize_free_subscription();
INSERT INTO subscriptions(organization_id,version_id,price_id)
SELECT o.id,v.id,price.id FROM organizations o CROSS JOIN plans p JOIN plan_versions v ON v.plan_id=p.id
 JOIN plan_prices price ON price.version_id=v.id AND price.interval='MONTH' WHERE p.code='DECOUVERTE';
INSERT INTO prospect_credit_registry(organization_id,siret,first_acquired_at)
SELECT organization_id,siret,added_at FROM prospects;
`);
  }

  async down(q: QueryRunner) {
    await q.query(`
      UPDATE crm_import_jobs SET status='QUEUED' WHERE status='PAUSED_QUOTA';
      ALTER TABLE crm_import_jobs DROP COLUMN batch_cap,DROP CONSTRAINT crm_import_jobs_status_check;
      ALTER TABLE crm_import_jobs ADD CONSTRAINT crm_import_jobs_status_check CHECK(status IN ('QUEUED','RUNNING','DONE','FAILED'));
    `);
    await q.query(`DROP TRIGGER billing_subscription_on_create ON organizations;
DROP FUNCTION initialize_free_subscription();
DROP TABLE billing_change_quotes,billing_checkout_requests,billing_promotion_redemptions,billing_promotions,billing_settings,billing_audit_logs,billing_invoices,
 stripe_webhook_events,prospect_credit_registry,usage_counters,usage_events,usage_periods,entitlement_grants,
 subscriptions,plan_limits,plan_features,plan_prices,plan_versions,plans;`);
  }
}
