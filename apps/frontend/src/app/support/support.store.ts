import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { Ticket, TicketList, TicketStatus } from '@prospection/shared';
import { firstValueFrom } from 'rxjs';
import { AuthService, requestError } from '../auth.service';
import { BillingApi } from '../billing/billing-api';

@Injectable()
export class SupportStore {
  readonly admin = inject(ActivatedRoute).snapshot.data['admin'] === true;
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly url = this.admin ? '/api/admin/support/tickets' : '/api/support/tickets';
  readonly list = signal<TicketList>({ items: [], hasMore: false });
  readonly selected = signal<Ticket | null>(null);
  readonly creating = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly page = signal(1);
  readonly status = signal<TicketStatus | ''>('');
  readonly email = signal<string | undefined>(undefined);
  subject = '';
  body = '';
  private revision = 0;

  constructor() {
    if (!this.admin) {
      void inject(BillingApi)
        .catalog()
        .then((catalog) => this.email.set(catalog.supportEmail))
        .catch(() => undefined);
    }
    effect(() => {
      const org = this.admin ? null : this.auth.current()?.activeOrganization?.id;
      this.revision++;
      this.reset();
      this.list.set({ items: [], hasMore: false });
      this.busy.set(false);
      this.status.set('');
      this.page.set(1);
      if (this.admin || org) untracked(() => void this.refresh());
      else this.error.set('Sélectionnez une organisation pour accéder au support.');
    });
  }

  private async run(action: (revision: number) => Promise<void>) {
    const revision = ++this.revision;
    this.busy.set(true);
    this.error.set('');
    try {
      await action(revision);
    } catch (error) {
      if (revision !== this.revision) return;
      this.error.set(
        error instanceof HttpErrorResponse && error.status === 409
          ? 'Le ticket a changé. Actualisez-le avant de répondre.'
          : requestError(error, 'Impossible de traiter la demande. Réessayez.'),
      );
    } finally {
      if (revision === this.revision) this.busy.set(false);
    }
  }

  private async loadList(revision: number, page: number, status: TicketStatus | '') {
    const list = await firstValueFrom(
      this.http.get<TicketList>(this.url, {
        params: { page, ...(status ? { status } : {}) },
      }),
    );
    if (revision !== this.revision) return;
    this.list.set(list);
    this.page.set(page);
    this.status.set(status);
  }

  refresh(page = this.page(), status = this.status()) {
    return this.run(async (revision) => {
      await this.loadList(revision, page, status);
      const ticket = this.selected();
      if (ticket && revision === this.revision) {
        const current = await firstValueFrom(this.http.get<Ticket>(this.url + '/' + ticket.id));
        if (revision === this.revision) this.selected.set(current);
      }
    });
  }

  reset() {
    this.selected.set(null);
    this.creating.set(false);
    this.subject = '';
    this.body = '';
    this.error.set('');
  }

  create() {
    this.reset();
    this.creating.set(true);
  }

  open(id: string) {
    return this.run(async (revision) => {
      const ticket = await firstValueFrom(this.http.get<Ticket>(this.url + '/' + id));
      if (revision !== this.revision) return;
      this.reset();
      this.selected.set(ticket);
    });
  }

  send(status?: 'OPEN' | 'CLOSED') {
    if (this.busy()) return;
    const ticket = this.selected();
    const body = this.body.trim();
    if (!status && (!body || (!ticket && !this.subject.trim()))) return;
    return this.run(async (revision) => {
      const request = !ticket
        ? this.http.post<Ticket>(this.url, { subject: this.subject.trim(), body })
        : status
          ? this.http.patch<Ticket>(this.url + '/' + ticket.id, { status, version: ticket.version })
          : this.http.post<Ticket>(this.url + '/' + ticket.id + '/messages', {
              body,
              version: ticket.version,
            });
      const updated = await firstValueFrom(request);
      if (revision !== this.revision) return;
      this.reset();
      this.selected.set(updated);
      await this.loadList(revision, 1, this.status());
    });
  }
}
