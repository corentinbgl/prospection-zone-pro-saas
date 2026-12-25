import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  BillingAccount,
  BillingCatalog,
  BillingFeature,
  BillingInterval,
  BillingInvoice,
  PlanCode,
} from '@prospection/shared';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth.service';

@Injectable({ providedIn: 'root' })
export class BillingApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly stored = signal<{ user: string; account: BillingAccount } | null>(null);
  private loadedAt = 0;
  private readonly user = computed(() => this.auth.current()?.user.id);
  readonly org = computed(() => this.auth.current()?.activeOrganization?.id);
  readonly account = computed(() => {
    const stored = this.stored();
    return stored && stored.user === this.user() && stored.account.organizationId === this.org()
      ? stored.account
      : null;
  });
  private request?: { user: string; org: string; promise: Promise<BillingAccount> };
  catalog() {
    return firstValueFrom(this.http.get<BillingCatalog>('/api/billing/catalog'));
  }
  load(fresh = false) {
    const org = this.org();
    const existing = this.account();
    const user = this.user();
    if (!org || !user) return Promise.reject(new Error('Sélectionnez une organisation.'));
    if (this.request?.org === org && this.request.user === user) return this.request.promise;
    if (existing && !fresh && Date.now() - this.loadedAt < 15_000) return Promise.resolve(existing);
    const promise = this.get<BillingAccount>('account')
      .then((value) => {
        if (value.organizationId === this.org() && user === this.user()) {
          this.loadedAt = Date.now();
          this.stored.set({ user, account: value });
        }
        return value;
      })
      .finally(() => {
        if (this.request?.promise === promise) this.request = undefined;
      });
    this.request = { user, org, promise };
    return promise;
  }
  permits(code: BillingFeature) {
    return this.account()?.features.includes(code) ?? false;
  }
  get<T>(path: string) {
    return firstValueFrom(this.http.get<T>('/api/billing/' + path));
  }
  post<T>(path: string, body: object = {}) {
    return firstValueFrom(this.http.post<T>('/api/billing/' + path, body));
  }
  checkout(code: PlanCode, interval: BillingInterval, promotion: string) {
    return this.post<{ url: string }>('checkout', {
      code,
      interval,
      promotion: promotion || undefined,
    });
  }
  invoices() {
    return this.get<BillingInvoice[]>('invoices');
  }
  admin<T>(path: string, params: Record<string, string | number> = {}) {
    return firstValueFrom(this.http.get<T>('/api/admin/billing/' + path, { params }));
  }
  mutate<T>(path: string, body: object, patch = false) {
    const url = '/api/admin/billing/' + path;
    return firstValueFrom(
      patch ? this.http.patch<T>(url, body) : this.http.post<T>(url, body),
    ).then((result) => {
      this.loadedAt = 0;
      return result;
    });
  }
  async recovery() {
    const org = this.org();
    const blob = await firstValueFrom(
      this.http.post('/api/billing/recovery', {}, { responseType: 'blob' }),
    );
    if (org !== this.org()) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'donnees-commerciales.ndjson';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}
export function billingError(error: unknown): string {
  if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string')
    return error.error.message;
  if (error instanceof HttpErrorResponse && Array.isArray(error.error?.message))
    return 'Vérifiez les champs renseignés.';
  return error instanceof Error && !(error instanceof HttpErrorResponse)
    ? error.message
    : 'Facturation momentanément indisponible.';
}
export async function decodeDownloadError(error: unknown) {
  if (!(error instanceof HttpErrorResponse) || !(error.error instanceof Blob)) return error;
  try {
    const body = JSON.parse(await error.error.text()) as unknown;
    return new HttpErrorResponse({
      error: body,
      status: error.status,
      statusText: error.statusText,
      url: error.url ?? undefined,
    });
  } catch {
    return error;
  }
}
export const quotaLabels = {
  USERS: 'Utilisateurs',
  SEARCH_DAY: 'Recherches par jour',
  PROSPECT_MONTH: 'Prospects par mois',
  PROSPECT_TOTAL: 'Prospects cumulés',
  EXPORT_MONTH: 'Lignes exportées par mois',
  AI_MONTH: 'Demandes IA',
  ROUTES_MONTH: 'Tournées optimisées',
  RADAR_ACTIVE: 'Alertes Radar actives',
};
export const statusLabels: Record<string, string> = {
  FREE: 'Gratuit',
  GIFT: 'Accès offert',
  TRIAL: 'Essai',
  ACTIVE: 'Actif',
  PENDING: 'Paiement en attente',
  PAST_DUE: 'Paiement à régulariser',
  CANCEL_SCHEDULED: 'Résiliation programmée',
  EXPIRED: 'Expiré',
  SUSPENDED: 'Suspendu',
  INACTIVE: 'Désactivé',
  open: 'À payer',
  paid: 'Payée',
  void: 'Annulée',
  uncollectible: 'Irrécouvrable',
  draft: 'Brouillon',
};
export const monthlyLabel = (interval: BillingInterval) => (interval === 'MONTH' ? 'mois' : 'an');
export const money = (cents: number) =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(cents / 100) + ' €';
