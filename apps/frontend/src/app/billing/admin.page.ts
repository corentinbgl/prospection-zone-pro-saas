import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import type { BillingCatalog, BillingFeature, PlanCode, QuotaCode } from '@prospection/shared';
import { BillingApi, billingError, money, quotaLabels, statusLabels } from './billing-api';

type Grant = {
  id: string;
  plan?: string;
  code?: QuotaCode;
  amount?: number;
  reason: string;
  endsAt: string | null;
  revokedAt: string | null;
};
interface AdminRow {
  id: string;
  name?: string;
  code?: string;
  plan?: PlanCode;
  status?: string;
  role?: string;
  email?: string;
  owner?: string;
  organizations?: string;
  organizationStatus?: string;
  source?: string;
  version?: number;
  public?: boolean;
  active?: boolean;
  order?: number;
  description?: string;
  monthly?: number;
  yearly?: number;
  createdAt?: string;
  lastLoginAt?: string;
  periodEnd?: string;
  syncedAt?: string;
  issuedAt?: string;
  endsAt?: string;
  startsAt?: string;
  amount?: number;
  currency?: string;
  paid?: number;
  refunded?: number;
  members?: number;
  usage?: number;
  number?: string;
  action?: string;
  actor?: string;
  target?: string;
  kind?: string;
  total?: number;
  linked?: boolean;
  used?: number;
  months?: number;
  maxUses?: number;
  expiresAt?: string;
  discount?: number;
  failedEvents?: number;
  stripePrices?: number;
  portalReady?: boolean;
  stripeLinked?: boolean;
  grants?: Grant[];
  features?: BillingFeature[];
  limits?: Partial<Record<QuotaCode, number>>;
  prices?: { interval: 'MONTH' | 'YEAR'; amount: number }[];
}
interface PageData {
  rows: AdminRow[];
  next: boolean;
  page: number;
  mode: string;
  stripeConfigured: boolean;
  apiVersion: string;
}
interface Dashboard {
  users: number;
  organizations: number;
  free: number;
  subscribers: number;
  gifts: number;
  trials: number;
  overdue: number;
  cancellations: number;
  mrr: number;
  arr: number;
  invoiced: number;
  collected: number;
  refunded: number;
  distribution: { code: string; name: string; total: number }[];
  usage: { code: QuotaCode; total: number }[];
}
const labels = {
  dashboard: 'Super administration',
  users: 'Utilisateurs',
  organizations: 'Organisations',
  plans: 'Offres',
  subscriptions: 'Abonnements',
  payments: 'Paiements et factures',
  promotions: 'Promotions',
  usage: 'Consommation',
  logs: 'Journaux de facturation',
  configuration: 'Configuration',
};
const codes: PlanCode[] = ['DECOUVERTE', 'STARTER', 'PRO', 'BUSINESS'];
const quotas = Object.keys(quotaLabels) as QuotaCode[];
type Section = keyof typeof labels;
interface PlanEditor {
  code: PlanCode;
  name: string;
  description: string;
  active: boolean;
  public: boolean;
  order: number;
  monthly: number;
  yearly?: number;
  features: BillingFeature[];
  limits: Partial<Record<QuotaCode, number>>;
  reason: string;
}

