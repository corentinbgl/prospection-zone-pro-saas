import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { SearchJob } from '@prospection/shared';
import { firstValueFrom } from 'rxjs';
import { BillingApi } from '../billing/billing-api';
import { SearchApi } from './search-api';

@Component({
  imports: [RouterLink, DatePipe],
  template: `
    <header class="page-header">
      <h1>{{ exports ? 'Exports' : 'Historique des recherches' }}</h1>
      <a class="button primary" routerLink="/app/recherche">Nouvelle recherche</a>
    </header>
    <section class="surface setup-panel">
      @if (exports) {
        <p>Ouvrez une recherche pour sélectionner les établissements à télécharger.</p>
      }
      @if (error()) {
        <p role="alert">L’historique est momentanément indisponible.</p>
      }
      <ul>
        @for (row of rows(); track row.id) {
          <li>
            <a routerLink="/app/recherche" [queryParams]="{ recherche: row.id }">
              {{ row.createdAt | date: 'short' }} · {{ row.establishments }} établissements
            </a>
          </li>
        } @empty {
          <li>Aucune recherche récente.</li>
        }
      </ul>
    </section>
  `,
})
export class SearchHistoryPage {
  private readonly api = inject(SearchApi);
  private readonly billing = inject(BillingApi);
  protected readonly exports = inject(ActivatedRoute).snapshot.data['exports'] === true;
  protected readonly rows = signal<SearchJob[]>([]);
  protected readonly error = signal(false);
  constructor() {
    effect(() => {
      const org = this.billing.org();
      this.rows.set([]);
      this.error.set(false);
      if (org)
        void firstValueFrom(this.api.history())
          .then((rows) => {
            if (this.billing.org() === org) this.rows.set(rows);
          })
          .catch(() => {
            if (this.billing.org() === org) this.error.set(true);
          });
    });
  }
}
