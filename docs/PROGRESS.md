# Avancement

## Phase 1 · 30 novembre 2026

### Livrables

- À la racine, `package.json`, `package-lock.json`, `tsconfig.base.json`, `tsconfig.json`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `.env.example`, `.gitignore` et `docker-compose.yml`.
- Dans `apps/frontend`, la configuration Angular, le proxy local et la page d’état standalone avec Angular Material. Dans `apps/backend`, le démarrage de l’API, Swagger, la configuration PostgreSQL, la migration PostGIS et le module de santé avec ses tests Jest.
- Dans `packages/shared`, le contrat TypeScript de santé. Dans `infra/docker/compose.yml`, le service PostgreSQL/PostGIS et son volume. Dans `tests/health.e2e.spec.ts` et `playwright.config.ts`, le test de connexion dans Chromium.
- `README.md`, `AGENTS.md` et les cinq fichiers de documentation sous `docs/`. Les cinq fichiers vides placés sous `infra/` ont été déplacés dans `docs/`.

### Versions vérifiées

Node.js 24.22.3, npm 11.19.1, Git 2.41.0, Docker Engine 29.10.1 et Compose 5.8.1. Angular et Angular Material 22.3.0, NestJS 12.6.3, TypeScript 6.0.3, TypeORM 1.1.3, PostgreSQL 17.11 et PostGIS 3.6.4. ESLint 10.16.0, Prettier 3.10.1, Jest 30.5.2 et Playwright 1.65.1.

### Vérifications

| Commande ou contrôle                                                         | Résultat observé                                                                                         |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm.cmd ci` et `npm.cmd audit`                                              | Installation depuis le verrou réussie, zéro vulnérabilité signalée par npm                               |
| `npm.cmd run check`                                                          | TypeScript strict, ESLint, Prettier et builds réussis. Deux tests Jest réussis                           |
| `npm.cmd run db:up`, `npm.cmd run db:migrate` et `npm.cmd run db:migrations` | Conteneur sain, PostGIS actif et migration initiale marquée comme appliquée                              |
| `npm.cmd run dev` et requêtes HTTP locales                                   | Santé de l’API, proxy Angular et Swagger en HTTP 200. Le document OpenAPI décrit les réponses 200 et 503 |
| `npx.cmd playwright install chromium` et `npm.cmd run test:e2e`              | Un test réussi sur Chromium. La page affiche la connexion après la réponse réelle du proxy               |
| Arrêt temporaire de PostgreSQL puis redémarrage                              | HTTP 503 pendant l’arrêt, retour à HTTP 200 après rétablissement de la base                              |
| `git check-ignore -v .env` et contrôle des fichiers du dépôt                 | `.env` ignoré et mot de passe local absent des fichiers suivis ou admissibles au suivi                   |

Le port 5432 était déjà occupé sur le poste de validation. Le fichier `.env` local utilise le port 5433.

## Suite

Valider la phase 1 avant de définir le périmètre de l’authentification, des organisations et des rôles.
