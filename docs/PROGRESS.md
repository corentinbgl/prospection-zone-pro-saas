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

## Phase 2 · 1er décembre 2026

### Fonctionnalités livrées

- Inscription transactionnelle avec création de l’organisation et du rôle `OWNER`, vérification d’adresse et renvoi de lien via Mailpit.
- Connexion, déconnexion, restauration après actualisation, consultation et révocation des sessions. Mot de passe oublié, réinitialisation et modification du mot de passe.
- Lecture et modification du profil, choix de l’organisation active, lecture et modification d’organisation avec contrôles d’appartenance et de rôle. Protection transactionnelle du dernier propriétaire actif.
- Endpoint et route Angular de super administration, garde du rôle global et commande locale d’initialisation du premier administrateur. Les DTO interdisent l’attribution des rôles depuis l’inscription ou le profil.
- Cookies opaques, protection CSRF, quotas de demandes, hachage Argon2id, jetons à usage unique et audit des actions sensibles.

### Fichiers et dépendances

| Emplacement            | Créations et modifications                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/backend/src`     | Ajout de `application.ts`, des entités, DTO, modèles Swagger, contrôleurs, gardes, services de session, d’authentification, de profil et d’organisations, transport local, commande admin et tests dans `identity/`. Ajout des tests HTTP, du serveur isolé et du lecteur Mailpit sous `testing/`. Mise à jour de `app.module.ts`, `main.ts` et `database.options.ts`. |
| `apps/frontend/src`    | Ajout de `app.routes.ts`, `shell.ts`, `auth.service.ts`, `access.guards.ts`, `session.interceptor.ts`, `public.pages.ts`, `account.pages.ts`, `status.page.ts` et des quatre modèles de formulaires. Mise à jour du démarrage, du style global, de l’index et du composant de santé initial.                                                                           |
| `packages/shared/src`  | Contrats d’identité dans `auth.ts` et export dans `index.ts`.                                                                                                                                                                                                                                                                                                          |
| Configuration et tests | Scripts des trois `package.json`, verrou npm, règles d’exclusion, configuration du serveur de test, Playwright et proxy Angular de test. Compose Mailpit local, `compose.test.yml` et `test.env` pour la pile isolée. Test navigateur `tests/auth.e2e.spec.ts`.                                                                                                        |
| Documentation          | Mise à jour de `AGENTS.md`, `README.md`, `ARCHITECTURE.md`, `DATABASE.md`, `ROADMAP.md` et `PROGRESS.md`. Ajout de `AUTHENTICATION.md` et `SECURITY.md`.                                                                                                                                                                                                               |

Le verrou npm inclut les ajouts `@angular/forms` et `@angular/router` **22.3.0**, `nodemailer` **10.6.2**, `@types/nodemailer` **8.0.2** et `@types/express` **5.0.6**. Argon2id utilise Node.js **24.22.3**. Mailpit utilise l’image **v1.34.0**.

`CreateIdentity1796169600000` ajoute sept tables d’identité et de contrôle. Son application et son retour arrière sont vérifiés dans une base de test créée pour le contrôle. La migration a été appliquée sur le PostgreSQL de développement en 5433.

### API et pages

Swagger documente les routes de session et de mot de passe sous `/api/auth`, le profil sous `/api/users/me`, les organisations sous `/api/organizations` et la vérification du rôle global sous `/api/admin/access`. La [liste des 19 opérations d’identité](AUTHENTICATION.md#api) inclut les méthodes, codes et droits requis. Le parcours de santé initial reste disponible via `/api/health`.

Les pages Angular sont `/`, `/connexion`, `/inscription`, `/verification-email`, `/mot-de-passe-oublie`, `/reinitialisation-mot-de-passe`, `/app/dashboard`, `/app/profil`, `/app/parametres`, `/admin/dashboard`, `/403` et la page 404.

### Vérifications

| Commande                       | Réussis | Échoués | Résultat                                                                                                                                                                     |
| ------------------------------ | ------: | ------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run check`            |       5 |       0 | Jest, dont les 2 tests de santé initiaux. TypeScript, ESLint, Prettier et builds Angular et NestJS validés.                                                                  |
| `npm.cmd run test:integration` |      18 |       0 | PostgreSQL, SMTP Mailpit réel, création transactionnelle, jetons, sessions, isolation, migration réversible et Swagger.                                                      |
| `npm.cmd run test:e2e`         |       4 |       0 | Chromium vérifie la santé, l’inscription, l’email, la session après actualisation, le profil, le refus admin, la récupération, le changement de mot de passe et la page 404. |
| `npm.cmd audit`                |       — |       — | Zéro vulnérabilité signalée par npm.                                                                                                                                         |

Les tests HTTP créent deux organisations distinctes et vérifient que l’utilisateur étranger ne peut ni lire, ni modifier, ni sélectionner l’autre organisation. Ils vérifient aussi le rôle `VIEWER`, le dernier propriétaire actif, la révocation d’une session étrangère, la CSRF, les quotas, le refus d’élévation et l’absence du hachage dans les réponses. Les deux suites utilisent la pile PostgreSQL et Mailpit de test. Le mot de passe de développement est absent des fichiers Git et `.env` est ignoré.

Sur la pile de développement, la page de connexion, la santé via Angular, Swagger et Mailpit répondent en HTTP 200. L’initialisation CSRF répond en HTTP 204. PostgreSQL confirme les deux migrations et PostGIS 3.6.4.

Le premier passage Chromium a détecté un formulaire de récupération dont l’événement de soumission ne remontait pas. Les formulaires ont été reliés à des groupes réactifs typés et le parcours corrigé a été rejoué. Les pages de compte et de formulaire sont chargées à la navigation pour respecter le budget initial Angular.

### Commandes et ports

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
```

```powershell
npm.cmd run check
npx.cmd playwright install chromium
npm.cmd run test:infra
npm.cmd run test:integration
npm.cmd run test:e2e
```

Le développement utilise les ports 4200 et 3000 pour l’application, 5433 pour PostgreSQL et les nouveaux ports 8025 et 1025 pour Mailpit. La pile de test utilise 14200, 13000, 55433, 18025 et 11025.

### Limites et suite

L’envoi est capturé localement. Un fournisseur transactionnel, la configuration du proxy de confiance et les règles de rétention sont à préparer avant une mise en service publique. Les invitations et la gestion complète des collaborateurs restent prévues pour une phase ultérieure. La phase 3 porte sur le design et la navigation après validation du périmètre.

## Phase 3 · 1er décembre 2026

### Livrables

- Vitrine responsive, parcours prévu illustré par une carte identifiée comme maquette, présentation des métiers, FAQ et comparaison des quatre formules provisoires. Le sélecteur mensuel et annuel change les montants affichés. L’inscription ouvre un compte gratuit au produit en développement.
- Trois espaces avec navigations distinctes. La vitrine possède un menu mobile et un pied de page. L’espace client possède un menu latéral rétractable, un menu mobile et un sélecteur d’organisation relié à la session serveur. L’administration vérifie le rôle via le guard existant.
- Tableau de bord client alimenté par l’utilisateur, son organisation, son profil et son adresse vérifiée. Le tableau de bord administratif affiche le compte et l’état de son accès. Les modules à venir utilisent une vue commune « Prochainement ».
- Formulaires de compte modernisés avec affichage du mot de passe, états d’attente et confirmations pour le changement du mot de passe et la révocation de session. Thèmes clair, sombre et système.

| Emplacement                                                    | Créations et modifications                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/frontend/src/app/design/` et `apps/frontend/src/styles/` | Variables SCSS et CSS, thème, sélecteur d’apparence, icônes, titre, statistiques, états, confirmation, notification et fil d’Ariane.                                                  |
| `apps/frontend/src/app/layout/`                                | Layouts public, client et administrateur, navigation, tableau administratif et pages de modules prévus.                                                                               |
| `apps/frontend/src/app/marketing/` et `apps/frontend/public/`  | Pages publiques, configuration des offres, illustration WebP et règles d’indexation.                                                                                                  |
| `apps/frontend/src/`                                           | Routage, démarrage du thème, parcours d’authentification, tableau client, profil, paramètres et diagnostic de santé sur `/etat`.                                                      |
| `tests/`                                                       | Cinq scénarios de design et navigation dans `design.e2e.spec.ts`. Adaptation des sélecteurs et du chemin de santé des scénarios existants.                                            |
| Documentation et configuration                                 | `DESIGN_SYSTEM.md` et `NAVIGATION.md` ajoutés. Mise à jour de `AGENTS.md`, `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `PROGRESS.md`, de la configuration Angular et du verrou npm. |

`@lucide/angular` **1.85.0** est la dépendance ajoutée. Les routes et la disponibilité des modules sont détaillées dans [Navigation](NAVIGATION.md). La palette, les thèmes, le prompt ImageGen et les composants partagés sont documentés dans le [design system](DESIGN_SYSTEM.md).

### Tests et performance

| Commande                       | Réussis | Échoués | Résultat                                                                                                           |
| ------------------------------ | ------: | ------: | ------------------------------------------------------------------------------------------------------------------ |
| `npm.cmd run check`            |       5 |       0 | TypeScript, ESLint, Prettier et builds Angular et NestJS validés.                                                  |
| `npm.cmd run test:integration` |      18 |       0 | Vérifications PostgreSQL, Mailpit, sessions, permissions et isolation, sur la pile dédiée.                         |
| `npm.cmd run test:e2e`         |       9 |       0 | Quatre scénarios conservés et cinq nouveaux, avec vérification des erreurs JavaScript sur les parcours principaux. |
| `npm.cmd audit`                |       — |       — | Zéro vulnérabilité signalée par npm.                                                                               |

Les contrôles à **375, 768, 1280 et 1920 px** vérifient la vitrine, les tarifs, l’inscription et le profil. Le test client ouvre et ferme le menu mobile au clavier et vérifie l’organisation sélectionnée après actualisation. Le test administrateur vérifie aussi la navigation à 375 px. Le comparatif des offres défile dans sa propre région.

Le bundle initial de production représente environ **335,5 kB** pour un seuil d’avertissement de **500 kB**. Les layouts et pages sont chargés à la demande. L’image WebP mesure **1200 × 800 px** et pèse **239 938 octets**.

Les premiers passages Chromium ont révélé un sélecteur de mot de passe ambigu après l’ajout du bouton d’affichage, puis une attente trop courte au démarrage à froid sur une redirection. Le scénario cible désormais le champ exact et attend la réponse HTTP du guard avant de vérifier la redirection. L’examen des captures a permis de corriger le contraste au survol du lien de connexion.

### Captures Playwright

Les fichiers suivants se trouvent dans `test-results/phase-3/`. Les captures utilisent la pile isolée et des comptes de test.

- [Accueil](../test-results/phase-3/accueil.png), [tarifs](../test-results/phase-3/tarifs.png), [connexion](../test-results/phase-3/connexion.png) et [inscription](../test-results/phase-3/inscription.png).
- [Tableau de bord client](../test-results/phase-3/tableau-de-bord.png), [profil](../test-results/phase-3/profil.png) et [administration](../test-results/phase-3/administration.png).
- [Navigation mobile](../test-results/phase-3/navigation-mobile.png) et [thème sombre](../test-results/phase-3/theme-sombre.png).

### Démarrage, tests et limites

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
```

