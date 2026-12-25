import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon, PageHeader, StatusBadge } from '../design/primitives';
import { features, questions, solutions, type InformationPage } from './content';
import { PricingGrid } from './pricing.page';
import { BillingApi } from '../billing/billing-api';
import type { BillingFeature, CommercialModule } from '@prospection/shared';

function moduleAvailability() {
  const modules = signal<CommercialModule[]>([]);
  void inject(BillingApi)
    .catalog()
    .then(({ modules: items }) => modules.set(items))
    .catch(() => undefined);
  return (code: BillingFeature) => modules().find((item) => item.code === code)?.state;
}

@Component({
  selector: 'app-map-preview',
  imports: [Icon],
  template: `
    <figure class="map-preview">
      <div class="map-header">
        <span><app-icon name="map" /> Carte de prospection</span>
        <span class="map-concept">Maquette</span>
      </div>
      <img
        src="/visuels/carte-prospection.webp"
        alt="Carte illustrative d’une ville avec un trajet reliant des points de visite."
        width="1200"
        height="800"
        fetchpriority="high"
      />
      <figcaption><span class="map-dot"></span> Itinéraire illustratif</figcaption>
    </figure>
  `,
})
export class MapPreview {}

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, Icon, MapPreview, PricingGrid],
  templateUrl: './home.page.html',
})
export class HomePage {
  protected readonly availability = moduleAvailability();
  protected readonly questions = questions;
  protected readonly steps = [
    {
      icon: 'search',
      title: 'Cibler votre zone',
      text: 'Définissez le secteur dans lequel vous souhaitez prospecter et les entreprises à approcher.',
    },
    {
      icon: 'users',
      title: 'Filtrer les résultats',
      text: 'Affinez selon l’activité, l’effectif et la date de création.',
    },
    {
      icon: 'activity',
      title: 'Exporter votre fichier',
      text: 'Téléchargez les établissements sélectionnés en Excel ou CSV.',
    },
  ] as const;
  protected get highlighted() {
    return features.filter((f) => this.availability(f.code) === 'AVAILABLE');
  }
}

@Component({
  selector: 'app-features-page',
  imports: [RouterLink, PageHeader, Icon, StatusBadge],
  template: `
    <main class="site-section site-container" id="contenu">
      <app-page-header
        title="Fonctionnalités"
        description="Recherchez des entreprises françaises, visualisez votre secteur et exportez vos résultats."
      />
      <div class="public-cta">
        <div>
          <app-status-badge label="Disponible" tone="good" />
          <h2>Compte et organisation</h2>
          <p>
            Créez un compte, vérifiez votre adresse et gérez votre espace, votre profil et vos
            sessions.
          </p>
        </div>
        <a class="button primary" routerLink="/inscription">Créer un compte</a>
      </div>
      <h2 class="section-title">Modules du produit</h2>
      <div class="feature-grid">
        @for (feature of features; track feature.title) {
          <article class="surface feature">
            <span class="icon-tile"><app-icon [name]="feature.icon" /></span>
            <h3>{{ feature.title }}</h3>
            <p>{{ feature.description }}</p>
            @if (availability(feature.code); as state) {
              <app-status-badge
                [label]="
                  state === 'AVAILABLE'
                    ? 'Disponible'
                    : state === 'FUTURE'
                      ? 'Prochainement'
                      : 'Temporairement indisponible'
                "
                [tone]="state === 'AVAILABLE' ? 'good' : 'info'"
              />
            }
          </article>
        }
      </div>
    </main>
  `,
})
export class FeaturesPage {
  protected readonly availability = moduleAvailability();
  protected get features() {
    return features.filter((f) => this.availability(f.code) === 'AVAILABLE');
  }
}

@Component({
  selector: 'app-solutions-page',
  imports: [PageHeader, Icon, RouterLink],
  template: `
    <main class="site-section site-container" id="contenu">
      <app-page-header
        title="Solutions"
        description="Les usages envisagés pour les métiers de la prospection B2B."
      />
      <div class="feature-grid">
        @for (solution of solutions; track solution.title) {
          <article class="surface feature">
            <span class="icon-tile"><app-icon name="building-2" /></span>
            <h2>{{ solution.title }}</h2>
            <p>{{ solution.description }}</p>
          </article>
        }
      </div>
      <a class="button secondary section-link" routerLink="/fonctionnalites"
        >Voir la disponibilité des modules</a
      >
    </main>
  `,
})
export class SolutionsPage {
  protected readonly solutions = solutions;
}

@Component({
  selector: 'app-demonstration-page',
  imports: [MapPreview, PageHeader, RouterLink, StatusBadge],
  template: `
    <main class="site-section site-container" id="contenu">
      <app-page-header
        title="Démonstration"
        description="Découvrez le parcours pour créer un fichier de prospection."
      >
        <app-status-badge label="Maquette" tone="info" />
      </app-page-header>
      <div class="demo-grid">
        <app-map-preview />
        <div class="surface feature">
          <h2>Préparer un fichier de secteur</h2>
          <ol>
            <li>Définir une zone de prospection.</li>
            <li>Filtrer les établissements.</li>
            <li>Exporter les résultats en Excel ou CSV.</li>
          </ol>
          <a class="button secondary" routerLink="/fonctionnalites">Voir les modules</a>
        </div>
      </div>
    </main>
  `,
})
export class DemonstrationPage {}

@Component({
  selector: 'app-information-page',
  imports: [RouterLink, PageHeader, StatusBadge],
  template: `
    <main class="site-section site-container reading-page" id="contenu">
      <app-page-header [title]="page.title" [description]="page.description">
        @if (page.draft) {
          <app-status-badge label="Brouillon juridique — à valider" tone="warning" />
        }
      </app-page-header>
      <div class="surface reading-sections">
        @for (section of page.sections; track section.title) {
          <section>
            <h2>{{ section.title }}</h2>
            <p>{{ section.text }}</p>
          </section>
        }
      </div>
      @if (page.link; as link) {
        <a class="button secondary section-link" [routerLink]="link.path">{{ link.label }}</a>
      }
    </main>
  `,
})
export class Information {
  protected readonly page: InformationPage = inject(ActivatedRoute).snapshot.data['page'];
}
