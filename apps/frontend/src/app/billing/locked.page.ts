import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BillingApi } from './billing-api';
@Component({
  selector: 'pz-locked-feature',
  imports: [RouterLink],
  template: `<main class="workspace-page" id="contenu">
    @if (feature(); as item) {
      <div class="page-header">
        <div>
          <h1>{{ item.label }}</h1>
          <p>{{ item.description }}</p>
        </div>
      </div>
      <section class="surface setup-panel">
        @if (item.state === 'FUTURE') {
          <p>Prochainement</p>
        } @else if (item.state === 'DISABLED') {
          <p>Temporairement indisponible</p>
        } @else {
          <p>
            Disponible à partir de l’offre
            <strong>{{
              item.minimum === 'STARTER' ? 'Starter' : item.minimum === 'PRO' ? 'Pro' : 'Business'
            }}</strong>.
          </p>
        }
        <a class="button primary" routerLink="/app/abonnement" fragment="offres"
          >Découvrir les abonnements</a
        >
      </section>
    } @else {
      <h1>Fonctionnalité indisponible</h1>
      <a routerLink="/app/abonnement">Mon abonnement</a>
    }
  </main>`,
})
export class LockedPage {
  private readonly api = inject(BillingApi);
  private readonly key = inject(ActivatedRoute).snapshot.queryParamMap.get('module');
  protected readonly feature = computed(() =>
    this.api.account()?.modules.find((item) => item.code === this.key),
  );
  constructor() {
    void this.api.load(true).catch(() => undefined);
  }
}