```powershell
npm.cmd run check
npx.cmd playwright install chromium
npm.cmd run test:infra
npm.cmd run test:integration
$env:PZ_CAPTURE_UI = '1'
npm.cmd run test:e2e
```

Le frontend répond sur 4200 et l’API sur 3000. PostgreSQL reste sur 5433 et Mailpit sur 8025 et 1025. Les brouillons juridiques doivent être complétés et validés, et le canal de contact est informatif. Un audit complet WCAG 2.2 AA reste à planifier avant la mise en service publique.

## Phase 4 · 1er décembre 2026

### Livrables

- Recherche par nom, SIREN, SIRET, communes, département, rayon et polygone. Les filtres combinent statut de l’unité légale et de l’établissement, géographie, NAF, section, forme juridique, dates, effectif et siège. Le filtre des 24 mois s’applique aux résultats persistés.
- File PostgreSQL persistante, cache de pages publiques, reprises par bail, pause et annulation. La progression et la couverture sont visibles dans l’historique de l’organisation. Le répertoire traite les restrictions de diffusion et l’opposition commerciale avant stockage et invalide les fiches et caches concernés lorsqu’une restriction est détectée.
- Carte Leaflet avec tracés modifiables et marqueurs synchronisés avec la page du tableau. Fiches administratives avec coordonnées disponibles, source, liens de navigation et copie des identifiants. Exports Excel/CSV simplifiés ou avancés, avec sélection, revalidation et traitement par lots.

| Emplacement                                             | Créations et modifications                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/backend/src/search/`                              | DTO, services de recherche et de répertoire, fournisseurs, normalisation, worker, politique d’accès, géographie, référentiel NAF et exports |
| `apps/backend/src/database/`                            | Migration additive `AddBusinessSearch1796256000000`, sept tables, index PostgreSQL et PostGIS                                               |
| `apps/frontend/src/app/search/`                         | Interface de recherche, carte et fiche, routes client et actualisation des contenus publics                                                 |
| `packages/shared/src/search.ts`                         | Contrats de recherche, état, résultats, répertoire et références                                                                            |
| `apps/backend/src/testing/`, `tests/design.e2e.spec.ts` | Fixtures isolées, parcours navigateur, captures et mesure officielle séparée                                                                |
| Configuration et documentation                          | Environnement et limites, scripts, verrou npm, guides techniques et navigation                                                              |

Dépendances directes ajoutées. ExcelJS **4.4.0**, Leaflet **1.9.4**, types Leaflet **1.9.23**. La dépendance transitive `uuid` d’ExcelJS est limitée à la branche corrigée **11.1.1**. Le [contrat des endpoints Swagger](SEARCH_ENGINE.md), les [sources et conditions d’accès](DATA_PROVIDERS.md), les [précisions cartographiques](GEOGRAPHY.md) et les [formats d’export](EXPORTS.md) sont documentés.

### Mesure réelle autour d’Apt

Mesure du 1er décembre 2026, exécutée avec `npm.cmd run test:search:official` sur la pile de test et les fournisseurs officiels. Les deux premières recherches ont été lancées simultanément pour deux organisations. Les temps sont mesurés dans le backend à partir de la planification, sans inclure le rafraîchissement du navigateur. Les appels comptent la Recherche d’entreprises et les géocodages IGN tentés par le worker.

| Recherche                                  | Planification | Première page |    Total | Appels | Cache | Établissements | Doublons | Candidats sans coordonnées |
| ------------------------------------------ | ------------: | ------------: | -------: | -----: | ----: | -------------: | -------: | -------------------------: |
| Apt et Saint-Saturnin-lès-Apt, cache froid |         27 ms |        563 ms | 7 051 ms |     15 |  0/10 |            113 |       48 |                          8 |
| Rayon de 2 km autour d’Apt, cache froid    |         56 ms |        992 ms | 4 535 ms |      5 |   0/5 |             36 |        6 |                          0 |
| Apt et Saint-Saturnin-lès-Apt, cache chaud |          8 ms |         24 ms |   199 ms |      0 | 10/10 |            113 |       48 |                          8 |
| SIREN d’un établissement diffusible d’Apt  |         27 ms |        480 ms |   480 ms |      1 |   0/1 |              1 |        0 |                          0 |
| SIRET du même établissement                |         22 ms |        389 ms |   389 ms |      1 |   0/1 |              1 |        1 |                          0 |

Le worker a alterné entre les deux organisations jusqu’à la fin des cinq pages du rayon. Le rayon et la recherche par communes ont atteint les plafonds de couverture. Ils contenaient respectivement 29 et 97 unités légales distinctes. Les recherches SIREN et SIRET ont terminé. Les chiffres dépendent des réponses du fournisseur et de l’état du réseau.

### Vérifications et captures

| Commande                           | Réussis | Échoués | Résultat                                                                            |
| ---------------------------------- | ------: | ------: | ----------------------------------------------------------------------------------- |
| `npm.cmd run check`                |      11 |       0 | TypeScript, ESLint, Prettier, Jest et builds Angular et NestJS validés              |
| `npm.cmd run test:integration`     |      25 |       0 | Sessions, limites par compte, isolation, géographie exacte, restrictions et exports |
| `npm.cmd run test:e2e`             |      11 |       0 | Parcours existants, recherche, export et carte sur Chromium                         |
| `npm.cmd run test:search:official` |       1 |       0 | Scénario de connexion et mesures multi-communes, rayon, cache et identifiants       |
| `npm.cmd audit`                    |       — |       — | Zéro vulnérabilité signalée                                                         |

Les contrôles couvrent aussi les erreurs fournisseur et le 429 avec `Retry-After`, la reprise du curseur, la déduplication, l’expiration et l’invalidation du cache, ainsi que la prévention des formules CSV. La vérification de la tuile publique Plan IGN a renvoyé HTTP 200 et `image/png`. Les suites habituelles gardent des fournisseurs simulés exclusivement dans la pile de test. Les captures emploient des établissements de test et le fond public IGN. En développement, la migration a été appliquée et le site, le proxy Angular, l’API et Mailpit ont répondu sur 4200, 3000 et 8025. Le fichier d’environnement local est ignoré par Git.

- [Multi-communes](../test-results/phase-4/multi-communes.png), [résultats](../test-results/phase-4/resultats.png) et [fiche entreprise](../test-results/phase-4/fiche-entreprise.png).
- [Recherche cartographique](../test-results/phase-4/recherche-cartographique.png), [polygone](../test-results/phase-4/polygone.png) et [interface mobile](../test-results/phase-4/interface-mobile.png).

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
```

