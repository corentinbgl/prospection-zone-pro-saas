import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, effect, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CrmDashboard } from '@prospection/shared';
import { CrmActions, message } from './crm-api';
@Component({
  selector: 'pz-crm-dashboard',
  imports: [RouterLink, DatePipe, CurrencyPipe],
  styleUrl: './crm.scss',
  template: ` <section class="workspace-section" aria-labelledby="activite">
    <h2 id="activite">Activité commerciale</h2>
    @if (issue()) {
      <p role="alert" class="crm-error">{{ issue() }}</p>
    }
    @if (metrics(); as d) {
      <dl class="crm-metrics">
        <div>
          <dt>Prospects actifs</dt>
          <dd>{{ d.active }}</dd>
        </div>
        <div>
          <dt>À contacter</dt>
          <dd>{{ d.toContact }}</dd>
        </div>
        <div>
          <dt>Appels aujourd’hui</dt>
          <dd>{{ d.callsToday }}</dd>
        </div>
        <div>
          <dt>Appels cette semaine</dt>
          <dd>{{ d.callsWeek }}</dd>
        </div>
        <div>
          <dt>Rendez-vous aujourd’hui</dt>
          <dd>{{ d.appointmentsToday }}</dd>
        </div>
        <div>
          <dt>Relances en retard</dt>
          <dd>{{ d.overdue }}</dd>
        </div>
        <div>
          <dt>Opportunités ouvertes</dt>
          <dd>{{ d.opportunitiesOpen }}</dd>
        </div>
        <div>
          <dt>Clients gagnés</dt>
          <dd>{{ d.won }}</dd>
        </div>
        <div>
          <dt>Montant signé renseigné</dt>
          <dd>{{ d.wonAmount / 100 | currency: 'EUR' }}</dd>
        </div>
      </dl>
      <div class="crm-actions">
        <a class="button primary" routerLink="/app/prospects">Mes prospects</a
        ><a class="button secondary" routerLink="/app/phoning">Phoning</a>
      </div>
      <section class="surface crm-panel">
        <h3>Actions prioritaires</h3>
        @for (r of d.reminders; track r.id) {
          <p>
            <a routerLink="/app/relances" [queryParams]="{ relance: r.id }">{{ r.title }}</a> ·
            {{ r.dueAt | date: 'short' }} · {{ r.priority }}
          </p>
        } @empty {
          <p>Aucune relance ouverte.</p>
        }
        <h3>Prochains rendez-vous</h3>
        @for (a of d.appointments; track a.id) {
          <p>
            <a routerLink="/app/calendrier" [queryParams]="{ rendezvous: a.id }">{{ a.title }}</a> ·
            {{ a.startsAt | date: 'short' }}
          </p>
        } @empty {
          <p>Aucun rendez-vous à venir.</p>
        }
      </section>
      <section class="surface crm-panel">
        <h3>Activité récente</h3>
        @for (a of d.recent; track a.id) {
          <p>
            {{ a.happenedAt | date: 'short' }} · {{ a.author }} · {{ a.kind }}
            @if (a.prospectId) {
              <a [routerLink]="['/app/prospects', a.prospectId]">Voir le prospect</a>
            }
          </p>
        } @empty {
          <p>Aucune activité enregistrée.</p>
        }
      </section>
    }
  </section>`,
})
export class DashboardWidget extends CrmActions {
  protected readonly metrics = signal<CrmDashboard | null>(null);
  constructor() {
    super();
    effect(() => {
      const org = this.api.org();
      this.metrics.set(null);
      this.issue.set('');
      if (org) void this.load(org);
    });
  }
  private async load(org: string) {
    try {
      const data = await this.api.get<CrmDashboard>('dashboard');
      if (this.api.org() === org) this.metrics.set(data);
    } catch (error) {
      if (this.api.org() === org) this.issue.set(message(error));
    }
  }
}
