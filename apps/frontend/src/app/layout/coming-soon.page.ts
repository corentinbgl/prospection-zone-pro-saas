import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EmptyState, PageHeader, StatusBadge } from '../design/primitives';
import type { NavigationItem } from './navigation';

@Component({
  selector: 'app-coming-soon-page',
  imports: [EmptyState, PageHeader, RouterLink, StatusBadge],
  template: `
    <main class="page workspace-page" id="contenu">
      <app-page-header [title]="item.label">
        <app-status-badge label="Prochainement" tone="info" />
      </app-page-header>
      <app-empty-state
        title="Ce module est en préparation"
        [description]="item.planned ?? ''"
        [icon]="item.icon"
      >
        <a class="button secondary" routerLink="../dashboard">Retour au tableau de bord</a>
      </app-empty-state>
    </main>
  `,
})
export class ComingSoonPage {
  protected readonly item: NavigationItem = inject(ActivatedRoute).snapshot.data['item'];
}
