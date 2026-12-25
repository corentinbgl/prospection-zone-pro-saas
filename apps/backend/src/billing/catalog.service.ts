import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  BillingFeature,
  BillingInterval,
  PlanCode,
  PublishedPlan,
  QuotaCode,
} from '@prospection/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { effectiveModules, launchMode } from './modules.js';

export const versionProjection = `p.id,p.code,p.name,p.description,v.version,
  coalesce((SELECT array_agg(f.code ORDER BY f.code) FROM plan_features f WHERE f.version_id=v.id),'{}') AS features,
  coalesce((SELECT jsonb_object_agg(l.code,l.amount) FROM plan_limits l WHERE l.version_id=v.id),'{}') AS limits,
  coalesce((SELECT jsonb_agg(jsonb_build_object('interval',pp.interval,'amount',pp.amount,'currency',pp.currency)
    ORDER BY pp.interval) FROM plan_prices pp WHERE pp.version_id=v.id AND pp.starts_at<=now()),'[]') AS prices`;
export const newestVersion = `JOIN LATERAL (
  SELECT id,version FROM plan_versions WHERE plan_id=p.id ORDER BY version DESC LIMIT 1
) v ON true`;
const featureQuota: Partial<Record<QuotaCode, BillingFeature>> = {
  AI_MONTH: 'AI',
  ROUTES_MONTH: 'ROUTES',
  RADAR_ACTIVE: 'RADAR',
};

export interface BillablePrice {
  id: string;
  planId: string;
  versionId: string;
  version: number;
  code: PlanCode;
  amount: number;
  interval: BillingInterval;
  stripePrice: string | null;
  order: number;
}

@Injectable()
export class Catalog {
  constructor(private readonly database: DataSource) {}
  async published() {
    const plans = await this.database.query<PublishedPlan[]>(
      `SELECT ${versionProjection} FROM plans p ${newestVersion}
       WHERE p.active AND p.public ORDER BY p.display_order,p.code`,
    );
    const modules = (await effectiveModules(this.database.manager)).filter(
      (m) => m.visible !== false && m.state === 'AVAILABLE',
    );
    const visible = new Set(modules.map((m) => m.code));
    if (!launchMode()) return { plans, modules: await effectiveModules(this.database.manager) };
    const descriptions: Record<string, string> = {
      DECOUVERTE: 'Recherchez dans une commune et exportez vos dix premières lignes du mois.',
      STARTER: 'Ciblez plusieurs communes ou une zone sur la carte et exportez vos résultats.',
      PRO: 'Les fonctions Starter et davantage de crédits d’export mensuels.',
    };
    const supportEmail = process.env.SUPPORT_EMAIL?.trim();
    return {
      supportEmail:
        supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail) ? supportEmail : undefined,
      plans: plans
        .filter((p) => p.code !== 'BUSINESS')
        .map((p) => ({
          ...p,
          description: descriptions[p.code] ?? p.description,
          features: p.features.filter((f) => visible.has(f)),
          limits: Object.fromEntries(
            Object.entries(p.limits).filter(([code]) => {
              const feature = featureQuota[code as QuotaCode];
              return !feature || visible.has(feature);
            }),
          ),
        })),
      modules,
    };
  }
  async version(tx: EntityManager, version: string) {
    const [plan] = await tx.query<PublishedPlan[]>(
      `SELECT ${versionProjection} FROM plans p JOIN plan_versions v ON v.plan_id=p.id WHERE v.id=$1`,
      [version],
    );
    if (!plan) throw new NotFoundException('Version de l’offre introuvable.');
    return plan;
  }
  async freeVersion(tx: EntityManager) {
    const [row] = await tx.query<{ id: string }[]>(
      `SELECT v.id FROM plans p ${newestVersion} WHERE p.code='DECOUVERTE'`,
    );
    return row.id;
  }
  async price(tx: EntityManager, code: PlanCode, interval: BillingInterval) {
    if (launchMode() && code === 'BUSINESS') throw new NotFoundException('Tarif indisponible.');
    const [price] = await tx.query<BillablePrice[]>(
      `SELECT pp.id,pp.plan_id AS "planId",v.id AS "versionId",v.version,p.code,pp.amount,
       pp.interval,pp.stripe_price AS "stripePrice",p.display_order AS "order"
       FROM plans p ${newestVersion} JOIN plan_prices pp ON pp.version_id=v.id
       WHERE p.code=$1 AND pp.interval=$2 AND p.active AND p.public AND pp.active AND pp.starts_at<=now() AND pp.amount>0`,
      [code, interval],
    );
    if (!price) throw new NotFoundException('Tarif indisponible.');
    return price;
  }
}
