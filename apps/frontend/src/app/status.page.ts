import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-status-page',
  standalone: true,
  imports: [MatButtonModule, RouterLink],
  template: `
    <main class="page narrow" id="contenu">
      <h1>{{ title }}</h1>
      <p>{{ message }}</p>
      <a matButton="outlined" routerLink="/">Retour à l’accueil</a>
    </main>
  `,
})
export class StatusPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly title: string = this.route.snapshot.data['title'];
  protected readonly message: string = this.route.snapshot.data['message'];
}
