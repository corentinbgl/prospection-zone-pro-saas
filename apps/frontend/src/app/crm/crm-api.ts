import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  CallOutcome,
  CrmAppointment,
  CrmList,
  CrmOpportunity,
  CrmReminder,
  ProspectRecord,
  ProspectStatus,
} from '@prospection/shared';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth.service';
import { BillingApi, decodeDownloadError } from '../billing/billing-api';

export interface References {
  prospectLabels: Record<ProspectStatus, string>;
  pipeline: ProspectStatus[];
  callLabels: Record<CallOutcome, string>;
  opportunityLabels: Record<CrmOpportunity['status'], string>;
  appointmentMinutes: number;
}
export interface CrmRecord extends ProspectRecord {
  suppressions: { id: string; channel: string; contact: boolean }[];
  calls: { id: string; outcome: string; calledAt: string; note: string | null }[];
}
export interface EventFeed {
  appointments: CrmAppointment[];
  reminders: CrmReminder[];
}
export interface SessionPreview {
  total: number;
  withPhone: number;
  withoutPhone: number;
  opposed: number;
  unavailable: number;
  alreadyTreated: number;
}

@Injectable({ providedIn: 'root' })
export class CrmApi {
  private readonly http = inject(HttpClient);
  readonly auth = inject(AuthService);
  private readonly billing = inject(BillingApi);
  readonly canAssign = computed(() => this.canManage() && this.billing.permits('ASSIGNMENT'));
  readonly org = computed(() => this.auth.current()?.activeOrganization?.id);
  readonly canEdit = computed(
    () => !!this.org() && this.auth.current()?.activeOrganization?.role !== 'VIEWER',
  );
  readonly canManage = computed(
    () => this.canEdit() && this.auth.current()?.activeOrganization?.role !== 'SALES',
  );

  get<T>(path: string, params: Record<string, string | number> = {}) {
    return firstValueFrom(this.http.get<T>('/api/crm/' + path, { params }));
  }
  post<T>(path: string, body: object = {}) {
    return firstValueFrom(this.http.post<T>('/api/crm/' + path, body));
  }
  patch<T>(path: string, body: object) {
    return firstValueFrom(this.http.patch<T>('/api/crm/' + path, body));
  }
  delete(path: string) {
    return firstValueFrom(this.http.delete('/api/crm/' + path));
  }
  lists(q = '') {
    return this.get<CrmList[]>('lists', q ? { q } : {});
  }
  detail(id: string) {
    return this.get<CrmRecord>('prospects/' + id);
  }
  references() {
    return this.get<References>('references');
  }
  async file(format: 'xlsx' | 'csv', body: object) {
    const org = this.org();
    const file = await firstValueFrom(
      this.http.post('/api/crm/export/' + format, body, { responseType: 'blob' }),
    ).catch(async (error: unknown) => {
      throw await decodeDownloadError(error);
    });
    if (org !== this.org()) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'prospects.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

export function message(error: unknown) {
  if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string')
    return error.error.message;
  if (error instanceof HttpErrorResponse && Array.isArray(error.error?.message))
    return 'Vérifie les champs renseignés.';
  if (error instanceof Error && !(error instanceof HttpErrorResponse)) return error.message;
  return 'Cette opération est momentanément indisponible.';
}

export function localInput(value: string | Date) {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function localInstant(value: string) {
  const d = new Date(value);
  if (!value || !Number.isFinite(d.getTime()) || localInput(d) !== value.slice(0, 16))
    throw new Error('Choisis une date et une heure locales valides.');
  return d.toISOString();
}
export const priorityLabels = { LOW: 'Basse', NORMAL: 'Normale', HIGH: 'Haute' } as const;
export const channelLabels = {
  PHONE: 'Téléphone',
  EMAIL: 'Email',
  ALL: 'Tous les canaux',
} as const;

export class CrmActions {
  protected readonly api = inject(CrmApi);
  protected readonly issue = signal('');
  protected readonly info = signal('');
  protected readonly pending = signal(false);
  protected async run(action: () => Promise<void>) {
    if (this.pending()) return;
    this.pending.set(true);
    this.issue.set('');
    this.info.set('');
    const org = this.api.org();
    try {
      await action();
    } catch (error) {
      if (org === this.api.org()) this.issue.set(message(error));
    } finally {
      this.pending.set(false);
    }
  }
}