```powershell
npm.cmd run check
npm.cmd run test:infra
npm.cmd run test:integration
npm.cmd run test:e2e
npm.cmd run test:search:official
npm.cmd audit
```

Les recherches peuvent être partielles quand le fournisseur plafonne les pages ou le détail par unité légale. Une restriction déclarée entre deux consultations est prise en compte après détection ou expiration du répertoire local. Les données restent bornées aux pages consultées. La phase 5 attend la validation du propriétaire.

## Phase 4.1 · 2 décembre 2026

### Cartographie

Le composant d’origine fixait la hauteur et le niveau d’empilement. Il dépendait de `leaflet.css` pour le positionnement des tuiles et la découpe des couches. Dans un serveur de test relancé avec la feuille chargée, la capture d’origine reste confinée. La cause du défaut de chargement dans la session où le débordement a été signalé n’a pas pu être confirmée. L’intégration de Leaflet au point d’entrée SCSS global maintient les règles des couches dans la feuille principale. Le composant garantit sa propre position relative, son découpage et son isolation. Le redimensionnement initialise uniquement une surface mesurable, recalcule la carte et nettoie l’instance au démontage.

### Pagination, cache et progression

La phase 4 arrêtait une recherche de commune à cinq pages, 25 unités légales par page. Elle affichait ensuite zéro page restante et désactivait la reprise de cette recherche partielle. Rejouée sur Apt avec la configuration d’origine, cette stratégie redonne exactement 19 entreprises et 22 établissements. La page 6 officielle contenait 25 unités légales. Le code INSEE d’Apt, 84003, et les critères de la requête ont été confirmés.

