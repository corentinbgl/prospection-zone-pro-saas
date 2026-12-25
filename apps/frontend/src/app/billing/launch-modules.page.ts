import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { BillingFeature } from '@prospection/shared';
import { BillingApi, billingError } from './billing-api';

@Component({
  imports: [FormsModule],
  template: `
    <header class="page-header"><h1>Disponibilité des modules</h1></header>
    <section class="surface setup-panel">
      <label
        >Périmètre
        <select [ngModel]="organization()" (ngModelChange)="select($event)">
          <option value="">Tous les clients</option>
          @for (org of organizations(); track org.id) {
            <option [value]="org.id">Pilote · {{ org.name }}</option>
          }
        </select>
      </label>
      <p>Les droits du forfait et la disponibilité technique continuent de s’appliquer.</p>
      @for (module of modules; track module[0]) {
        <p>
          <label
            ><input
              type="checkbox"
              [ngModel]="features().includes(module[0])"
              (ngModelChange)="toggle(module[0], $event)"
            />
            {{ module[1] }}</label
          >
        </p>
      }
      <button class="button primary" [disabled]="busy()" (click)="save()">Enregistrer</button>
      @if (message()) {
        <p role="status">{{ message() }}</p>
      }
      @if (issue()) {
        <p role="alert">{{ issue() }}</p>
      }
    </section>
    @if (search(); as counts) {
      <section class="surface setup-panel">
        <h2>Recherche et fournisseur sur 30 jours</h2>
        <p>
          {{ counts.calls }} appels · {{ counts.partial }} recherches partielles ·
          {{ counts.failed }} échecs · {{ counts.limited }} en attente de reprise du fournisseur
        </p>
      </section>
    }
  `,
})
export class LaunchModulesPage {
  protected readonly search = signal<{
    calls: number;
    partial: number;
    failed: number;
    limited: number;
  } | null>(null);
  private readonly api = inject(BillingApi);
  protected readonly modules: [BillingFeature, string][] = [
    ['CRM', 'CRM et opportunités'],
    ['IMPORT', 'Imports'],
    ['PHONING', 'Phoning'],
    ['CALENDAR', 'Calendrier et relances'],
    ['GPS', 'Navigation GPS'],
    ['ROUTES', 'Tournées'],
    ['ASSIGNMENT', 'Attribution des prospects'],
  ];
  protected readonly organizations = signal<{ id: string; name: string }[]>([]);
  protected readonly organization = signal('');
  protected readonly features = signal<BillingFeature[]>([]);
  protected readonly message = signal('');
  protected readonly issue = signal('');
  protected readonly busy = signal(true);
  private settings: Record<string, BillingFeature[]> = {};
  constructor() {
    void this.api
      .admin<{
        organizations: { id: string; name: string }[];
        settings: Record<string, BillingFeature[]>;
        search: { calls: number; partial: number; failed: number; limited: number };
      }>('launch-modules')
      .then((data) => {
        this.organizations.set(data.organizations);
        this.settings = data.settings;
        this.search.set(data.search);
        this.select('');
      })
      .catch((error) => this.issue.set(billingError(error)))
      .finally(() => this.busy.set(false));
  }
  private key() {
    return this.organization() ? 'launch_pilot:' + this.organization() : 'launch_modules';
  }
  protected select(id: string) {
    this.organization.set(id);
    this.features.set(this.settings[this.key()] ?? []);
    this.message.set('');
  }
  protected toggle(code: BillingFeature, enabled: boolean) {
    this.features.update((values) =>
      enabled ? [...new Set([...values, code])] : values.filter((v) => v !== code),
    );
  }
  protected async save() {
    this.busy.set(true);
    this.issue.set('');
    this.message.set('');
    const org = this.organization(),
      key = this.key(),
      features = this.features();
    try {
      await this.api.mutate('launch-modules' + (org ? '/' + org : ''), { features }, true);
      this.settings[key] = features;
      this.message.set('Disponibilité enregistrée.');
    } catch (error) {
      this.issue.set(billingError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
