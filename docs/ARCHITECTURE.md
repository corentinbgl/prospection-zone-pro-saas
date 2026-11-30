# Architecture

| Répertoire        | Responsabilité                                              |
| ----------------- | ----------------------------------------------------------- |
| `apps/frontend`   | Angular standalone, Angular Material, SCSS, RxJS et signaux |
| `apps/backend`    | NestJS modulaire, API REST, Swagger, TypeORM et tests Jest  |
| `packages/shared` | Contrats TypeScript partagés, sans dépendance d’exécution   |
| `infra/docker`    | Service local PostgreSQL/PostGIS et volume Docker Compose   |
| `tests`           | Tests navigateur Playwright                                 |
| `docs`            | Documentation fonctionnelle et technique                    |

Le serveur de développement Angular transmet `/api/**` à NestJS sur le port 3000. `GET /api/health` exécute `SELECT 1` via TypeORM et renvoie HTTP 200 quand PostgreSQL répond. Il renvoie HTTP 503 avec un message public si la base devient indisponible après le démarrage. Angular affiche aussi un état spécifique quand l’API est injoignable.

L’API est un monolithe modulaire. Un pipe global valide les futurs DTO d’entrée. L’API et les services de développement écoutent sur l’interface locale. NestJS et la CLI TypeORM partagent la configuration PostgreSQL. Les migrations sont explicites.

Le socle utilise les lignes Angular 22, NestJS 12, TypeScript 6.0 et Node.js 24 LTS. Les dépendances résolues figurent dans `package-lock.json`. [Compatibilité Angular](https://angular.dev/reference/versions) · [Prérequis NestJS](https://docs.nestjs.com/first-steps)

Les surcharges npm de `glob` et `minimatch` imposent les versions corrigées aux dépendances de test. Elles pourront être retirées lorsque l’arbre de Jest les résoudra directement.
