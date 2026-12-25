import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type {
  BillingCatalog,
  BillingInterval,
  PublishedPlan,
  QuotaCode,
} from '@prospection/shared';
import { Icon, PageHeader, StatusBadge } from '../design/primitives';
import { BillingApi, money } from '../billing/billing-api';

@Component({
  selector: 'app-pricing-grid',
  imports: [Icon, RouterLink, StatusBadge],
  templateUrl: './pricing-grid.html',
})
export class PricingGrid {
  readonly preview = input(false);
  protected readonly period = signal<BillingInterval>('MONTH');
  protected readonly data = signal<BillingCatalog | null>(null);
  protected readonly failed = signal(false);
  protected readonly plans = computed(() => this.data()?.plans ?? []);
  protected readonly modules = computed(() => this.data()?.modules ?? []);
  protected readonly amount = money;
  private readonly comparisonRows = [
    { key: 'USERS', label: 'Utilisateurs' },
    { key: 'SEARCH_DAY', label: 'Recherches par jour' },
    { key: 'PROSPECT_MONTH', label: 'Nouveaux SIRET exportables par mois' },
    { key: 'PROSPECT_TOTAL', label: 'Prospects cumulés' },
    { key: 'EXPORT_MONTH', label: 'Lignes exportables par mois' },
    { key: 'AI_MONTH', label: 'Demandes IA par mois' },
    { key: 'ROUTES_MONTH', label: 'Tournées optimisées par mois' },
    { key: 'RADAR_ACTIVE', label: 'Alertes Radar actives' },
  ] as const;
  protected get comparison() {
    const modules: Partial<Record<QuotaCode, string>> = {
      AI_MONTH: 'AI',
      ROUTES_MONTH: 'ROUTES',
      RADAR_ACTIVE: 'RADAR',
    };
    return this.comparisonRows.filter(
      (row) =>
        !modules[row.key] ||
        this.modules().some(
          (m) => m.code === modules[row.key] && (!m.audience || m.state === 'AVAILABLE'),
        ),
    );
  }
  constructor() {
    void inject(BillingApi)
      .catalog()
      .then((data) => this.data.set(data))
      .catch(() => this.failed.set(true));
  }
  protected price(plan: PublishedPlan) {
    return plan.prices.find((row) => row.interval === this.period())?.amount ?? 0;
  }
  protected savings(plan: PublishedPlan) {
    const monthly = plan.prices.find((row) => row.interval === 'MONTH')?.amount ?? 0;
    const yearly = plan.prices.find((row) => row.interval === 'YEAR')?.amount;
    return yearly === undefined ? 0 : Math.max(0, monthly * 12 - yearly);
  }
  protected limit(plan: PublishedPlan, code: QuotaCode) {
    const value = plan.limits[code];
    if (value === undefined)
      return code === 'EXPORT_MONTH' && plan.limits.PROSPECT_MONTH !== undefined
        ? 'Selon les crédits SIRET'
        : code === 'SEARCH_DAY' || code === 'EXPORT_MONTH'
          ? 'Sans quota dédié'
          : '—';
    const number = new Intl.NumberFormat('fr-FR').format(value).replaceAll('\u202f', ' ');
    switch (code) {
      case 'USERS':
        return number + (value === 1 ? ' utilisateur' : ' utilisateurs');
      case 'SEARCH_DAY':
        return number + ' recherches par jour';
      case 'PROSPECT_MONTH':
        return number + ' nouveaux SIRET exportables par mois';
      case 'PROSPECT_TOTAL':
        return number + ' prospects cumulés';
      case 'EXPORT_MONTH':
        return number + ' lignes par mois';
      default:
        return number;
    }
  }
  protected points(plan: PublishedPlan) {
    const tags = [
      this.limit(plan, 'USERS'),
      this.limit(plan, plan.code === 'DECOUVERTE' ? 'PROSPECT_TOTAL' : 'PROSPECT_MONTH'),
    ];
    if (plan.code === 'DECOUVERTE')
      tags.push(this.limit(plan, 'SEARCH_DAY'), this.limit(plan, 'EXPORT_MONTH'));
    else tags.push('Carte interactive, recherche avancée et historique');
    return tags;
  }
}
@Component({
  selector: 'app-pricing-page',
  imports: [PageHeader, PricingGrid],
  template: `<main class="site-section site-container" id="contenu">
    <app-page-header
      title="Tarifs"
      description="Comparez les offres, les quotas et les fonctionnalités disponibles."
    />
    <app-pricing-grid />
  </main>`,
})
export class PricingPage {}