@Component({
  selector: 'pz-billing-admin',
  imports: [DatePipe, FormsModule],
  templateUrl: './admin.page.html',
  styleUrl: './billing.scss',
})
export class BillingAdminPage {
  private readonly api = inject(BillingApi);
  protected readonly section = (inject(ActivatedRoute).snapshot.data['section'] ??
    'dashboard') as Section;
  protected readonly title = labels[this.section];
  protected readonly page = signal<PageData | null>(null);
  protected readonly stats = signal<Dashboard | null>(null);
  protected readonly catalog = signal<BillingCatalog | null>(null);
  protected readonly issue = signal('');
  protected readonly message = signal('');
  protected readonly busy = signal(false);
  protected readonly selected = signal<AdminRow | null>(null);
  protected readonly edit = signal<PlanEditor | null>(null);
  protected readonly mode = signal<'offer' | 'credit' | 'status' | 'revoke' | null>(null);
  protected readonly codes = codes;
  protected readonly quotaKeys = quotas;
  protected readonly quotas = quotaLabels;
  protected readonly statuses = statusLabels;
  protected readonly amount = money;
  protected q = '';
  protected status = '';
  protected plan = '';
  protected reason = '';
  protected giftPlan: 'STARTER' | 'PRO' | 'BUSINESS' = 'PRO';
  protected creditCode: QuotaCode = 'PROSPECT_MONTH';
  protected creditAmount = 100;
  protected expiry = '';
  protected startDate = '';
  protected indefinite = false;
  protected revokeId = '';
  protected promotion = {
    code: '',
    plan: 'PRO' as PlanCode,
    discount: 1000,
    months: 12,
    maxUses: 50,
    expiresAt: '',
    reason: '',
  };
  protected readonly summaryCards = computed(() => {
    const s = this.stats();
    if (!s) return [];
    return [
      { label: 'Utilisateurs', value: s.users },
      { label: 'Organisations', value: s.organizations },
      { label: 'Gratuites', value: s.free },
      { label: 'Payantes actives', value: s.subscribers },
      { label: 'Accès offerts', value: s.gifts },
      { label: 'Essais', value: s.trials },
      { label: 'Impayés', value: s.overdue },
      { label: 'Résiliations', value: s.cancellations },
      { label: 'MRR contractuel', value: money(s.mrr) },
      { label: 'ARR contractuel', value: money(s.arr) },
      { label: 'Facturé', value: money(s.invoiced) },
      { label: 'Encaissé', value: money(s.collected) },
      { label: 'Remboursé', value: money(s.refunded) },
    ];
  });
  constructor() {
    void this.load();
    if (this.section === 'plans')
      void this.api
        .catalog()
        .then((c) => this.catalog.set(c))
        .catch(() => undefined);
  }
  protected load(page = 1) {
    return this.work(async () => {
      if (this.section === 'dashboard')
        this.stats.set(await this.api.admin<Dashboard>('dashboard'));
      else await this.list(page);
    });
  }
  private async list(page = 1) {
    const params: Record<string, string | number> = { page };
    if (this.q.trim()) params['q'] = this.q.trim();
    if (this.plan) params['plan'] = this.plan;
    if (this.status) params['status'] = this.status;
    this.page.set(await this.api.admin<PageData>('data/' + this.section, params));
  }
  private async work(action: () => Promise<void>) {
    if (this.busy()) return;
    this.issue.set('');
    this.message.set('');
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      this.issue.set(billingError(error));
    } finally {
      this.busy.set(false);
    }
  }
  protected open(row: AdminRow, mode: 'offer' | 'credit' | 'status' | 'revoke', id = '') {
    this.selected.set(row);
    this.mode.set(mode);
    this.reason = '';
    this.revokeId = id;
    this.expiry = '';
    this.startDate = '';
    this.indefinite = false;
  }
  protected close() {
    this.mode.set(null);
    this.selected.set(null);
    this.edit.set(null);
  }
  private toInstant(value: string) {
    return value ? new Date(value).toISOString() : undefined;
  }
  protected save() {
    const row = this.selected(),
      mode = this.mode();
    if (!row || !mode) return;
    return this.work(async () => {
      const reason = this.reason.trim();
      if (mode === 'offer')
        await this.api.mutate('grants/offers', {
          organizationId: row.id,
          code: this.giftPlan,
          startsAt: this.toInstant(this.startDate),
          endsAt: this.toInstant(this.expiry),
          indefinite: this.indefinite,
          reason,
        });
      if (mode === 'credit')
        await this.api.mutate('grants/credits', {
          organizationId: row.id,
          code: this.creditCode,
          amount: this.creditAmount,
          endsAt: this.toInstant(this.expiry),
          reason,
        });
      if (mode === 'status')
        await this.api.mutate(
          (this.section === 'users' ? 'users/' : 'organizations/') + row.id,
          {
            status:
              (this.section === 'users' ? row.status : row.organizationStatus) === 'ACTIVE'
                ? 'INACTIVE'
                : 'ACTIVE',
            reason,
          },
          true,
        );
      if (mode === 'revoke')
        await this.api.mutate('grants/' + this.revokeId + '/revoke', { reason });
      this.close();
      await this.list(this.page()?.page);
      this.message.set('Modification enregistrée.');
    });
  }
  protected reconcile(id: string) {
    return this.work(async () => {
      await this.api.mutate('organizations/' + id + '/reconcile', {});
      await this.list(this.page()?.page);
      this.message.set('Réconciliation effectuée.');
    });
  }
  protected editPlan(row: AdminRow) {
    this.edit.set({
      code: row.code as PlanCode,
      name: row.name ?? '',
      description: row.description ?? '',
      active: !!row.active,
      public: !!row.public,
      order: row.order ?? 0,
      monthly: row.prices?.find((p) => p.interval === 'MONTH')?.amount ?? 0,
      yearly: row.prices?.find((p) => p.interval === 'YEAR')?.amount,
      features: [...(row.features ?? [])],
      limits: { ...row.limits },
      reason: '',
    });
  }
  protected toggleFeature(code: BillingFeature, value: boolean) {
    const editor = this.edit();
    if (!editor) return;
    editor.features = value
      ? [...editor.features, code]
      : editor.features.filter((feature) => feature !== code);
  }
  protected publish() {
    const editor = this.edit();
    if (!editor) return;
    return this.work(async () => {
      const { code, limits, ...input } = editor;
      const rules = this.quotaKeys.flatMap((key) =>
        limits[key] === undefined || limits[key] === null
          ? []
          : [{ code: key, amount: limits[key] }],
      );
      await this.api.mutate('plans/' + code + '/versions', { ...input, limits: rules });
      this.edit.set(null);
      await this.list();
      this.message.set('Nouvelle version de l’offre publiée.');
    });
  }
  protected founder() {
    this.promotion = {
      code: 'FONDATEUR',
      plan: 'PRO',
      discount: 1000,
      months: 12,
      maxUses: 50,
      expiresAt: '',
      reason: '',
    };
  }
  protected createPromo() {
    return this.work(async () => {
      await this.api.mutate('promotions', {
        ...this.promotion,
        code: this.promotion.code.toUpperCase().trim(),
        expiresAt: this.toInstant(this.promotion.expiresAt),
      });
      this.promotion.code = '';
      await this.list();
      this.message.set('Brouillon de promotion enregistré.');
    });
  }
  protected togglePromo(row: AdminRow) {
    if (!this.reason.trim()) {
      this.issue.set('Indiquez le motif de la modification.');
      return;
    }
    return this.work(async () => {
      await this.api.mutate(
        'promotions/' + row.id,
        { active: !row.active, reason: this.reason.trim() },
        true,
      );
      this.reason = '';
      await this.list();
      this.message.set('État de la promotion enregistré.');
    });
  }
  protected syncPromo(row: AdminRow) {
    return this.work(async () => {
      await this.api.mutate('promotions/' + row.id + '/sync', {});
      await this.list();
      this.message.set('Promotion synchronisée en mode test.');
    });
  }
}
