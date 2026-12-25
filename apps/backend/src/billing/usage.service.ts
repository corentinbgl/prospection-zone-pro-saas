import { HttpException, Injectable } from '@nestjs/common';
import type { QuotaCode, QuotaView } from '@prospection/shared';
import type { EntityManager } from 'typeorm';
import { Entitlements, type EffectiveAccess } from './entitlements.service.js';
import { anchoredMonth, type Window } from './periods.js';

export class QuotaExceeded extends HttpException {
  constructor(
    readonly quota: QuotaView,
    readonly requested: number,
  ) {
    const renews = quota.renewsAt
      ? new Intl.DateTimeFormat('fr-FR', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Europe/Paris',
        }).format(new Date(quota.renewsAt))
      : null;
    super(
      {
        code: 'QUOTA_EXCEEDED',
        quota,
        requested,
        message:
          'Quota atteint. ' +
          quota.used +
          ' utilisés sur ' +
          quota.limit +
          '. Il reste ' +
          quota.remaining +
          ' pour cette opération.' +
          (renews ? ' Renouvellement le ' + renews + '.' : ''),
      },
      429,
    );
  }
}

@Injectable()
export class Usage {
  constructor(private readonly rights: Entitlements) {}
  private async civil(tx: EntityManager, kind: 'DAY' | 'MONTH', at: Date): Promise<Window> {
    const [window] = await tx.query<{ start: Date; end: Date }[]>(
      `SELECT (moment AT TIME ZONE 'Europe/Paris') AS start,
        ((moment+CASE WHEN $1='DAY' THEN interval '1 day' ELSE interval '1 month' END) AT TIME ZONE 'Europe/Paris') AS "end"
        FROM (SELECT date_trunc(lower($1),$2::timestamptz AT TIME ZONE 'Europe/Paris') AS moment) dates`,
      [kind, at],
    );
    return { kind, ...window };
  }
  private window(tx: EntityManager, access: EffectiveAccess, kind: 'DAY' | 'MONTH' | 'TOTAL') {
    const { now, usageAnchor } = access.subscription;
    if (kind === 'TOTAL') return Promise.resolve<Window>({ kind, start: new Date(0), end: null });
    if (kind === 'MONTH' && usageAnchor) return Promise.resolve(anchoredMonth(usageAnchor, now));
    return this.civil(tx, kind, now);
  }
  private async period(tx: EntityManager, org: string, window: Window) {
    const [row] = await tx.query<{ id: string }[]>(
      `INSERT INTO usage_periods(organization_id,kind,starts_at,ends_at)
      VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,kind,starts_at)
      DO UPDATE SET ends_at=excluded.ends_at RETURNING id`,
      [org, window.kind, window.start, window.end],
    );
    return row.id;
  }
  private kind(code: QuotaCode) {
    return code === 'SEARCH_DAY' ? 'DAY' : code === 'PROSPECT_TOTAL' ? 'TOTAL' : 'MONTH';
  }
  async view(
    tx: EntityManager,
    org: string,
    access: EffectiveAccess,
    code: QuotaCode,
  ): Promise<QuotaView> {
    const window = await this.window(tx, access, this.kind(code));
    const [count] =
      code === 'USERS'
        ? await tx.query<{ total: number }[]>(
            `SELECT count(*)::int AS total FROM organization_members m JOIN users u ON u.id=m.user_id
         WHERE m.organization_id=$1 AND m.status='ACTIVE' AND u.status='ACTIVE'`,
            [org],
          )
        : code === 'PROSPECT_TOTAL'
          ? await tx.query<{ total: number }[]>(
              'SELECT count(*)::int AS total FROM prospect_credit_registry WHERE organization_id=$1',
              [org],
            )
          : await tx.query<{ total: number }[]>(
              `SELECT c.total FROM usage_counters c JOIN usage_periods p ON p.id=c.period_id AND p.organization_id=c.organization_id
           WHERE c.organization_id=$1 AND p.kind=$2 AND p.starts_at=$3 AND c.code=$4`,
              [org, window.kind, window.start, code],
            );
    const base = access.plan.limits[code];
    const limit = base === undefined ? null : base + (access.credits[code] ?? 0);
    const used = count?.total ?? 0;
    return {
      code,
      limit,
      used,
      remaining: limit === null ? null : Math.max(0, limit - used),
      renewsAt:
        code === 'USERS' || code === 'RADAR_ACTIVE' ? null : (window.end?.toISOString() ?? null),
    };
  }
  async snapshot(tx: EntityManager, org: string, access: EffectiveAccess) {
    const codes = new Set<QuotaCode>([
      'USERS',
      'SEARCH_DAY',
      'PROSPECT_MONTH',
      'EXPORT_MONTH',
      ...(Object.keys(access.plan.limits) as QuotaCode[]),
    ]);
    const values: QuotaView[] = [];
    for (const code of codes) values.push(await this.view(tx, org, access, code));
    return values;
  }
  check(quota: QuotaView, amount: number) {
    if (amount > 0 && quota.remaining !== null && amount > quota.remaining)
      throw new QuotaExceeded(quota, amount);
  }
  private async record(
    tx: EntityManager,
    org: string,
    user: string | null,
    access: EffectiveAccess,
    code: QuotaCode,
    entries: { key: string; quantity: number; siret?: string }[],
    resource?: string,
  ) {
    if (!entries.length) return;
    const period = await this.period(tx, org, await this.window(tx, access, this.kind(code)));
    await tx.query(
      `WITH added AS (
      INSERT INTO usage_events(organization_id,user_id,period_id,code,quantity,resource_id,siret,event_key)
      SELECT $1,$2,$3,$4,e.quantity,$6,e.siret,e.key FROM jsonb_to_recordset($5::jsonb) e(key text,quantity int,siret text)
      ON CONFLICT(organization_id,period_id,code,event_key) DO NOTHING RETURNING quantity
     ) INSERT INTO usage_counters(organization_id,period_id,code,total)
     SELECT $1,$3,$4,sum(quantity)::int FROM added HAVING count(*)>0
     ON CONFLICT(organization_id,period_id,code) DO UPDATE SET total=usage_counters.total+excluded.total`,
      [org, user, period, code, JSON.stringify(entries), resource ?? null],
    );
  }
  async search(tx: EntityManager, org: string, user: string, job: string) {
    const access = await this.rights.authorize(org, 'SEARCH', tx);
    this.check(await this.view(tx, org, access, 'SEARCH_DAY'), 1);
    await this.record(tx, org, user, access, 'SEARCH_DAY', [{ key: job, quantity: 1 }], job);
  }
  async route(tx: EntityManager, org: string, user: string, job: string, route: string) {
    await this.rights.lock(tx, org);
    const access = await this.rights.authorize(org, 'ROUTES', tx);
    this.check(await this.view(tx, org, access, 'ROUTES_MONTH'), 1);
    await this.record(tx, org, user, access, 'ROUTES_MONTH', [{ key: job, quantity: 1 }], route);
  }
  async acquire(
    tx: EntityManager,
    org: string,
    user: string,
    sirets: string[],
    via: 'CRM' | 'IMPORT' | 'EXPORT',
    key?: string,
  ) {
    await this.rights.lock(tx, org);
    const access = await this.rights.authorize(
      org,
      via === 'EXPORT' ? 'EXPORT' : via === 'IMPORT' ? 'IMPORT' : 'CRM',
      tx,
    );
    const ids = [...new Set(sirets)];
    if (!ids.length) return;
    const pending = await this.acquisition(tx, org, access, ids);
    const fresh = pending.filter((row) => row.fresh);
    const billable = pending.filter((row) => row.month && (via !== 'EXPORT' || !row.owned));
    if (via === 'EXPORT') this.check(await this.view(tx, org, access, 'EXPORT_MONTH'), ids.length);
    this.check(await this.view(tx, org, access, 'PROSPECT_TOTAL'), fresh.length);
    this.check(await this.view(tx, org, access, 'PROSPECT_MONTH'), billable.length);
    if (fresh.length) {
      await tx.query(
        `INSERT INTO prospect_credit_registry(organization_id,siret)
       SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING`,
        [org, fresh.map((row) => row.siret)],
      );
    }
    await this.record(
      tx,
      org,
      user,
      access,
      'PROSPECT_MONTH',
      billable.map(({ siret }) => ({ key: siret, quantity: 1, siret })),
      key,
    );
    if (via === 'EXPORT' && key)
      await this.record(
        tx,
        org,
        user,
        access,
        'EXPORT_MONTH',
        [{ key, quantity: ids.length }],
        key,
      );
  }
  private async acquisition(
    tx: EntityManager,
    org: string,
    access: EffectiveAccess,
    ids: string[],
  ) {
    const monthly = await this.window(tx, access, 'MONTH');
    return tx.query<{ siret: string; fresh: boolean; month: boolean; owned: boolean }[]>(
      `SELECT selected.siret,r.siret IS NULL AS fresh,e.id IS NULL AS month,p.id IS NOT NULL AS owned
       FROM unnest($2::text[]) AS selected(siret) LEFT JOIN prospect_credit_registry r ON r.organization_id=$1 AND r.siret=selected.siret
       LEFT JOIN prospects p ON p.organization_id=$1 AND p.siret=selected.siret
       LEFT JOIN usage_periods w ON w.organization_id=$1 AND w.kind='MONTH' AND w.starts_at=$3
       LEFT JOIN usage_events e ON e.organization_id=$1 AND e.period_id=w.id AND e.code='PROSPECT_MONTH' AND e.event_key=selected.siret`,
      [org, ids, monthly.start],
    );
  }
  async quoteExport(tx: EntityManager, org: string, ids: string[]) {
    const access = await this.rights.authorize(org, 'EXPORT', tx);
    const rows = await this.acquisition(tx, org, access, ids);
    const quotas = [
      await this.view(tx, org, access, 'EXPORT_MONTH'),
      await this.view(tx, org, access, 'PROSPECT_MONTH'),
      await this.view(tx, org, access, 'PROSPECT_TOTAL'),
    ];
    const amounts = [
      ids.length,
      rows.filter((r) => r.month && !r.owned).length,
      rows.filter((r) => r.fresh).length,
    ];
    return {
      rows: ids.length,
      newCredits: quotas[1].limit === null ? 0 : amounts[1],
      quotas: quotas.map((q, i) => ({ ...q, requested: amounts[i] })),
    };
  }
  async anchor(tx: EntityManager, org: string, access: EffectiveAccess, at: Date) {
    if (access.subscription.usageAnchor) return;
    const before = await this.window(tx, access, 'MONTH');
    const next = anchoredMonth(at, at);
    if (+before.start !== +next.start) {
      const current = await this.period(tx, org, next);
      await tx.query(
        `WITH moved AS (
        INSERT INTO usage_events(organization_id,user_id,period_id,code,quantity,resource_id,siret,event_key,happened_at)
        SELECT e.organization_id,e.user_id,$3,e.code,e.quantity,e.resource_id,e.siret,e.event_key,e.happened_at
        FROM usage_events e JOIN usage_periods p ON p.id=e.period_id AND p.organization_id=e.organization_id
        WHERE e.organization_id=$1 AND p.kind='MONTH' AND p.starts_at=$2
        ON CONFLICT(organization_id,period_id,code,event_key) DO NOTHING RETURNING code,quantity
      ) INSERT INTO usage_counters(organization_id,period_id,code,total)
        SELECT $1,$3,code,sum(quantity)::int FROM moved GROUP BY code
        ON CONFLICT(organization_id,period_id,code) DO UPDATE SET total=usage_counters.total+excluded.total`,
        [org, before.start, current],
      );
    }
    await tx.query('UPDATE subscriptions SET usage_anchor=$2 WHERE organization_id=$1', [org, at]);
  }
  async billingPeriod(tx: EntityManager, org: string, start: Date, end: Date) {
    await this.period(tx, org, { kind: 'BILLING', start, end });
  }
}
