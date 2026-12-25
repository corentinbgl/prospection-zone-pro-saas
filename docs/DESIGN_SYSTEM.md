# Design system

Prospection Zone Pro s’adresse aux commerciaux terrain, aux indépendants et aux équipes B2B. La vitrine associe un fond bleu nuit, des surfaces claires et la carte illustrative d’un itinéraire. L’espace client utilise une navigation bleu nuit distincte de la zone de travail. L’administration reprend les mêmes composants avec sa propre navigation et des repères explicites.

## Règles visuelles

- Les couleurs sémantiques, espacements, ombres, rayons et tailles maximales sont définis dans `apps/frontend/src/styles/_tokens.scss`. Le bleu principal est `#2563EB`. Le contraste des textes est renforcé avec des variantes pour les textes secondaires, la réussite, les alertes et les erreurs.
- La famille système `system-ui` utilise les polices installées sur l’appareil. Angular Material reçoit sa palette et sa typographie dans `styles.scss`. Les composants se partagent les mêmes variables pour les bordures, le focus et les états désactivés.
- Les icônes proviennent de `@lucide/angular` **1.85.0**. `Icon` expose un ensemble explicite d’icônes. Les icônes décoratives sont masquées aux technologies d’assistance. Les commandes à icône seule portent un libellé accessible. [Lucide](https://lucide.dev/guide/packages/angular)
- Les seuils de navigation sont définis en SCSS. Le contenu et les formulaires changent de colonnes selon la largeur. Le comparatif tarifaire défile dans sa propre région, accessible au clavier. Les liens d’évitement et les styles de focus accompagnent la navigation au clavier. Les animations respectent `prefers-reduced-motion`.

## Thèmes

`ThemeService` expose les choix **Clair**, **Sombre** et **Système**. Le document reçoit son thème avant le premier rendu grâce au script d’initialisation dans `index.html`. **Système** suit les changements de `prefers-color-scheme`. La clé locale `pz-theme` contient uniquement `light` ou `dark` et disparaît au retour à **Système**. Les sessions restent gérées par l’API et ses cookies.

## Composants partagés

| Composant                                         | Usage                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------ |
| `PageHeader`, `Breadcrumb`                        | Titre, description et position dans l’espace de travail                        |
| `StatCard`, `StatusBadge`                         | Donnée réelle ou état explicite et lisible                                     |
| `EmptyState`, `ComingSoonPage`                    | Présenter une section vide ou un module prévu                                  |
| `LoadingState`, `ErrorState`, `NotificationToast` | Signaler la progression, les erreurs et les confirmations aux lecteurs d’écran |
| `ConfirmDialog`                                   | Confirmer une modification du mot de passe ou la révocation d’une session      |
| `Brand`, `Icon`                                   | Signature visuelle et pictogrammes                                             |
| `ThemeSelect`, `PasswordToggle`                   | Préférence de thème et visibilité des champs de mot de passe                   |

Le périmètre d’accessibilité est vérifié sur les parcours Playwright. La conformité complète WCAG 2.2 AA relève d’un audit dédié.

## Illustration locale

`apps/frontend/public/visuels/carte-prospection.webp` est une illustration créée avec ImageGen, convertie en WebP et utilisée dans l’accueil et la démonstration. La légende présente la carte comme une maquette.

Prompt utilisé pour ImageGen

> Create one landscape 3:2 polished dark geospatial artwork for the hero of a French professional field-sales SaaS website. Full bleed near-black navy #081426 top-down fictional French city map, high density fine thin muted slate and navy street traces and blocks, elegant restrained but technically credible, subtle river tracing, on top a single neon cobalt blue driving route connecting five discrete glowing circular map nodes through the center, one small mint green endpoint. Crisp high-detail map like a premium SaaS marketing illustration. Atmosphere dark and luxurious, blue highlights reserved to path; deliberately high legibility at 600px width. No UI frame, no browser chrome, no typography, no numbers, no text, no humans, no logos, no labels. Clean flat overhead map with generous subtle details in corners, gently fading into dark navy.