Le plafond local de cinq pages a été retiré. Le moteur vérifie la fin pratique après une page pleine, utilise 100 établissements associés au maximum et mémorise le périmètre, la page principale et la tranche d’établissements. La fenêtre officielle vaut 400 pages de 25. La page 401 a renvoyé HTTP 400. La pagination associée a renvoyé la même tranche sur la recherche géographique testée. Sur le SIREN de contrôle, le fournisseur a déclaré 13 143 établissements mais n’a livré ni liste `matching_etablissements` utile ni liste distincte d’établissements dans les pages testées. Le worker détecte les répétitions de tranches et indique la limite si elle touche une recherche. [Documentation officielle](https://recherche-entreprises.api.gouv.fr/docs/) · [Détails du fournisseur](DATA_PROVIDERS.md)

Les anciennes entrées de cache produites par la stratégie précédente ont été invalidées par une migration ciblée. Les nouvelles clés incluent le périmètre, les critères normalisés, la version de stratégie et les deux numéros de page. Les résultats d’historique sont conservés. Une tâche interrompue enregistre son curseur et peut reprendre avec « Continuer la recherche ». « Actualiser les données » lance une tâche avec récupération fraîche. « Détails de la recherche » présente les exclusions et les écarts entre unités légales et établissements. Le tableau et les exports gardent les établissements diffusibles sans coordonnées dont le code INSEE correspond.

### Mesures réelles

Les temps vont de la création de la tâche jusqu’aux écritures dans la base de test. Le géocodage complémentaire IGN a été désactivé pour isoler l’effet de la pagination. Les deux recherches concurrentes ont alterné entre organisations. Le rejeu d’origine mesure cinq requêtes et leur normalisation avec la cadence du script. Les mesures après correction traversent le worker et PostgreSQL en déclenchant la prochaine étape dès la fin de la précédente. Elles excluent le rafraîchissement du navigateur.

| Recherche                     | Unités annoncées | Pages lues | Appels API | Unités distinctes affichées | Établissements distincts affichés |   Temps |
| ----------------------------- | ---------------: | ---------: | ---------: | --------------------------: | --------------------------------: | ------: |
| Apt avant correction          |            3 823 |          5 |          5 |                          19 |                                22 |  3,25 s |
| Apt après correction          |            3 823 |        156 |        156 |                       1 718 |                             1 778 | 43,60 s |
| Apt, cache chaud              |            3 823 |        156 |          0 |                       1 718 |                             1 778 |  1,94 s |
| Apt, 0 à 19 salariés          |            3 823 |        156 |        156 |                         283 |                               287 | 78,44 s |
| Apt et Saint-Saturnin-lès-Apt |            4 870 |        198 |        198 |                       2 269 |                             2 345 | 88,34 s |
| Apt, actualisation forcée     |            3 823 |        156 |        156 |                       1 718 |                             1 778 | 40,31 s |

L’API annonçait 153 pages. Les dernières pages pleines ont conduit à 156 pages effectives et 3 877 occurrences d’unités légales reçues. Le total annoncé est une estimation d’unités légales, tandis que le tableau affiche des SIRET distincts admissibles. Sur le parcours principal, 8 628 occurrences d’établissements ont donné 1 778 lignes uniques après retrait de 3 056 occurrences à diffusion restreinte, 1 269 occurrences d’établissements fermés, 603 hors commune et 1 922 doublons. Quinze lignes diffusibles sans coordonnées sont restées dans le tableau. La première page corrigée est arrivée en 627 ms. Le cache a servi 156 pages sur 156 à la relance.

Le résultat est complet au sens des pages effectivement accessibles sur cette requête. Une extraction garantie au niveau de chaque établissement au-delà des limites observées nécessiterait un index local filtré par commune issu des stocks Sirene. Aucun import national n’a été lancé. [Stocks Sirene gratuits](https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret)

### Fichiers et captures

- Backend de recherche et tests dans `apps/backend/src/search/` et `apps/backend/src/testing/`. Migration additive `1796342400000-improve-search-pagination.ts`. Contrat partagé dans `packages/shared/src/search.ts`.
- Interface, carte et appels dans `apps/frontend/src/app/search/`. Point d’entrée SCSS et configuration Angular. Scénarios responsive et captures dans `tests/design.e2e.spec.ts`.
- Configuration des limites dans `.env.example`. Guides [Fournisseurs](DATA_PROVIDERS.md), [Moteur de recherche](SEARCH_ENGINE.md) et [Géographie](GEOGRAPHY.md).

| Vérification                                      | Réussis | Échoués |
| ------------------------------------------------- | ------: | ------: |
| Tests unitaires et builds via `npm.cmd run check` |      13 |       0 |
| Intégration sur la pile PostgreSQL isolée         |      27 |       0 |
| Playwright avec le fond IGN                       |      12 |       0 |
| Mesure officielle sur la pile isolée              |       1 |       0 |

Le scénario responsive contrôle les tuiles et les couches par styles calculés et vérifie que les zones justes en dehors de la carte ne capturent aucun élément Leaflet. Il couvre 375, 768, 1280 et 1920 px, les deux thèmes, le zoom, les popups, l’accès au tableau et à l’export, le menu mobile et la réutilisation d’une seule instance entre les modes. Les scénarios existants vérifient le rayon, le polygone et les parcours de compte. `npm.cmd audit` ne signale aucune vulnérabilité. La migration a été appliquée localement et le contrôle de comptage a retrouvé les deux comptes présents avant l’opération. Le site, le proxy API et la feuille contenant les styles Leaflet ont répondu HTTP 200.

- [Après correction en 1280 px](../test-results/phase-4-1/apres-1280.png)
- [Après correction en 375 px, thème sombre](../test-results/phase-4-1/apres-375.png)
- [Rayon](../test-results/phase-4-1/apres-rayon.png) et [polygone](../test-results/phase-4-1/apres-polygone.png)

La phase 4.1 a ensuite été validée fonctionnellement par le propriétaire à l’ouverture de la phase 5.

## Phase 5 · 2 décembre 2026

### Livrables

- Ajout individuel, par sélection ou par résultats filtrés depuis la recherche, avec contrôle de diffusion et déduplication par organisation et SIRET. Le tableau indique les établissements déjà présents.
- Portefeuille paginé, listes, pipeline Kanban avec alternative clavier, fiche prospect, contacts privés, notes, chronologie et opportunités.
- Sessions de phoning persistantes, confirmation des appels, rappels, rendez-vous, prévention des doublons et contrôle des oppositions.
- Agenda en vues journée, semaine, mois et liste, gestion des chevauchements, relances et notifications internes. Indicateurs et tâches prioritaires alimentés par les transactions réelles.
- Imports XLSX et CSV avec aperçu, correspondance des colonnes et résolution officielle. Exports simplifiés ou avancés, incluant les notes seulement sur sélection explicite.

| Emplacement                                          | Créations et modifications                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/backend/src/crm/`                              | DTO, services commerciaux, accès, import, export, entités, API et tests unitaires                                                     |
| `apps/backend/src/database/`                         | Migration additive et réversible `CreateCrm1796428800000` et enregistrement des entités                                               |
| `apps/backend/src/search/` et `application.ts`       | Réemploi du répertoire, de la sélection et de l’export, limites de lecture JSON particulières aux deux opérations d’import concernées |
| `apps/frontend/src/app/crm/`                         | Portefeuille, fiche, listes, import, phoning, calendrier, relances, cloche et tableau de bord                                         |
| Frontend existant                                    | Boutons CRM dans les résultats, routage, espace client et textes de disponibilité                                                     |
| `packages/shared/src/crm.ts`, tests et documentation | Contrats, tests HTTP et Chromium, règles commerciales et captures                                                                     |

Les routes client sont `/app/prospects`, `/app/prospects/:id`, `/app/listes`, `/app/import`, `/app/phoning`, `/app/calendrier` et `/app/relances`. La cloche et le tableau de bord sont intégrés à l’espace client. Les opérations REST et leurs DTO figurent dans Swagger sous le groupe CRM. [Détail des endpoints](CRM.md) · [Permissions et rétention](COMMERCIAL_PERMISSIONS.md)

Le projet réutilise Angular CDK **22.3.0** pour le Kanban et ExcelJS **4.4.0** pour les feuilles de calcul. Les deux bibliothèques utilisent la licence MIT et étaient déjà présentes. Le calendrier repose sur les composants Angular. Le chargement initial de production reste sous le seuil Angular de 500 kB observé dans le build.

### Vérifications

| Suite                                                                           |         Réussis | Échoués |
| ------------------------------------------------------------------------------- | --------------: | ------: |
| TypeScript, ESLint, Prettier, tests unitaires et builds via `npm.cmd run check` |              18 |       0 |
| Intégration PostgreSQL et Mailpit isolés                                        |              34 |       0 |
| Playwright Chromium                                                             |              13 |       0 |
| `npm.cmd audit`                                                                 | 0 vulnérabilité |       — |

Les contrôles incluent le CSRF existant, le rôle VIEWER, les refus entre organisations, la fraîcheur des données publiques, la prévention des formules CSV, la lecture sans calcul du XLSX, les doublons, les ambiguïtés d’import, les restrictions conservées au réimport et le passage des heures d’été et d’hiver à Paris. Les tests de navigateur vérifient l’ajout au CRM, le changement de colonne au clavier, la reprise d’une session après rechargement et le rendez-vous saisi depuis le phoning. Le phoning est contrôlé à 375, 768, 1280 et 1920 px. La recherche, le rayon, le polygone et les contrôles Leaflet existants sont rejoués.

Le premier passage d’intégration a détecté une régression de lecture des formulaires d’authentification après l’ajout du parseur d’import. Le serveur monte désormais un parseur plafonné pour les deux routes d’import et conserve les parseurs ordinaires pour les autres routes. Le scénario navigateur attend la disponibilité effective de l’import et confirme sa réponse HTTP avant les assertions sur l’aperçu.

La migration de développement a conservé les **2 comptes**, **6 recherches** et **1 959 résultats** comptabilisés avant l’opération. Le site local, le proxy de santé et le document Swagger ont répondu HTTP 200 après migration. Les fixtures et captures ont utilisé la pile de test. L’environnement local reste ignoré par Git.

### Captures Playwright

- [Recherche avec ajout CRM](../test-results/phase-5/recherche-ajout.png), [Mes prospects](../test-results/phase-5/prospects.png), [Listes](../test-results/phase-5/listes.png) et [Kanban](../test-results/phase-5/pipeline.png).
- [Fiche prospect](../test-results/phase-5/fiche-prospect.png), [Import Excel](../test-results/phase-5/import-excel.png), [Phoning](../test-results/phase-5/phoning.png) et [Phoning mobile](../test-results/phase-5/phoning-mobile.png).
- [Calendrier](../test-results/phase-5/calendrier.png), [Relances](../test-results/phase-5/relances.png) et [Tableau de bord](../test-results/phase-5/tableau-de-bord.png).

### Démarrage, limites et validation

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
npm.cmd run check
npm.cmd run test:infra
npm.cmd run test:integration
npm.cmd run test:e2e -- --output=test-results/validation-phase-5
npm.cmd audit
```

Le rapprochement sans SIRET interroge la première page de la source officielle et demande une sélection humaine en cas d’ambiguïté. Les requêtes sur les résultats, l’historique et les contacts bornent le nombre d’éléments retournés. Les imports et sessions de phoning sont limités à 500 éléments, et les exports CRM à 2 000 lignes. La diffusion publique peut être actualisée pour débloquer un contact lorsque la fiche est trop ancienne. Les coordonnées privées et notes restent consultables selon les droits. Les règles définitives de rétention avant une mise en production restent à valider. La phase 6 attend la validation du propriétaire.

## Phase 5.1 · 3 décembre 2026

### Import et liste

L’écran de phase 5 partait d’une table présentant chaque rapprochement. Le navigateur envoyait une requête par ligne, puis l’utilisateur déclenchait une confirmation séparée. Les associations certaines étaient déjà sélectionnées automatiquement. Certaines colonnes d’export, dont « Adresse complète » et « Nom du gérant ou dirigeant », n’étaient pas reconnues par la correspondance de noms exacte.

Le parcours propose désormais le fichier, la destination et un seul lancement. Une nouvelle liste reprend par défaut le nom du fichier. Les colonnes des exports de Prospection Zone Pro sont détectées et les corrections de correspondance sont repliées. Le serveur traite des groupes de 25 lignes. L’écran affiche le nombre de lignes traitées et permet de retrouver le bilan après actualisation ou fermeture de la page. Les résultats d’un import appartiennent à son auteur dans l’organisation active.

Le répertoire fournit une association directe par SIRET. Les autres cas passent par la file officielle et son cache. Les échecs temporaires du fournisseur peuvent remettre le lot en attente. L’import rattache les doublons à la liste, complète les données manquantes et garde les valeurs et historiques renseignés. Les exceptions sont isolées dans le bilan avec une correction facultative et un rapport CSV. La fraîcheur publique, les droits et les oppositions sont revérifiés lors de l’écriture. [Règles et limites de l’import](IMPORTS.md)

### Phoning

Les actions de Mes prospects donnent accès aux listes, à leur création, à l’import et au phoning. Les listes affichent leur progression, leurs prospects et les relances et rendez-vous ouverts. Le bouton Phoning présélectionne la liste depuis ces cartes et depuis le bilan d’import.

Le phoning démarre à partir de la liste choisie. Une session existante peut être reprise ou remplacée explicitement. Les options de filtrage restent dans une section repliée. Le commercial traite un prospect à la fois, peut saisir un numéro absent et ouvrir lui-même une recherche Google. Il peut aussi enregistrer un numéro introuvable sans incrémenter les appels. Un résultat confirmé avance la session. La pause, les prospects passés et les résultats enregistrés restent disponibles après actualisation. [Parcours et résultats](PHONING.md)

### Migrations et fichiers

| Emplacement                                                                  | Modifications                                                                                                                                                         |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/backend/src/crm/`                                                      | Détection des colonnes, traitement et suivi des lots, correction des exceptions, indicateurs de liste, choix et reprise des sessions, validation du téléphone courant |
| `apps/backend/src/database/`                                                 | `AddCrmImportJobs1796515200000` et `TrackImportRetries1796515200001`                                                                                                  |
| `apps/backend/src/application.ts` et `packages/shared/src/crm.ts`            | Taille des requêtes d’import et contrats CRM                                                                                                                          |
| `apps/frontend/src/app/crm/`                                                 | Import guidé, raccourcis et listes, phoning tactile, saisie du téléphone et bilan de session                                                                          |
| `apps/backend/src/testing/auth.integration.ts` et `tests/design.e2e.spec.ts` | Import en volume, formats d’export réels, oppositions, reprise et captures                                                                                            |
| Documentation                                                                | README, CRM, IMPORTS, PHONING, DATABASE, ROADMAP et PROGRESS                                                                                                          |

Les deux migrations ont été appliquées à la base de développement. Les comptages avant et après concordent pour les **2 comptes**, **7 recherches**, **1 977 résultats**, **8 prospects** et **1 liste**. Aucun enregistrement de test n’a été créé dans cette base.

### Tests et captures

Le scénario de 500 lignes a créé et rattaché **498 prospects**, consolidé **1 doublon** et conservé **1 ligne invalide** à corriger. Il a rejoué les exports CRM CSV et XLSX sur une liste existante et vérifié la conservation du téléphone et de la note. Les tests de phoning couvrent la reprise, l’ajout d’un numéro en cours de session, les relances et rendez-vous, les oppositions et la distinction entre un appel et un numéro introuvable.

| Vérification                                                                         | Réussis | Échoués |
| ------------------------------------------------------------------------------------ | ------: | ------: |
| Tests unitaires via `npm.cmd run check`                                              |      18 |       0 |
| Intégration avec `npm.cmd run test:integration`                                      |      37 |       0 |
| Playwright avec `npm.cmd run test:e2e -- --output=test-results/validation-phase-5-1` |      14 |       0 |

TypeScript, ESLint, Prettier et les builds Angular et NestJS passent. Les scénarios réutilisent les tests des phases précédentes. Les nouveaux contrôles couvrent l’accès depuis le bilan et la liste, la sélection directe, une nouvelle tentative fournisseur simulée et la reprise en thème clair et sombre sur mobile. Le premier test des 500 lignes a révélé un type SQL incompatible dans la fixture. Le premier passage navigateur rechargeait la page avant la confirmation de la pause. La fixture est typée explicitement et le scénario attend l’état « Session en pause » avant de recharger.

Le proxy API et la route locale d’import répondent HTTP 200 après migration. Swagger expose les routes de traitement des imports et de saisie du téléphone.

Les captures ont été produites sur la pile de test avec des comptes de démonstration isolés.

- [Destination de l’import](../test-results/phase-5-1/import-destination.png), [Progression de l’import](../test-results/phase-5-1/import-progression.png) et [Bilan de l’import](../test-results/phase-5-1/import-bilan.png).
- [Sélection de la liste](../test-results/phase-5-1/phoning-liste.png), [Téléphone manquant sur mobile](../test-results/phase-5-1/phoning-sans-telephone-mobile.png), [Thème sombre sur mobile](../test-results/phase-5-1/phoning-mobile-sombre.png) et [Rappel sur mobile](../test-results/phase-5-1/phoning-rappel-mobile.png).

Le fichier accepte jusqu’à 5 000 lignes ou 2 Mo. Le fournisseur officiel peut ralentir un fichier contenant beaucoup d’entreprises absentes du répertoire. Sans SIRET, l’association automatique exige un rapprochement unique par nom et adresse sur la première page officielle. Un import sans liste ouvre le choix des listes dans le phoning. La phase 5 reste en attente de validation manuelle.

Le propriétaire a validé les parcours des phases 1 à 5.1 à l’ouverture de la phase 6.

## Phase 6 · 3 décembre 2026

### Abonnements et consommation

Découverte, Starter, Pro et Business sont initialisées en base avec leurs tarifs et des versions immuables pour les droits acquis. Chaque organisation possède une référence gratuite, un abonnement Stripe de test éventuel et des accès offerts audités. Le catalogue public et Mon abonnement présentent les montants HT, les quotas, les états réels des modules et les parcours autorisés. Les futures fonctionnalités restent identifiées dans le catalogue.

Les contrôles serveur vérifient le rôle, l’organisation, l’abonnement et la disponibilité. Les quotas sont sérialisés par organisation. Les acquisitions CRM, import et export partagent la déduplication des SIRET. Les exports sont générés avant la vérification finale et l’envoi. Les imports en attente de quota conservent les lignes restantes et leur commande de reprise. Les périodes mensuelles suivent l’ancre contractuelle du premier paiement confirmé, y compris pour un abonnement annuel. [Règles exactes](QUOTAS.md) · [Droits](ENTITLEMENTS.md)

L’administration permet de voir les utilisateurs, organisations et abonnements, versionner les offres et tarifs, attribuer ou révoquer des accès et crédits, préparer les promotions, auditer les changements et réconcilier Stripe. Le tableau de bord sépare engagements récurrents, factures, encaissements et remboursements. Les données commerciales privées sont accessibles par le propriétaire dans l’espace de récupération. [Administration](ADMINISTRATION.md)

### Migrations, fichiers et API

| Emplacement                                                       | Modifications                                                                                  |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `apps/backend/src/billing/`                                       | Catalogue, droits, périodes et compteurs, opérations Stripe, DTO, administration, CLI et tests |
| `apps/backend/src/database/`                                      | Entités et migration additive `AddBilling1796601600000`                                        |
| `apps/backend/src/crm/`, `search/` et `identity/`                 | Autorisations, écriture des quotas, export, reprise d’import et gestion du nombre de places    |
| `apps/frontend/src/app/billing/`, `marketing/` et `layout/`       | Abonnement, accès verrouillé, pages administratives et catalogue public                        |
| `packages/shared/src/billing.ts`                                  | Contrats pour offre, droits, facture et consommation                                           |
| `apps/backend/src/testing/`, `tests/` et configuration Playwright | Fixtures d’abonnement, tests serveur, tests navigateur et suite Stripe extérieure isolée       |

La dépendance ajoutée est le SDK officiel **Stripe 23.2.0**, avec API **2026-11-18.endive** épinglée. Les endpoints sont documentés dans Swagger sous Offres publiques, Abonnement, Administration de la facturation et Webhook Stripe de test. L’espace client utilise `/app/abonnement` et les dix rubriques de super administration sont accessibles depuis `/admin/dashboard`. [Version SDK](https://github.com/stripe/stripe-node/releases/tag/v23.2.0)

La migration de développement a conservé **2 comptes**, **2 organisations**, **18 prospects**, **2 listes**, **7 recherches**, **1 977 résultats** et **1 appel**. Les **4 offres** sont présentes et les **2 organisations** disposent d’une référence Découverte. L’attribution d’un accès pilote Pro se fait en choisissant explicitement l’organisation. [Commande et parcours](ADMINISTRATION.md)

### Vérifications et état de Stripe

| Suite                                         | Réussis | Échoués | Ignorés |
| --------------------------------------------- | ------: | ------: | ------: |
| Tests unitaires via `npm.cmd run check`       |      22 |       0 |       0 |
| Intégration avec PostgreSQL et Mailpit isolés |      47 |       0 |       0 |
| Playwright sur la pile isolée                 |      15 |       0 |       0 |
| Suite Stripe extérieure                       |       0 |       0 |       2 |

TypeScript strict, ESLint, Prettier et les builds Angular et NestJS passent. En développement, le catalogue, la page d’abonnement, Swagger et le proxy de santé répondent après migration.

- **Socle local.** Le catalogue, les droits, la version des tarifs, l’isolation des organisations et la génération des fichiers utilisent PostgreSQL. Le scénario concurrent du dernier crédit conserve une seule création. Un import interrompu reprend après l’ajout de crédits.
- **Stripe simulé.** Les tests vérifient le tarif serveur, le rôle propriétaire, la réutilisation de la session Checkout, la signature du corps brut, la déduplication des événements, la vérification d’état sur événement tardif, l’impayé, la régularisation et la résiliation. La consultation d’une facture étrangère est refusée.
- **Stripe réel dans un bac à sable.** Les deux scénarios séparés sont ignorés faute de clé de test et de secret de webhook configurés. L’installation de Stripe CLI, le règlement par cartes de test, l’authentification bancaire et les renouvellements accélérés restent à vérifier dans le bac à sable. [Installation et scénarios](STRIPE_SETUP.md)

```powershell
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
npm.cmd run check
npm.cmd run test:infra
npm.cmd run test:integration
npm.cmd run test:e2e -- --output=test-results/validation-phase-6
npm.cmd run test:stripe:real
```

Le lancement initial de la suite Stripe séparée a nettoyé le dossier de captures partagé. Les deux configurations Playwright écrivent désormais dans des sous-dossiers distincts. Les captures reproductibles des phases 3 à 5.1 ont été régénérées avec la version actuelle. La capture antérieure à la correction cartographique reste indisponible.

### Captures Playwright

- [Mon abonnement](../test-results/phase-6/abonnement.png), [consommation](../test-results/phase-6/consommation.png), [comparaison](../test-results/phase-6/offres.png), [fonction verrouillée](../test-results/phase-6/fonctionnalite-verrouillee.png) et [quota atteint](../test-results/phase-6/quota-atteint.png).
- [Tableau de bord administrateur](../test-results/phase-6/admin-dashboard.png), [organisations](../test-results/phase-6/admin-organisations.png), [offres](../test-results/phase-6/admin-offres.png), [accès offert](../test-results/phase-6/admin-acces-offert.png) et [mobile](../test-results/phase-6/mobile.png).

### Recette du compte propriétaire

Le scénario Playwright ciblé passe sur la pile de test isolée. Il vérifie que le menu du compte standard masque le lien Administration, que la route d’administration lui est refusée et qu’une nouvelle inscription reçoit Découverte. Il vérifie aussi l’aller-retour depuis le menu du profil entre `/app/dashboard` et `/admin/dashboard` pour un super administrateur.

En développement, `admin:bootstrap` a attribué le premier rôle global `SUPER_ADMIN` au compte propriétaire existant. Son rôle `OWNER` a été conservé. Le service d’administration a ensuite attribué un accès Business offert sans expiration. La référence gratuite est restée en place et aucun identifiant Stripe ni revenu n’a été ajouté. Les empreintes avant et après sont identiques pour les données vérifiées, dont 18 prospects, 2 listes, 8 recherches, 1 contact et 22 activités.

### Phase 6.1 · Configuration du bac à sable Stripe

Le `.env` local ignoré par Git est configuré en mode `test`. Stripe CLI 1.55.17 a été installée avec WinGet et connectée avec la clé de test du bac à sable Prospection pro. Le relais local transmet les événements au backend et le secret de signature est renseigné dans `STRIPE_WEBHOOK_SECRET`. Le backend refuse une requête sans signature avec HTTP 400 et accepte les événements signés avec HTTP 200. [Guide Stripe](STRIPE_SETUP.md)

La lecture distante confirme trois produits et six tarifs actifs en euros HT. Starter coûte 19 € par mois ou 190 € par an, Pro 39 € ou 390 € et Business 99 € ou 990 €. Le portail client de test est actif pour les moyens de paiement, les informations de facturation et les factures. Le service de facturation a ouvert une session hébergée qui répond HTTP 200.

Les 22 tests unitaires et 47 tests d’intégration simulée passent. Les deux scénarios Playwright Stripe externes ont chacun réussi lors d’une exécution dédiée. Le premier vérifie l’ouverture de Checkout hébergé. Le second vérifie l’état `ACTIVE` et la facture payée du compte pilote après un règlement de test de 19 € via l’API Stripe. L’événement signé `invoice.paid` a été traité par le backend. La saisie et la soumission du formulaire hébergé, la 3D Secure et les renouvellements accélérés restent à vérifier. Le compte propriétaire et son accès Business offert sans expiration ont été vérifiés en lecture seule après la recette.

## Phase 7 · 4 décembre 2026

Le module Tournées permet la création depuis une liste, une fiche ou une sélection, les préférences privées, le calcul asynchrone, l’ajustement manuel, la carte Leaflet, la feuille de route CSV et imprimable et l’exécution mobile. Le calendrier affiche les tournées distinctement des rendez-vous. Les résultats utilisent les notes, activités, oppositions, relances et formulaires du CRM. Les indicateurs d’administration ne révèlent aucune adresse ou note commerciale. [Parcours](ROUTES.md) · [Terrain](FIELD_PROSPECTING.md)

Le module NestJS est dans `apps/backend/src/routes/`, les vues Angular dans `apps/frontend/src/app/routes/` et les contrats dans `packages/shared/src/routes.ts`. Les modifications d’intégration couvrent les droits, la consommation, le CRM, le calendrier, le géocodage et la navigation. Aucune dépendance npm n’a été ajoutée. Le moteur externe local est l’image Docker OSRM officielle, épinglée à son empreinte. [Fournisseurs](ROUTING_PROVIDERS.md)

La migration additive `AddRoutes1796688000000` est appliquée sur PostgreSQL de développement. Avant et après migration, la base contient 4 comptes, 4 organisations, 18 prospects, 2 listes, 8 recherches, 1 contact, 22 activités et 1 appel. Le rôle `SUPER_ADMIN`, le rôle `OWNER` et l’accès Business offert sans expiration ont été vérifiés après migration. Les endpoints sont documentés dans Swagger sous Tournées commerciales et Administration technique des tournées. [Base de données](DATABASE.md)

### Mesure routière réelle autour d’Apt

Le scénario utilise le départ public de l’office de tourisme d’Apt, des adresses professionnelles à Apt, Gargas et Saignon et un rendez-vous fixe à Saignon. Les mêmes quatre visites entrent dans les deux ordres. OSRM charge un extrait régional Provence-Alpes-Côte d’Azur. Le réseau national n’est pas chargé. [Départ public](https://www.luberon-apt.fr/pratique/horaires-d-ouverture-des-bureaux-d-information-touristique) · [Gargas](https://www.luberon-apt.fr/restaurants-luberon/la-petite-ecole-2702083) · [Saignon](https://saignon.fr/)

| Mesure                    | Référence | Optimisation |
| ------------------------- | --------: | -----------: |
| Candidats planifiés       |       4/4 |          4/4 |
| Distance routière estimée |  33,96 km |     20,99 km |
| Temps de conduite estimé  | 54 min 29 |    33 min 52 |

Gain mesuré sur ce scénario de 12,97 km et 20 min 37 s. Le calcul à froid a pris de 178 à 284 ms et deux requêtes sur les deux exécutions. Le recalcul avec matrice en cache a pris de 17 à 19 ms et une requête de tracé. Le rendez-vous de 10 h 30 et la pause de 12 h sont respectés. L’estimation de fin est à 13 h 10. Les temps de traversée de Gargas vers Saignon et dans le sens inverse étaient respectivement de 836,1 et 866,2 secondes. Il s’agit d’une insertion faisable déterministe suivie d’une amélioration locale. [Algorithme](ROUTE_OPTIMIZATION.md)

Les quotas sont de 50 pour Pro et 200 pour Business. Le contrôle final du crédit a lieu dans la transaction de publication, avec la clé d’idempotence. Les recalculs inclus et la confirmation de crédit suivent les règles du [guide des tournées](ROUTES.md). Les régressions d’authentification, de CRM et de facturation utilisent les fournisseurs simulés sur leur pile dédiée.

### Commandes de vérification

| Suite                                             | Réussis | Échoués |
| ------------------------------------------------- | ------: | ------: |
| Jest unitaire                                     |      27 |       0 |
| Intégration isolée                                |      48 |       0 |
| Playwright sur pile isolée                        |      16 |       0 |
| Fournisseur routier réel                          |       1 |       0 |
| Parcours Playwright avec OSRM et tuiles IGN réels |       1 |       0 |

TypeScript strict, ESLint, Prettier et les builds Angular et NestJS ont réussi. L’intégration a vérifié la concurrence du dernier crédit, l’absence de débit sur échec, un seul enregistrement CRM pour deux écritures concurrentes et l’isolation en lecture entre organisations. Playwright vérifie les quatre largeurs demandées, les thèmes clair et sombre, le refus par offre, Waze, la relance et le rendez-vous.

```powershell
docker start pz-osrm-apt
npm.cmd run db:migrate
npm.cmd run dev
npm.cmd run check
npm.cmd run test:infra
npm.cmd run test:integration
npm.cmd run test:e2e -- --output=test-results/validation-phase-7
$env:PZ_VERIFY_OSRM='true'
$env:ROUTING_OSRM_URL='http://127.0.0.1:5000'
npm.cmd run test:routes:real
```

### Captures Playwright

Les captures utilisent un compte isolé et des libellés de test. Le tracé de la carte provient d’OSRM et les tuiles IGN étaient chargées avant la prise de vue.

- [Mes tournées](../test-results/phase-7/mes-tournees.png), [sélection de la liste](../test-results/phase-7/selection-liste.png) et [préparation de la journée](../test-results/phase-7/preparation-journee.png).
- [Tournée optimisée](../test-results/phase-7/tournee-optimisee.png), [carte](../test-results/phase-7/carte.png) et [programme horaire](../test-results/phase-7/programme-horaire.png).
- [Mode terrain sur smartphone](../test-results/phase-7/mode-terrain-mobile.png), [résultat de visite](../test-results/phase-7/resultat-visite.png) et [bilan](../test-results/phase-7/bilan.png).

La couverture routière locale dépend de l’extrait OSRM et les estimations excluent le trafic en temps réel. Le parcours terrain enregistre les activités, relances et liens CRM. Le calcul sur le terrain requiert un point de reprise choisi et une connexion au serveur local. Le contrôle externe du moteur de recherche n’a pas été relancé dans cette phase. Les vérifications Stripe reportées restent des prérequis de mise en production. La phase 8 attend la validation du propriétaire.

## Préparation du MVP commercial · 23 décembre 2026

La vitrine, le tableau de bord et la navigation mettent en avant la recherche, la carte, l’historique et les exports. Les filtres principaux se trouvent dans le formulaire et les filtres techniques dans une section repliable. Le tableau de bord présente l’offre, les lignes exportées, les crédits restants, leur renouvellement et les recherches récentes. Le canal support reste à renseigner.

Le catalogue expose Découverte, Starter à 19 € HT par mois ou 190 € par an et Pro à 39 € HT par mois ou 390 € par an. Les versions existantes et les identifiants de tarifs Stripe restent utilisés. La migration additive mémorise les droits des contrats Stripe déjà en cours pour leur version et leur souscription actuelles. La publication et l’accès pilote sont audités et modifiables depuis `/admin/modules`. Les routes et endpoints appliquent ces droits. Le compte propriétaire local bénéficie toujours de Business offert sans expiration. Le CRM, les imports, le phoning, le calendrier, le GPS et les tournées sont activés explicitement pour son organisation pilote.

L’estimation avant export affiche les lignes et nouveaux crédits concernés. Le serveur recontrôle restrictions et quotas après génération et comptabilise dédoublonnement et débit dans une transaction. Les consultations de résultats et fiches sont limitées par organisation. Les exports utilisent des cellules texte pour les SIRET en XLSX et un CSV UTF‑8 avec protection contre les formules.

Les vérifications locales ont donné 27 tests unitaires, 49 tests d’intégration, 16 scénarios Playwright de régression et un scénario dédié au MVP sur mobile et ordinateur. Elles couvrent l’inscription par Mailpit, la séparation de deux organisations, le refus d’accès aux modules masqués, un CSV de dix lignes pour Découverte suivi d’un refus et un XLSX de 320 lignes pour Starter dont le réexport ne débite rien.

La mesure officielle à froid sur Apt a retourné 1 770 établissements en 155 pages et 155 appels. La répétition à chaud a retrouvé les mêmes 1 770 établissements, avec zéro appel au fournisseur. Le scénario concurrent a obtenu 285 établissements avec le filtre d’effectif à Apt et 2 336 sur deux communes. L’actualisation, la recherche par SIREN et la recherche par SIRET ont abouti. La couverture dépend du fournisseur et de ses données visibles.

La connexion au bac à sable Stripe est confirmée. Un client de recette isolé a permis de vérifier via l’API un succès, un refus, la demande de 3D Secure, la facture Starter payée, un renouvellement réussi, un renouvellement refusé, la régularisation, le passage à Pro et la résiliation.

La recette du formulaire hébergé a utilisé des comptes pilotes vérifiés via Mailpit et initialement sur Découverte. Avec une carte Stripe de test standard, le Checkout hébergé de Starter mensuel s’est terminé, le navigateur est revenu vers le site et Stripe a émis une facture de test payée de 19 €. Le relais local a livré `invoice.paid`, `checkout.session.completed` et `customer.subscription.created`. Le serveur a traité chaque événement une fois en environnement `TEST`. La base et le scénario navigateur `npm run test:stripe:real` avec l’étape `etat` ont confirmé Starter actif et la facture payée.

Le parcours 3D Secure 2 a d’abord bloqué sur le bouton de confirmation du défi de démonstration. Dans Chromium, le clic souris sur **COMPLETE** n’a pas soumis le formulaire du défi. Sur le même écran, la touche Entrée a déclenché la soumission et Stripe l’a acceptée. La confirmation au clavier a également abouti dans Edge. Les deux parcours sont revenus au site avec un résultat 3D Secure `authenticated` et une facture de test de 19 € payée. Les événements signés `checkout.session.completed`, `invoice.paid` et `customer.subscription.created` ont été traités une fois par paiement en environnement `TEST`. Le premier contrôle navigateur a reçu une réponse HTTP 502, puis a réussi au rejeu.

La page Mon abonnement recharge ses données à chaque changement d’organisation. Les écritures dans le cache d’abonnement ne relancent plus ce chargement et ne vident plus l’affichage des factures. Le scénario navigateur Stripe vérifie aussi le statut affiché de l’offre et la ligne de facture payée.

Le SMTP de production accepte une configuration authentifiée et chiffrée, testable dès qu’un domaine et un fournisseur ont été validés. [Conditions de lancement, budget et étapes exactes](LAUNCH_CHECKLIST.md)

## Recette Stripe du 24 décembre 2026

Un compte pilote vérifié par Mailpit a été lié à une horloge du bac à sable avant son premier Checkout. La carte de refus a produit `card_declined` dans le formulaire hébergé. Mon abonnement affichait encore Découverte, sans facture. Le paiement de test suivant sur la même session a activé Starter à 19 € par mois. Le passage à Pro depuis le site a affiché puis facturé 20 € de prorata. Le tarif est passé à 39 € par mois et le quota de 1 000 à 5 000 prospects.

L’horloge Stripe a déclenché le renouvellement du 24 janvier 2027. La facture de 39 € était payée, Pro actif et l’échéance suivante affichée au 24 février. Un refus au second renouvellement a produit `invoice.payment_failed`, le statut Paiement à régulariser et une facture à payer. Le règlement de cette facture par l’API du bac à sable a rétabli Pro actif après `invoice.paid`.

La résiliation depuis Mon abonnement a conservé Pro jusqu’au 24 mars 2027 dans la simulation. Après l’échéance, `customer.subscription.deleted` a été traité. Le site affichait Découverte, Expiré, les quatre factures payées et le bouton de récupération des données. Les 16 événements du pilote ont tous été traités une fois en environnement `TEST`.

La première facture de renouvellement en brouillon avait placé le compte en attente avant la fin de la période payée. La réconciliation conserve désormais cette période jusqu’à son échéance. Le second renouvellement a confirmé ce comportement sur le site. Le compteur mensuel dépend de l’horloge locale. Sur la base de test dédiée, le passage simulé à l’échéance a remis le compteur Starter de 1 à 0 et les crédits restants de 999 à 1 000. Les 27 tests unitaires, les 49 tests d’intégration, le scénario navigateur ciblé sur la facturation et les contrôles de compilation, de typage et de formatage ont réussi.

## Documents commerciaux et confidentialité · 24 décembre 2026

Les quatre pages juridiques présentent les règles d’accès, les sources publiques, les restrictions de prospection, les abonnements, les cookies et les durées connues. L’inscription donne accès aux CGU et à la confidentialité. Mon abonnement donne accès aux CGV. Les pages conservent le statut de brouillon et la directive `noindex, nofollow`. Le typage Angular, ESLint, Prettier et les deux scénarios Playwright ciblés ont réussi sur la pile de test.

La publication attend l’identité et les coordonnées de l’éditeur, la direction de publication, l’hébergeur, les contacts de support et de confidentialité, le régime fiscal, les conditions de remboursement et la relecture des clauses professionnelles. Les durées de conservation des données privées, les destinataires, les éventuels transferts et les bases légales restent à valider. Vérifier la concordance des CGV avec les factures et le parcours de commande avant l’ouverture des ventes.

Sources de relecture [Mentions obligatoires](https://entreprendre.service-public.gouv.fr/vosdroits/F37351) · [CGV](https://entreprendre.service-public.gouv.fr/vosdroits/F33527) · [Délais de paiement](https://entreprendre.service-public.gouv.fr/vosdroits/F23211) · [Information des personnes](https://www.cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence) · [Cookies et traceurs](https://www.cnil.fr/fr/cookies-et-autres-traceurs/que-dit-la-loi)

## Support et remboursements · 24 décembre 2026

Les CGV précisent que la résiliation mensuelle ou annuelle ne déclenche aucun remboursement automatique des jours restants. L’accès court jusqu’à l’échéance. Le support examine les erreurs de facturation et les doubles paiements au cas par cas. Les documents restent à valider avant publication.

La migration `AddSupport1798070400000` est appliquée à PostgreSQL local. Le support client et la boîte de réception SUPER_ADMIN fonctionnent sur `/app/support` et `/admin/support`. Les échanges sont consultables dans le site. L’adresse de secours pour les visiteurs reste à renseigner. La durée de conservation des tickets est à définir avec celle des autres données privées.

Le contrôle `npm run check` a réussi avec 27 tests unitaires. Les 50 tests d’intégration ont validé notamment la protection CSRF, l’isolation des tickets et le rejet des réponses concurrentes. Les trois parcours navigateur ciblés ont vérifié la vitrine, l’administration et le support. Le test de support a confirmé la création, la réponse, la fermeture, la réouverture, le changement d’organisation et la largeur mobile de 375 px.

## Préproduction privée · 24 décembre 2026

Le [guide de préproduction](PREPRODUCTION.md) détaille le service Render gratuit, la base Neon et les emails Brevo. Le point d’entrée dédié protège le site et l’API avec un code pilote, conserve le contrôle de santé public et désactive Swagger. Les migrations de la base Neon utilisent une connexion TLS vérifiée. Le mode pilote exclut Stripe et les tournées.

Sur la pile locale dédiée, la page Angular de connexion a été chargée dans Chromium. Les accès sans code ont reçu HTTP 401. Le contrôle de santé a répondu HTTP 200 et Swagger HTTP 404. L’inscription, la vérification d’adresse, les cookies sécurisés et la réinitialisation ont été testés avec un transport Brevo simulé. Le contrôle `npm run check` et les 50 tests d’intégration ont réussi. Les connexions aux services distants et la réception des emails restent à vérifier après autorisation de mise en ligne.

## Recette en ligne · 26 décembre 2026

Render a déployé le commit `569db71` de `codex/preproduction` sur [le site pilote](https://prospection-zone-pro-pilote.onrender.com/). Le contrôle de santé a confirmé la connexion PostgreSQL à Neon. Sans code pilote, l’accueil et `/api/auth/me` ont répondu HTTP 401. Le propriétaire a confirmé la réception de l’email d’inscription envoyé via Brevo. La session connectée et l’accès à la page de recherche ont été vérifiés dans le navigateur.

## Navigation client · 26 décembre 2026

Sur le pilote, les clics automatisés jusqu’à l’activation du lien de navigation ont pris de 0,5 à 1,3 seconde. Ces mesures incluent le délai de pilotage du navigateur. Sur la pile locale, le parcours Historique, Support puis Tableau de bord déclenchait trois appels à `/api/auth/me` et un à `/api/billing/account` après le chargement initial.

La [navigation client](NAVIGATION.md) réutilise désormais pendant 15 secondes la session et les droits d’abonnement vérifiés en mémoire. Le même parcours a ensuite déclenché zéro appel à ces deux endpoints. Les sept scénarios Playwright ciblés ont réussi, dont l’accès direct à Recherche et la révocation de session. `npm run check` a réussi avec 27 tests unitaires et la compilation de production.

Après validation du propriétaire, Render a déployé `7f56468` sur `codex/preproduction`. Dans le même navigateur, le temps médian du clic à l’activation du lien sur sept transitions est passé de 833 ms à 337 ms après rechargement, puis à 259 ms au parcours suivant. Les mesures incluent le pilotage du navigateur. La première ouverture de Recherche après rechargement a pris 832 ms, puis 217 ms au second passage.

## Accès du propriétaire sur le pilote

La commande d’initialisation du premier administrateur a attribué le rôle global `SUPER_ADMIN` au compte vérifié du propriétaire. Son rôle `OWNER` a été confirmé. Les services de facturation ont accordé à son organisation un accès Business offert sans expiration et activé le CRM, les imports, le phoning, le calendrier et la navigation GPS pour cette seule organisation.

Le contrôle sur Neon a confirmé la source `GIFT`, l’absence d’abonnement Stripe et les huit fonctionnalités disponibles. Sur Render, la page Mon abonnement affiche Business offert et 20 000 prospects par mois. Le menu du profil ouvre l’administration et le lien de retour permet de retrouver la recherche. Les recherches et les lignes exportées n’ont pas de plafond propre à l’offre.

## Recherche par commune et effectif · 28 décembre 2026

La recherche de 0 à 19 salariés inclut les établissements non employeurs et parcourt les sections d’activité par commune. Le CSV avancé comporte 34 colonnes, avec les noms, prénoms et fonctions disponibles. Les contrôles de diffusion, d’opposition et de quotas restent appliqués. La limite technique d’export est de 20 000 lignes par défaut.

Sur la pile de test avec l’API officielle, une tâche a parcouru 1 627 pages pour Avignon et Châteaurenard, sans interruption ni motif de couverture partielle. Elle a retenu 16 271 entreprises et 16 846 SIRET uniques, dont 13 962 à Avignon et 2 884 à Châteaurenard. Le CSV contient un prénom et un nom de dirigeant pour 15 624 lignes. L’export a consommé 16 846 crédits sur l’organisation de test.

Le fichier de l’Annuaire contenait 33 973 SIRET. Après filtrage des tranches d’effectif, des statuts actifs et de la diffusion complète, 28 286 restaient. Les 16 846 SIRET exportés figurent tous dans cette référence. L’Annuaire ne fournit pas le champ d’opposition commerciale dans son CSV. La cause de chaque écart pour les 11 440 autres SIRET reste indéterminée.

Le contrôle `npm run check` a réussi avec 27 tests unitaires et la compilation de production. Les 51 tests d’intégration et les deux parcours navigateur ciblés ont réussi. Les modifications sont locales.

## Charge simultanée de la recherche · 28 décembre 2026

Les mesures locales ont utilisé l’API NestJS, PostgreSQL de test, le moteur de recherche et des sessions authentifiées. Chaque client avait sa propre organisation Business. Le fournisseur simulé répondait en 100 ms et la file du projet conservait son débit initial de 3 requêtes par seconde, puis jusqu’à 5. Les clients vérifiaient l’état toutes les 1,5 seconde. Un compte supplémentaire consultait `/api/auth/me` pendant la charge.

Chaque scénario a démarré sans page en cache pour les données fictives testées. Une ville comptait 21 pages et 420 établissements. Les six scénarios se sont terminés avec les résultats attendus. Une consultation interorganisation a été refusée avec HTTP 404 à chaque scénario.

| Clients | Même ville, dernier résultat | Villes distinctes, dernier résultat | Appels fournisseur, même ville | Appels fournisseur, villes distinctes |
| ------- | ---------------------------- | ----------------------------------- | ------------------------------ | ------------------------------------- |
| 2       | 6,24 s                       | 9,24 s                              | 21                             | 42                                    |
| 5       | 4,71 s                       | 21,76 s                             | 21                             | 105                                   |
| 10      | 6,40 s                       | 43,55 s                             | 21                             | 210                                   |

Le dernier client a obtenu sa première page en 3,15 secondes au maximum. Avec dix villes, 95 % des lectures du profil ont pris au plus 18 ms. La réutilisation de 189 pages sur les 210 traitées explique le gain pour dix clients sur la même ville. Le fournisseur et les données étaient simulés. Ces durées ne mesurent pas la capacité de Render ou de Neon.

Sur le scénario de volume Avignon, les dix organisations ont chacune reçu 13 962 établissements fictifs en 1 394 pages. Deux secteurs dont la dernière page était pleine ont nécessité chacun une page supplémentaire vide. Le premier passage a révélé un écart dans le nombre de pages attendu par le script de mesure. Après correction, le dernier client a obtenu sa première page en 1,78 seconde et terminé en 5 min 16 s. Sur 13 940 lectures de pages, 1 391 ont sollicité le fournisseur simulé et 12 549 ont utilisé le cache, dont trois pages vides conservées du premier passage. Les 414 lectures de profil ont pris 17 ms au 95e centile et 119 ms au maximum. Les comptes et recherches fictifs ont été retirés de la base de test.

## Actualisation locale d’Avignon et de Châteaurenard

La migration `CommuneRefresh1798156800000` a été appliquée sur PostgreSQL de développement et sur la pile de test. Le moteur prépare les communes en arrière-plan, puis réutilise leurs fiches publiques valides. Une recherche de 0 à 19 salariés sans autre filtre sélectionne les établissements directement dans PostgreSQL. [Fonctionnement](SEARCH_ENGINE.md)

Les tests ont repris les sessions Business, les réponses simulées en 100 ms et le suivi toutes les 1,5 seconde. La préparation des deux communes de 420 établissements a pris 12,82 s et 42 appels. Le tableau mesure le délai du lancement à la première page du dernier client ayant terminé, après préparation. Les autres villes partent sans cache.

| Clients | Avignon seul | Villes différentes | Appels fournisseur pour les villes différentes |
| ------- | ------------ | ------------------ | ---------------------------------------------- |
| 2       | 182 ms       | 121 ms             | 0                                              |
| 5       | 194 ms       | 14,04 s            | 63                                             |
| 10      | 237 ms       | 34,37 s            | 168                                            |

Sur les volumes simulés des deux communes, la préparation a pris 5 min 35 s pour 1 627 pages. Les dix organisations ont chacune obtenu 13 962 établissements à Avignon, en 2,03 s au maximum et sans appel externe après préparation. Les temps pour deux et cinq clients étaient de 0,90 s et 1,28 s. Le premier essai avant optimisation SQL avait pris 2,60 s pour dix clients. La recherche sur les deux communes a retourné 16 846 établissements. Le premier affichage pour dix clients a pris 0,25 s de plus qu’avant, mais la recherche complète est passée de 5 min 16 s à 2,03 s. Les mesures portent sur la pile locale.

Les 27 tests unitaires, les 52 tests d’intégration et la compilation de production ont réussi. Les tests ont vérifié l’unicité des actualisations, l’isolation des organisations, la détection des nouvelles fiches, l’inactivité, les changements d’effectif, les oppositions et l’expiration. Le code est local.
