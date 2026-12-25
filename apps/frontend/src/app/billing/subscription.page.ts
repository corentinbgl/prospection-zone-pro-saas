import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type {
  BillingCatalog,
  BillingFeature,
  BillingInterval,
  BillingInvoice,
  PlanCode,
  QuotaCode,
} from '@prospection/shared';
import {
  BillingApi,
  billingError,
  money,
  monthlyLabel,
  quotaLabels,
  statusLabels,
} from './billing-api';
interface Quote {
  quoteId: string;
  effectiveAt: string;
  due: number;
  amount: number;
  interval: BillingInterval;
  deferred: boolean;
}
const quotaModules: Partial<Record<QuotaCode, BillingFeature>> = {
  AI_MONTH: 'AI',
  RADAR_ACTIVE: 'RADAR',
  ROUTES_MONTH: 'ROUTES',
};

@Component({
  selector: 'pz-subscription',
  imports: [DatePipe, FormsModule, RouterLink],
  templateUrl: './subscription.page.html',
  styleUrl: './billing.scss',
})
export class SubscriptionPage {
  protected readonly api = inject(BillingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);
  protected readonly account = this.api.account;
  protected readonly catalog = signal<BillingCatalog | null>(null);
  protected readonly invoices = signal<BillingInvoice[]>([]);
  protected readonly quote = signal<Quote | null>(null);
  protected readonly busy = signal(false);
  protected readonly issue = signal('');
  protected readonly message = signal('');
  protected readonly period = signal<BillingInterval>('MONTH');
  protected readonly quotaLabels = quotaLabels;
  protected readonly visibleUsage = computed(() => {
    const account = this.account();
    return (
      account?.usage.filter(
        (quota) =>
          account.plan.code !== 'DECOUVERTE' ||
          quota.code !== 'PROSPECT_MONTH' ||
          quota.limit !== null,
      ) ?? []
    );
  });
  protected planned(code: QuotaCode) {
    return (
      this.account()?.modules.find((module) => module.code === quotaModules[code])?.state ===
      'FUTURE'
    );
  }
  protected readonly statuses = statusLabels;
  protected readonly amount = money;
  protected readonly periodLabel = monthlyLabel;
  protected readonly paidOffers = computed(
    () => this.catalog()?.plans.filter((p) => p.code !== 'DECOUVERTE') ?? [],
  );
  protected readonly checkoutReturn = this.route.snapshot.queryParamMap.get('paiement');
  protected promotion = '';
  private requests = 0;
  private refresh?: ReturnType<typeof setTimeout>;
  constructor() {
    this.destroy.onDestroy(() => clearTimeout(this.refresh));
    effect(() => {
      const org = this.api.org();
      this.quote.set(null);
      this.invoices.set([]);
      this.message.set('');
      this.issue.set('');
      if (org) untracked(() => void this.load(org));
    });
    this.api
      .catalog()
      .then((catalog) => this.catalog.set(catalog))
      .catch((error: unknown) => this.issue.set(billingError(error)));
    if (this.checkoutReturn === 'confirmation') this.poll(0);
  }
  private async load(org: string) {
    const generation = ++this.requests;
    try {
      const data = await this.api.load(true);
      if (generation !== this.requests || org !== this.api.org()) return;
      if (data.owner) {
        const invoices = await this.api.invoices();
        if (generation === this.requests && org === this.api.org()) this.invoices.set(invoices);
      }
    } catch (error) {
      if (generation === this.requests && org === this.api.org())
        this.issue.set(billingError(error));
    }
  }
  private poll(attempt: number) {
    if (attempt >= 12 || this.account()?.source === 'STRIPE') return;
    this.refresh = setTimeout(() => {
      const org = this.api.org();
      if (org) void this.load(org).finally(() => this.poll(attempt + 1));
    }, 2500);
  }
  private async act(fn: () => Promise<void>) {
    if (this.busy()) return;
    const org = this.api.org();
    this.busy.set(true);
    this.issue.set('');
    this.message.set('');
    try {
      await fn();
    } catch (error) {
      if (org === this.api.org()) this.issue.set(billingError(error));
    } finally {
      this.busy.set(false);
    }
  }
  protected select(code: PlanCode) {
    return this.act(async () => {
      if (this.account()?.source === 'STRIPE') {
        this.quote.set(
          await this.api.post<Quote>('change/quote', { code, interval: this.period() }),
        );
      } else {
        const { url } = await this.api.checkout(
          code,
          this.period(),
          this.promotion.trim().toUpperCase(),
        );
        window.location.assign(url);
      }
    });
  }
  protected confirm() {
    const quote = this.quote();
    if (!quote) return;
    return this.act(async () => {
      await this.api.post('change/confirm', { quoteId: quote.quoteId });
      this.quote.set(null);
      this.message.set(
        quote.deferred
          ? 'Changement programmé.'
          : 'Demande transmise à Stripe. Les droits évolueront après confirmation.',
      );
    });
  }
  protected cancel(value: boolean) {
    return this.act(async () => {
      await this.api.post('cancel', { cancel: value });
      this.message.set(
        value ? 'Demande de résiliation transmise.' : 'Demande de reprise transmise.',
      );
      const org = this.api.org();
      if (org) await this.load(org);
    });
  }
  protected portal() {
    return this.act(async () =>
      window.location.assign((await this.api.post<{ url: string }>('portal')).url),
    );
  }
  protected invoice(id: string) {
    return this.act(async () =>
      window.location.assign((await this.api.get<{ url: string }>('invoices/' + id)).url),
    );
  }
  protected recover() {
    return this.act(() => this.api.recovery());
  }
}
