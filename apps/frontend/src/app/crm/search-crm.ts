import { Component, effect, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { BusinessResult, CrmBatch, CrmList } from '@prospection/shared';
import { CrmActions } from './crm-api';
import type { ResultFilters } from '../search/search-api';
@Component({
  selector: 'pz-search-crm',
  imports: [FormsModule],
  styleUrl: './crm.scss',
  template: `
    @if (api.canEdit()) {
      <details class="crm-details">
        <summary>Ajouter au CRM</summary>
        <div class="crm-fields">
          <label
            >Destination<select [(ngModel)]="listId">
              <option value="">Sans liste</option>
              @for (list of lists(); track list.id) {
                <option [value]="list.id">{{ list.name }}</option>
              }
            </select></label
          >
          @if (api.canManage()) {
            <label
              >Ou créer une liste<input
                [(ngModel)]="name"
                maxlength="100"
                placeholder="Nom de la nouvelle liste"
            /></label>
          }
        </div>
        <div class="crm-actions">
          <button
            type="button"
            class="button secondary"
            [disabled]="pending() || (!selected().length && !all())"
            (click)="add(all() ? 'filtered' : 'selected', selected())"
          >
            Ajouter la sélection au CRM
          </button>
          <button
            type="button"
            class="button primary"
            [disabled]="pending() || !total()"
            (click)="add('filtered', [])"
          >
            Ajouter tous les résultats filtrés
          </button>
        </div>
      </details>
    }
    @if (issue()) {
      <p role="alert" class="crm-error">{{ issue() }}</p>
    }
    @if (info()) {
      <p role="status" class="crm-info">{{ info() }}</p>
    }
  `,
})
export class SearchCrm extends CrmActions {
  readonly rows = input<BusinessResult[]>([]);
  readonly selected = input<string[]>([]);
  readonly all = input(false);
  readonly total = input(0);
  readonly job = input.required<string>();
  readonly filters = input.required<ResultFilters>();
  readonly presence = signal<Record<string, string>>({});
  protected readonly lists = signal<CrmList[]>([]);
  protected listId = '';
  protected name = '';
  private revision = 0;
  constructor() {
    super();
    effect(() => {
      const org = this.api.org();
      this.lists.set([]);
      this.listId = '';
      this.name = '';
      this.info.set('');
      if (org) void this.loadLists(org);
    });
    effect(() => {
      const org = this.api.org();
      const ids = this.rows().map((row) => row.establishment.siret);
      this.presence.set({});
      const version = ++this.revision;
      if (org && ids.length) void this.loadPresence(ids, version);
    });
  }
  private async loadLists(org: string) {
    try {
      const lists = await this.api.lists();
      if (org === this.api.org()) this.lists.set(lists);
    } catch {
      /* CRM actions report their own errors. */
    }
  }
  private async loadPresence(sirets: string[], version: number) {
    try {
      const rows = await this.api.post<{ id: string; siret: string }[]>('presence', { sirets });
      if (version === this.revision)
        this.presence.set(Object.fromEntries(rows.map((row) => [row.siret, row.id])));
    } catch {
      /* Search remains available if presence cannot be loaded. */
    }
  }
  canAdd() {
    return this.api.canEdit();
  }
  busy() {
    return this.pending();
  }
  add(scope: 'selected' | 'filtered', sirets: string[]) {
    return this.run(async () => {
      const org = this.api.org();
      const job = this.job();
      const result = await this.api.post<CrmBatch>('search/' + job, {
        ...this.filters(),
        scope,
        sirets: scope === 'selected' ? sirets : undefined,
        listId: this.name.trim() ? undefined : this.listId || undefined,
        listName: this.name.trim() || undefined,
      });
      if (org !== this.api.org() || job !== this.job()) return;
      this.info.set(
        result.created +
          ' créés · ' +
          result.existing +
          ' déjà présents · ' +
          result.linked +
          ' ajoutés à la liste · ' +
          result.excluded +
          ' exclus' +
          (result.errors.length ? ' · ' + result.errors.join(' ') : ''),
      );
      this.name = '';
      await Promise.all([
        this.loadPresence(
          this.rows().map((row) => row.establishment.siret),
          ++this.revision,
        ),
        org ? this.loadLists(org) : null,
      ]);
    });
  }
}
