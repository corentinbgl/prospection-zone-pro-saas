import { HttpClient } from '@angular/common/http';
import { DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
interface Metrics {
  calculated: number;
  failed: number;
  recalculated: number;
  calls: number;
  hits: number;
  secondsAverage: number;
  provider: string;
  configured: boolean;
  candidateLimit: number;
  includedRecalculations: number;
  organizations: { id: string; name: string; total: number }[];
}
@Component({
  selector: 'pz-route-admin',
  imports: [DecimalPipe],
  template: ` <header class="page-header">
      <div><h1>Tournées · Indicateurs</h1></div>
    </header>
    @if (error()) {
      <p role="alert">Les indicateurs de routage sont indisponibles.</p>
    }
    @if (metrics(); as data) {
      <section class="surface" style="padding:1rem;margin-block-end:1rem">
        <h2>Moteur routier</h2>
        <p>{{ data.provider }} · {{ data.configured ? 'Configuré' : 'Non configuré' }}</p>
        <dl>
          <dt>Calculs réussis</dt>
          <dd>{{ data.calculated }}</dd>
          <dt>Calculs échoués</dt>
          <dd>{{ data.failed }}</dd>
          <dt>Recalculs réussis</dt>
          <dd>{{ data.recalculated }}</dd>
          <dt>Appels routiers des calculs réussis</dt>
          <dd>{{ data.calls }}</dd>
          <dt>Matrices récupérées du cache</dt>
          <dd>{{ data.hits }} / {{ data.calculated }}</dd>
          <dt>Durée moyenne</dt>
          <dd>{{ data.secondsAverage | number: '1.0-2' }} s</dd>
          <dt>Candidats par calcul</dt>
          <dd>{{ data.candidateLimit }}</dd>
          <dt>Recalculs inclus</dt>
          <dd>{{ data.includedRecalculations }}</dd>
        </dl>
      </section>
      <section class="surface" style="padding:1rem">
        <h2>Consommation par organisation</h2>
        <ul>
          @for (org of data.organizations; track org.id) {
            <li>{{ org.name }} · {{ org.total }}</li>
          } @empty {
            <li>Aucun crédit consommé.</li>
          }
        </ul>
      </section>
    }`,
})
export class RouteAdminPage {
  readonly metrics = signal<Metrics | null>(null);
  readonly error = signal(false);
  constructor() {
    inject(HttpClient)
      .get<Metrics>('/api/admin/routes')
      .subscribe({ next: (m) => this.metrics.set(m), error: () => this.error.set(true) });
  }
}
