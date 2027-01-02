import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { BillingFeature, PlanCode } from '@prospection/shared';
import { DataSource } from 'typeorm';
import { auditBilling } from './billing-audit.js';
import type {
  AccountChange,
  AdminQuery,
  GrantCredit,
  GrantOffer,
  PromotionDraft,
  PublishVersion,
} from './billing.dto.js';
import { newestVersion, versionProjection } from './catalog.service.js';
import { Entitlements } from './entitlements.service.js';

export const adminSections = [
  'users',
  'organizations',
  'plans',
  'subscriptions',
  'payments',
  'promotions',
  'usage',
  'logs',
  'configuration',
] as const;
export type AdminSection = (typeof adminSections)[number];
const pageSize = 25;

@Injectable()
export class BillingAdmin {
  async launchSettings() {
    const organizations = await this.db.query<{ id: string; name: string }[]>(
      "SELECT id,name FROM organizations WHERE status='ACTIVE' ORDER BY name,id LIMIT 200",
    );
    const rows = await this.db.query<{ key: string; value: string }[]>(
      "SELECT key,value FROM billing_settings WHERE key='launch_modules' OR key LIKE 'launch_pilot:%'",
    );
    const [search] = await this.db.query<
      { calls: number; partial: number; failed: number; limited: number }[]
    >(`
      SELECT coalesce(sum(api_calls),0)::int AS calls,count(*) FILTER(WHERE status='PARTIAL')::int AS partial,
        count(*) FILTER(WHERE status='FAILED')::int AS failed,count(*) FILTER(WHERE status='RATE_LIMITED')::int AS limited
      FROM search_jobs WHERE organization_id IS NOT NULL AND created_at>=now()-interval '30 days'
    `);
    return {
      organizations,
      search,
      settings: Object.fromEntries(
        rows.map((row) => [row.key, row.value.split(',').filter(Boolean)]),
      ),
    };
  }
  async setLaunchModules(user: string, org: string | null, features: BillingFeature[]) {
    return this.db.transaction(async (tx) => {
      if (org) {
        const [organization] = await tx.query(
          "SELECT id FROM organizations WHERE id=$1 AND status='ACTIVE'",
          [org],
        );
        if (!organization) throw new NotFoundException('Organisation active introuvable.');
      }
      const key = org ? 'launch_pilot:' + org : 'launch_modules';
      await tx.query(
        `INSERT INTO billing_settings(key,value) VALUES($1,$2)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
        [key, [...features].sort().join(',')],
      );
      await auditBilling(tx, org, user, 'LAUNCH_MODULES_CHANGED', key, { features });
      return { features };
    });
  }
  constructor(
    private readonly db: DataSource,
    private readonly rights: Entitlements,
  ) {}
  async summary() {
    const [stats] = await this.db.query<Record<string, unknown>[]>(`WITH paid AS (
      SELECT s.status,s.cancel_scheduled,pp.interval,coalesce(s.recurring_amount,pp.amount) AS amount,
       gift.code AS gift,
       (s.source='STRIPE' AND s.current_paid AND s.status IN ('ACTIVE','CANCEL_SCHEDULED') AND s.period_end>now()) AS contract,
       coalesce(gift.code, CASE WHEN s.source='STRIPE' AND (
         s.status='TRIAL' AND s.trial_end>now() OR
         s.current_paid AND (s.status IN ('ACTIVE','CANCEL_SCHEDULED') AND s.period_end>now() OR s.status='PAST_DUE' AND s.grace_until>now())
       ) THEN p.code ELSE 'DECOUVERTE' END) AS effective_code
      FROM subscriptions s JOIN organizations o ON o.id=s.organization_id AND o.status='ACTIVE'
      JOIN plan_versions v ON v.id=s.version_id JOIN plans p ON p.id=v.plan_id
      LEFT JOIN plan_prices pp ON pp.id=s.price_id
      LEFT JOIN LATERAL (
        SELECT plan.code FROM entitlement_grants g JOIN plan_versions version ON version.id=g.version_id
        JOIN plans plan ON plan.id=version.plan_id
        WHERE g.organization_id=s.organization_id AND g.revoked_at IS NULL AND g.starts_at<=now()
        AND (g.ends_at IS NULL OR g.ends_at>now()) AND s.status IN ('FREE','EXPIRED')
        ORDER BY plan.display_order DESC,g.starts_at DESC LIMIT 1
      ) gift ON true
    ), totals AS (SELECT coalesce(sum(CASE WHEN interval='YEAR' THEN amount ELSE amount::bigint*12 END) FILTER(WHERE contract),0) AS arr FROM paid)
    SELECT (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM organizations) AS organizations,
      (SELECT count(*)::int FROM paid WHERE status IN ('FREE','EXPIRED') AND gift IS NULL) AS free,
      (SELECT count(*)::int FROM paid WHERE contract) AS subscribers,
      (SELECT count(*)::int FROM paid WHERE gift IS NOT NULL) AS gifts,
      (SELECT count(*)::int FROM paid WHERE status='TRIAL') AS trials,
      (SELECT count(*)::int FROM paid WHERE status='PAST_DUE') AS overdue,
      (SELECT count(*)::int FROM paid WHERE cancel_scheduled OR status='EXPIRED') AS cancellations,
      (SELECT round(arr/12.0)::float8 FROM totals) AS mrr,(SELECT arr::float8 FROM totals) AS arr,
      (SELECT coalesce(sum(amount),0)::float8 FROM billing_invoices WHERE currency='EUR' AND status IN ('open','paid','uncollectible')) AS invoiced,
      (SELECT coalesce(sum(paid),0)::float8 FROM billing_invoices WHERE currency='EUR') AS collected,
      (SELECT coalesce(sum(refunded),0)::float8 FROM billing_invoices WHERE currency='EUR') AS refunded,
      (SELECT jsonb_agg(jsonb_build_object('code',p.code,'name',p.name,'total',
        (SELECT count(*)::int FROM paid WHERE effective_code=p.code)) ORDER BY p.display_order) FROM plans p) AS distribution`);
    const usage = await this.db.query(`SELECT code,sum(quantity)::int AS total FROM (
      SELECT DISTINCT organization_id,code,event_key,happened_at,quantity FROM usage_events
      WHERE happened_at>=now()-interval '30 days') events GROUP BY code ORDER BY code`);
    return { mode: 'TEST', ...stats, usage };
  }
  async list(section: AdminSection, query: AdminQuery) {
    const limit = pageSize + 1,
      offset = (query.page - 1) * pageSize,
      search = query.q?.trim() || null;
    let rows: Record<string, unknown>[];
    switch (section) {
      case 'users':
        rows = await this.db.query(
          `SELECT u.id,u.email,concat_ws(' ',u.first_name,u.last_name) AS name,u.status,
          u.global_role AS role,u.created_at AS "createdAt",u.last_login_at AS "lastLoginAt",
          (SELECT string_agg(o.name,', ' ORDER BY o.name) FROM organization_members m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=u.id) AS organizations
          FROM users u WHERE ($1::text IS NULL OR strpos(lower(concat_ws(' ',u.email,u.first_name,u.last_name)),lower($1))>0)
          AND ($2::text IS NULL OR u.status=$2) ORDER BY u.created_at DESC,u.id LIMIT $3 OFFSET $4`,
          [search, query.status ?? null, limit, offset],
        );
        break;
      case 'organizations':
      case 'subscriptions':
        rows = await this.db.query(
          `SELECT o.id,o.name,o.status AS "organizationStatus",o.created_at AS "createdAt",
          s.status,s.source,p.code AS plan,s.period_end AS "periodEnd",s.synced_at AS "syncedAt",s.stripe_customer IS NOT NULL AS "stripeLinked",
          (SELECT count(*)::int FROM organization_members m WHERE m.organization_id=o.id AND m.status='ACTIVE') AS members,
          (SELECT u.email FROM organization_members m JOIN users u ON u.id=m.user_id WHERE m.organization_id=o.id AND m.role='OWNER' AND m.status='ACTIVE' ORDER BY m.id LIMIT 1) AS owner,
          coalesce((SELECT c.total FROM usage_counters c JOIN usage_periods w ON w.id=c.period_id
           WHERE c.organization_id=o.id AND w.kind='MONTH' AND w.starts_at<=now() AND w.ends_at>now() AND c.code='PROSPECT_MONTH'
           ORDER BY w.starts_at DESC LIMIT 1),0) AS usage
          FROM organizations o JOIN subscriptions s ON s.organization_id=o.id
          JOIN plan_versions v ON v.id=s.version_id JOIN plans p ON p.id=v.plan_id
          LEFT JOIN LATERAL (
            SELECT offer.code FROM entitlement_grants g JOIN plan_versions version ON version.id=g.version_id
            JOIN plans offer ON offer.id=version.plan_id WHERE g.organization_id=o.id AND g.revoked_at IS NULL
            AND g.starts_at<=now() AND (g.ends_at IS NULL OR g.ends_at>now()) AND s.status IN ('FREE','EXPIRED')
            ORDER BY offer.display_order DESC,g.starts_at DESC LIMIT 1
          ) gift ON true
          WHERE ($1::text IS NULL OR strpos(lower(o.name),lower($1))>0) AND ($2::text IS NULL OR coalesce(gift.code,p.code)=$2)
          AND ($3::text IS NULL OR (CASE WHEN gift.code IS NOT NULL THEN 'GIFT' ELSE s.status END)=$3)
          ORDER BY o.created_at DESC,o.id LIMIT $4 OFFSET $5`,
          [search, query.plan ?? null, query.status ?? null, limit, offset],
        );
        for (const row of rows.slice(0, pageSize)) {
          const access = await this.rights.effective(this.db.manager, String(row.id));
          row.plan = access.plan.code;
          row.status = access.status;
          row.source = access.source;
          row.grants = await this.db.query(
            `SELECT g.id,g.credit_code AS code,g.credit_amount AS amount,p.code AS plan,g.reason,
            g.starts_at AS "startsAt",g.ends_at AS "endsAt",g.revoked_at AS "revokedAt"
            FROM entitlement_grants g LEFT JOIN plan_versions v ON v.id=g.version_id LEFT JOIN plans p ON p.id=v.plan_id
            WHERE g.organization_id=$1 ORDER BY g.starts_at DESC LIMIT 20`,
            [row.id],
          );
        }
        break;
      case 'plans':
        rows = await this.db
          .query(`SELECT ${versionProjection},p.public,p.active,p.display_order AS "order"
          FROM plans p ${newestVersion} ORDER BY p.display_order,p.code`);
        break;
      case 'payments':
        rows = await this.db.query(
          `SELECT i.id,o.name,i.number,i.status,i.amount,i.currency,i.paid,i.refunded,i.issued_at AS "issuedAt"
          FROM billing_invoices i JOIN organizations o ON o.id=i.organization_id
          WHERE ($1::text IS NULL OR strpos(lower(o.name),lower($1))>0) ORDER BY i.issued_at DESC LIMIT $2 OFFSET $3`,
          [search, limit, offset],
        );
        break;
      case 'promotions':
        rows = await this.db.query(
          `SELECT b.id,b.code,p.code AS plan,b.discount,b.months,b.max_uses AS "maxUses",b.expires_at AS "expiresAt",
          b.active,b.stripe_promotion IS NOT NULL AS linked,(SELECT count(*)::int FROM billing_promotion_redemptions r WHERE r.promotion_id=b.id) AS used
          FROM billing_promotions b JOIN plans p ON p.id=b.plan_id ORDER BY b.created_at DESC LIMIT $1 OFFSET $2`,
          [limit, offset],
        );
        break;
      case 'usage':
        rows = await this.db.query(
          `SELECT o.name,c.code,c.total,w.kind,w.starts_at AS "startsAt",w.ends_at AS "endsAt"
          FROM usage_counters c JOIN usage_periods w ON w.id=c.period_id JOIN organizations o ON o.id=c.organization_id
          WHERE ($1::text IS NULL OR strpos(lower(o.name),lower($1))>0) ORDER BY w.starts_at DESC,o.name,c.code LIMIT $2 OFFSET $3`,
          [search, limit, offset],
        );
        break;
      case 'logs':
        rows = await this.db.query(
          `SELECT l.id,o.name,u.email AS actor,l.action,l.target,l.detail,l.created_at AS "createdAt"
          FROM billing_audit_logs l LEFT JOIN organizations o ON o.id=l.organization_id LEFT JOIN users u ON u.id=l.actor_id
          WHERE ($1::text IS NULL OR strpos(lower(l.action),lower($1))>0) ORDER BY l.created_at DESC,l.id LIMIT $2 OFFSET $3`,
          [search, limit, offset],
        );
        break;
      case 'configuration':
        rows = await this.db
          .query(`SELECT coalesce((SELECT count(*)::int FROM stripe_webhook_events WHERE status='FAILED'),0) AS "failedEvents",
          (SELECT count(*)::int FROM plan_prices WHERE active AND stripe_price IS NOT NULL) AS "stripePrices",
          EXISTS(SELECT 1 FROM billing_settings WHERE key='stripe_portal') AS "portalReady"`);
        break;
    }
    return { rows: rows.slice(0, pageSize), next: rows.length > pageSize, page: query.page };
  }
  async publish(user: string, code: PlanCode, input: PublishVersion) {
    if (
      code === 'DECOUVERTE'
        ? input.monthly !== 0 || input.yearly !== undefined || !input.active || !input.public
        : !input.monthly || !input.yearly
    )
      throw new BadRequestException(
        'La formule gratuite et les deux périodes payantes doivent rester cohérentes.',
      );
    if (input.features.includes('CRM') && !input.features.includes('SEARCH'))
      throw new BadRequestException('Le CRM nécessite la recherche.');
    if (
      !input.features.includes('SEARCH') ||
      !input.limits.some((limit) => limit.code === 'USERS' && limit.amount >= 1)
    )
      throw new BadRequestException('Conservez la recherche et au moins un utilisateur.');
    return this.db.transaction(async (tx) => {
      const [plan] = await tx.query<{ id: string }[]>(
        'SELECT id FROM plans WHERE code=$1 FOR UPDATE',
        [code],
      );
      if (!plan) throw new NotFoundException('Offre introuvable.');
      const [version] = await tx.query<{ id: string; version: number }[]>(
        'INSERT INTO plan_versions(plan_id,version) SELECT $1,max(version)+1 FROM plan_versions WHERE plan_id=$1 RETURNING id,version',
        [plan.id],
      );
      await tx.query(
        'UPDATE plans SET name=$2,description=$3,active=$4,public=$5,display_order=$6,updated_at=now() WHERE id=$1',
        [
          plan.id,
          input.name.trim(),
          input.description.trim(),
          input.active,
          input.public,
          input.order,
        ],
      );
      await tx.query('UPDATE plan_prices SET active=false WHERE plan_id=$1 AND active', [plan.id]);
      await tx.query(
        "INSERT INTO plan_prices(plan_id,version_id,amount,interval) VALUES($1,$2,$3,'MONTH')",
        [plan.id, version.id, input.monthly],
      );
      if (input.yearly !== undefined)
        await tx.query(
          "INSERT INTO plan_prices(plan_id,version_id,amount,interval) VALUES($1,$2,$3,'YEAR')",
          [plan.id, version.id, input.yearly],
        );
      await tx.query('INSERT INTO plan_features(version_id,code) SELECT $1,unnest($2::text[])', [
        version.id,
        input.features,
      ]);
      for (const row of input.limits)
        await tx.query('INSERT INTO plan_limits(version_id,code,amount) VALUES($1,$2,$3)', [
          version.id,
          row.code,
          row.amount,
        ]);
      await auditBilling(tx, null, user, 'PLAN_VERSION_PUBLISHED', plan.id, {
        reason: input.reason,
        version: version.version,
        monthly: input.monthly,
        yearly: input.yearly,
        limits: input.limits,
      });
      return { id: version.id, version: version.version };
    });
  }
  async grantOffer(user: string, input: GrantOffer) {
    return this.db.transaction(async (tx) => {
      await this.rights.lock(tx, input.organizationId);
      const effective = await this.rights.effective(tx, input.organizationId);
      if (
        effective.source === 'STRIPE' ||
        ['PENDING', 'PAST_DUE', 'TRIAL', 'ACTIVE', 'CANCEL_SCHEDULED', 'SUSPENDED'].includes(
          effective.status,
        )
      )
        throw new ConflictException(
          'Un abonnement payant ou suspendu est déjà associé à cette organisation.',
        );
      const start = input.startsAt ? new Date(input.startsAt) : effective.subscription.now;
      const end = input.endsAt ? new Date(input.endsAt) : null;
      if (
        (!end && !input.indefinite) ||
        (end && input.indefinite) ||
        (end && (end <= start || end <= effective.subscription.now))
      )
        throw new BadRequestException(
          'Indiquez une date de fin future ou confirmez un accès sans expiration.',
        );
      const [offer] = await tx.query<{ id: string }[]>(
        `SELECT v.id FROM plans p ${newestVersion} WHERE p.code=$1 AND p.active`,
        [input.code],
      );
      if (!offer) throw new NotFoundException('Offre introuvable.');
      const [overlap] = await tx.query(
        `SELECT id FROM entitlement_grants WHERE organization_id=$1 AND version_id IS NOT NULL
       AND revoked_at IS NULL AND tstzrange(starts_at,ends_at,'[)') && tstzrange($2,$3,'[)')`,
        [input.organizationId, start, end],
      );
      if (overlap)
        throw new ConflictException('Révoquez ou laissez expirer l’accès offert existant.');
      const [grant] = await tx.query<{ id: string }[]>(
        `INSERT INTO entitlement_grants(organization_id,version_id,reason,admin_id,starts_at,ends_at)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [input.organizationId, offer.id, input.reason, user, start, end],
      );
      await auditBilling(tx, input.organizationId, user, 'OFFER_GRANTED', grant.id, {
        code: input.code,
        startsAt: start,
        endsAt: end,
        reason: input.reason,
      });
      return grant;
    });
  }
  async grantCredit(user: string, input: GrantCredit) {
    return this.db.transaction(async (tx) => {
      await this.rights.lock(tx, input.organizationId);
      const access = await this.rights.effective(tx, input.organizationId);
      const end = new Date(input.endsAt);
      if (end <= access.subscription.now || access.plan.limits[input.code] === undefined)
        throw new BadRequestException(
          'Ce quota doit être limité par l’offre et la date de fin doit être future.',
        );
      const [grant] = await tx.query<{ id: string }[]>(
        `INSERT INTO entitlement_grants(organization_id,credit_code,credit_amount,reason,admin_id,ends_at)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [input.organizationId, input.code, input.amount, input.reason, user, end],
      );
      await auditBilling(tx, input.organizationId, user, 'CREDIT_GRANTED', grant.id, {
        amount: input.amount,
        code: input.code,
        reason: input.reason,
      });
      return grant;
    });
  }
  async revoke(user: string, id: string, reason: string) {
    return this.db.transaction(async (tx) => {
      const [grant] = await tx.query<{ org: string }[]>(
        'SELECT organization_id AS org FROM entitlement_grants WHERE id=$1',
        [id],
      );
      if (!grant) throw new NotFoundException('Accès offert introuvable.');
      await this.rights.lock(tx, grant.org);
      await tx.query(
        'UPDATE entitlement_grants SET revoked_at=coalesce(revoked_at,now()) WHERE id=$1',
        [id],
      );
      await auditBilling(tx, grant.org, user, 'GRANT_REVOKED', id, { reason });
      return { id };
    });
  }
  async account(actor: string, id: string, input: AccountChange, kind: 'user' | 'organization') {
    return this.db.transaction(async (tx) => {
      const table = kind === 'user' ? 'users' : 'organizations';
      if (kind === 'user' && actor === id)
        throw new ForbiddenException('Utilisez un autre administrateur pour ce compte.');
      if (kind === 'user' && input.status === 'INACTIVE') {
        await tx.query(
          `SELECT o.id FROM organizations o JOIN organization_members m ON m.organization_id=o.id
         WHERE m.user_id=$1 AND m.role='OWNER' AND m.status='ACTIVE' ORDER BY o.id FOR UPDATE OF o`,
          [id],
        );
        const [sole] = await tx.query(
          `SELECT 1 FROM organization_members m JOIN organizations o ON o.id=m.organization_id
          WHERE m.user_id=$1 AND m.role='OWNER' AND m.status='ACTIVE' AND o.status='ACTIVE' AND NOT EXISTS (
            SELECT 1 FROM organization_members x JOIN users u ON u.id=x.user_id
            WHERE x.organization_id=o.id AND x.user_id<>$1 AND x.status='ACTIVE' AND x.role='OWNER' AND u.status='ACTIVE')`,
          [id],
        );
        if (sole)
          throw new ConflictException('Une organisation doit conserver un propriétaire actif.');
      }
      const [affected] = await tx.query<{ id: string }[]>(
        `WITH updated AS (UPDATE ${table} SET status=$2,updated_at=now() WHERE id=$1 RETURNING id) SELECT id FROM updated`,
        [id, input.status],
      );
      if (!affected) throw new NotFoundException('Compte introuvable.');
      if (kind === 'user' && input.status === 'INACTIVE')
        await tx.query(
          'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
          [id],
        );
      await auditBilling(
        tx,
        kind === 'organization' ? id : null,
        actor,
        input.status === 'ACTIVE' ? 'REACTIVATED' : 'SUSPENDED',
        id,
        { kind, reason: input.reason },
      );
      return affected;
    });
  }
  async promotion(user: string, input: PromotionDraft) {
    return this.db.transaction(async (tx) => {
      const [plan] = await tx.query<{ id: string; amount: number }[]>(
        `SELECT p.id,pp.amount FROM plans p ${newestVersion}
        JOIN plan_prices pp ON pp.version_id=v.id AND pp.interval='MONTH' WHERE p.code=$1 AND p.active`,
        [input.plan],
      );
      if (
        !plan ||
        input.discount >= plan.amount ||
        (input.expiresAt && new Date(input.expiresAt) <= new Date())
      )
        throw new BadRequestException('Vérifiez la réduction et la date d’expiration.');
      if (
        input.code === 'FONDATEUR' &&
        (input.plan !== 'PRO' ||
          plan.amount - input.discount !== 2900 ||
          input.months !== 12 ||
          input.maxUses > 50)
      )
        throw new BadRequestException(
          'Fondateur propose Pro à 29 € pendant douze mois pour 50 organisations au plus.',
        );
      const [row] = await tx.query<{ id: string }[]>(
        `INSERT INTO billing_promotions(code,plan_id,discount,months,max_uses,expires_at)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(code) DO NOTHING RETURNING id`,
        [input.code, plan.id, input.discount, input.months, input.maxUses, input.expiresAt ?? null],
      );
      if (!row) throw new ConflictException('Ce code existe déjà.');
      await auditBilling(tx, null, user, 'PROMOTION_CREATED', row.id, {
        code: input.code,
        reason: input.reason,
      });
      return row;
    });
  }
  async activatePromotion(user: string, id: string, active: boolean, reason: string) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.query<{ id: string }[]>(
        `WITH updated AS (UPDATE billing_promotions SET active=$2 WHERE id=$1 AND
        (NOT $2::boolean OR expires_at IS NULL OR expires_at>now()) RETURNING id) SELECT id FROM updated`,
        [id, active],
      );
      if (!row) throw new NotFoundException('Promotion indisponible.');
      await auditBilling(
        tx,
        null,
        user,
        active ? 'PROMOTION_ACTIVATED' : 'PROMOTION_DEACTIVATED',
        id,
        { reason },
      );
      return row;
    });
  }
}
