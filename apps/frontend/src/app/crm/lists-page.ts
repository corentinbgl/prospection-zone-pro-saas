import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { CrmList } from '@prospection/shared';
import { CrmActions } from './crm-api';
import { BillingApi } from '../billing/billing-api';
@Component({
  selector: 'pz-crm-lists',
  imports: [FormsModule, RouterLink],
  styleUrl: './crm.scss',
  template: ` <header class="page-header">
      <div>
        <h1>Listes de prospects</h1>
      </div>
      <a class="button secondary" routerLink="/app/prospects">Mes prospects</a>
    </header>
    @if (issue()) {
      <p role="alert" class="crm-error">{{ issue() }}</p>
    }
    @if (info()) {
      <p role="status" class="crm-info">{{ info() }}</p>
    }
    <section class="surface crm-panel">
      @if (rows().length > 8 || q) {
        <form (ngSubmit)="load()">
          <label class="crm-field"
            >Rechercher une liste<input type="search" name="q" [(ngModel)]="q" /></label
          ><button class="button secondary" [disabled]="pending()">Rechercher</button>
        </form>
      }
      @if (api.canManage() && (formOpen() || !rows().length)) {
        <form class="crm-panel" (ngSubmit)="save()">
          <h2>{{ editing ? 'Modifier la liste' : 'Nouvelle liste' }}</h2>
          <div class="crm-fields">
            <label>Nom<input name="name" [(ngModel)]="name" maxlength="100" required /></label>
          </div>
          <details class="crm-details">
            <summary>Détails facultatifs</summary>
            <div class="crm-fields">
              <label
                >Description<input
                  name="description"
                  [(ngModel)]="description"
                  maxlength="500" /></label
              ><label
                >Couleur facultative<input
                  name="color"
                  [(ngModel)]="color"
                  placeholder="#285ca0"
                  maxlength="7"
              /></label>
            </div>
          </details>
          <div class="crm-actions">
            <button class="button primary" [disabled]="pending()">
              {{ editing ? 'Enregistrer' : 'Créer la liste' }}
            </button>
            @if (editing) {
              <button class="button secondary" type="button" (click)="clear()">Annuler</button>
            }
          </div>
        </form>
      } @else if (api.canManage()) {
        <button class="button primary" type="button" (click)="formOpen.set(true)">
          Créer une liste
        </button>
      }
      @for (row of rows(); track row.id) {
        <article class="crm-item">
          <h3>{{ row.name }} · {{ row.size }} prospects</h3>
          <dl class="crm-metrics">
            <div>
              <dt>Restant à contacter</dt>
              <dd>{{ row.remaining ?? 0 }}</dd>
            </div>
            <div>
              <dt>Déjà contactés</dt>
              <dd>{{ row.contacted ?? 0 }}</dd>
            </div>
            <div>
              <dt>Relances ouvertes</dt>
              <dd>{{ row.reminders ?? 0 }}</dd>
            </div>
            <div>
              <dt>Rendez-vous planifiés</dt>
              <dd>{{ row.appointments ?? 0 }}</dd>
            </div>
          </dl>
          @if (row.description) {
            <p>{{ row.description }}</p>
          }
          <div class="crm-actions">
            <a
              class="button secondary"
              routerLink="/app/prospects"
              [queryParams]="{ liste: row.id }"
              >Consulter</a
            >
            @if (api.canEdit()) {
              <a
                class="button primary"
                [attr.aria-label]="'Phoning · ' + row.name"
                routerLink="/app/phoning"
                [queryParams]="{ liste: row.id }"
                >Phoning</a
              >
              @if (billing.permits('ROUTES')) {
                <a
                  class="button secondary"
                  routerLink="/app/tournees"
                  [queryParams]="{ liste: row.id }"
                  >Créer une tournée</a
                >
              }
            }
            @if (api.canManage()) {
              <button class="button secondary" (click)="edit(row)">Renommer</button>
            }
          </div>
          @if (api.canManage()) {
            <details class="crm-details">
              <summary>Autres actions</summary>
              <div class="crm-actions">
                <button class="button secondary" (click)="download(row, 'xlsx')">
                  Exporter en Excel
                </button>
                <button class="button secondary" (click)="download(row, 'csv')">
                  Exporter en CSV
                </button>
                <button class="button secondary" (click)="remove(row)">Supprimer la liste</button>
              </div>
            </details>
          }
        </article>
      } @empty {
        <p>Aucune liste.</p>
      }
    </section>`,
})
export class ListsPage extends CrmActions {
  protected readonly billing = inject(BillingApi);
  protected readonly rows = signal<CrmList[]>([]);
  protected readonly formOpen = signal(
    inject(ActivatedRoute).snapshot.queryParamMap.has('nouvelle'),
  );
  protected q = '';
  protected editing = '';
  protected name = '';
  protected description = '';
  protected color = '';
  constructor() {
    super();
    void this.load();
  }
  protected load() {
    return this.run(async () => this.rows.set(await this.api.lists(this.q)));
  }
  protected edit(row: CrmList) {
    this.formOpen.set(true);
    this.editing = row.id;
    this.name = row.name;
    this.description = row.description ?? '';
    this.color = row.color ?? '';
  }
  protected clear() {
    this.formOpen.set(false);
    this.editing = '';
    this.name = '';
    this.description = '';
    this.color = '';
  }
  protected save() {
    return this.run(async () => {
      const value = {
        name: this.name,
        description: this.description || null,
        color: this.color || null,
      };
      if (this.editing) await this.api.patch('lists/' + this.editing, value);
      else await this.api.post('lists', value);
      this.clear();
      this.rows.set(await this.api.lists(this.q));
      this.info.set('Liste enregistrée.');
    });
  }
  protected remove(row: CrmList) {
    if (
      !window.confirm('Supprimer la liste « ' + row.name + ' » ? Les prospects seront conservés.')
    )
      return;
    return this.run(async () => {
      await this.api.delete('lists/' + row.id);
      this.rows.set(await this.api.lists(this.q));
      this.info.set('Liste supprimée.');
    });
  }
  protected download(row: CrmList, file: 'xlsx' | 'csv') {
    return this.run(() => this.api.file(file, { listId: row.id }));
  }
}
