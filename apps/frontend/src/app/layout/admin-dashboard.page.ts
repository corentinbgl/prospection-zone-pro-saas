import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../auth.service';
import { EmptyState, PageHeader, StatCard, StatusBadge } from '../design/primitives';

@Component({
  selector: 'app-admin-dashboard-page',
  imports: [EmptyState, PageHeader, StatCard, StatusBadge, RouterLink],
  template: `
    <main class="page workspace-page" id="contenu">
      <app-page-header title="Super administration" description="Tableau de bord administratif">
        <app-status-badge label="Accès administrateur vérifié" tone="good" />
      </app-page-header>
      <div class="summary-grid">
        <app-stat-card
          label="Compte connecté"
          icon="shield-check"
          value="Super administrateur"
          [detail]="auth.current()?.user?.email ?? ''"
        />
        <app-stat-card label="Gestion des comptes" icon="users" value="En préparation" />
        <app-stat-card label="Abonnements et paiements" icon="credit-card" value="En préparation" />
      </div>
      <app-empty-state
        icon="activity"
        title="Indicateurs administratifs"
        description="Les indicateurs apparaîtront lorsque les modules de gestion seront disponibles."
      >
        <a class="button secondary" routerLink="/app/dashboard">Retour à l’espace client</a>
      </app-empty-state>
    </main>
  `,
})
export class AdminDashboardPage {
  protected readonly auth = inject(AuthService);
}
