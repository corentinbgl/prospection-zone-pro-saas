# Prospection Zone Pro SaaS

Socle d’une plateforme française de prospection B2B. Le monorepo npm contient le client Angular, l’API NestJS et leurs types partagés.

## Prérequis

- Node.js 24 LTS à partir de 24.22.3, npm 11 et Git.
- Docker Desktop démarré sous Windows avec des conteneurs Linux et Docker Compose. L’image PostGIS utilisée cible Linux amd64.

## Démarrage local sous PowerShell

À la racine du dépôt, initialisez `.env` une seule fois. La commande génère un mot de passe local et conserve un fichier déjà présent.

```powershell
if (-not (Test-Path .env)) {
  $motDePasse = node -p "require('node:crypto').randomBytes(24).toString('hex')"
  (Get-Content -Raw .env.example).Replace('replace-with-local-password', $motDePasse) |
    Set-Content -Encoding ascii -NoNewline .env
}
```

PostgreSQL utilise **5433**. Compose et NestJS lisent la même valeur dans `.env`. Ouvrez Angular sur l’origine exacte affichée ci-dessous pour que la protection CSRF accepte les formulaires.

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
```

| Service        | Adresse                                              |
| -------------- | ---------------------------------------------------- |
| Angular        | http://127.0.0.1:4200                                |
| Santé de l’API | http://127.0.0.1:3000/api/health                     |
| Swagger        | http://127.0.0.1:3000/api/docs                       |
| PostgreSQL     | `127.0.0.1:5433`                                     |
| Mailpit        | http://127.0.0.1:8025 et SMTP local `127.0.0.1:1025` |

Créez un compte sur http://127.0.0.1:4200/inscription et ouvrez le lien reçu dans Mailpit pour vérifier votre adresse avant la connexion.

Après connexion, ouvrez [Rechercher](http://127.0.0.1:4200/app/recherche) ou [Carte](http://127.0.0.1:4200/app/carte). Les établissements proviennent de sources publiques. La progression, l’historique, les fiches et les exports Excel/CSV sont accessibles depuis l’espace client.

Le parcours de lancement publie Découverte, Starter et Pro. Un super administrateur peut gérer la publication progressive et les accès pilotes dans [Disponibilité des modules](http://127.0.0.1:4200/admin/modules). Les opérations d’hébergement, de support et de mise en service sont détaillées dans la [checklist de lancement](docs/LAUNCH_CHECKLIST.md).

Ajoutez un résultat à [Mes prospects](http://127.0.0.1:4200/app/prospects), puis organisez les listes, les contacts et les opportunités. Le [phoning](http://127.0.0.1:4200/app/phoning), le [calendrier](http://127.0.0.1:4200/app/calendrier) et les [relances](http://127.0.0.1:4200/app/relances) utilisent le portefeuille actif. Les imports Excel et CSV sont accessibles depuis Mes prospects pour les rôles autorisés.

L’import détecte les colonnes du fichier et propose une destination. Le traitement continue côté serveur pendant la navigation. Depuis la liste, ouvrez le phoning pour vérifier la sélection et commencer la session. [Import Excel et CSV](docs/IMPORTS.md) · [Phoning par liste](docs/PHONING.md)

Consultez les guides [CRM](docs/CRM.md), [Phoning](docs/PHONING.md), [Calendrier](docs/CALENDAR.md), [Imports](docs/IMPORTS.md) et [Permissions commerciales](docs/COMMERCIAL_PERMISSIONS.md).

La vitrine et [Mon abonnement](http://127.0.0.1:4200/app/abonnement) utilisent le catalogue de l’API. Le site local démarre avec Découverte et les accès offerts même sans Stripe. Le propriétaire de la base peut choisir une organisation pilote et lui attribuer temporairement Pro depuis l’administration ou la CLI. [Offres et quotas](docs/BILLING.md) · [Administration](docs/ADMINISTRATION.md) · [Configuration du bac à sable](docs/STRIPE_SETUP.md)

L’état de l’API est consultable sur http://127.0.0.1:4200/etat. Les parcours publics, client et administrateur figurent dans [Navigation](docs/NAVIGATION.md).

[Mes tournées](http://127.0.0.1:4200/app/tournees) utilise le graphe OSRM servi localement. Démarrez `pz-osrm-apt` si le graphe a été préparé, renseignez `ROUTING_OSRM_URL` dans `.env` et lancez la migration. Pro et Business donnent accès au calcul. [Configuration OSRM](docs/ROUTING_PROVIDERS.md) · [Planification](docs/ROUTES.md) · [Mode terrain](docs/FIELD_PROSPECTING.md)

Utilisez `Ctrl+C` pour arrêter Angular et NestJS. `npm.cmd run db:down` arrête PostgreSQL et conserve le volume de données. Le compte et le mot de passe PostgreSQL sont initialisés à la création du volume.

## Vérifications

```powershell
npm.cmd run check
npm.cmd run db:migrations
```

`check` exécute TypeScript, ESLint, Prettier, Jest et les builds. Les tests HTTP et Chromium utilisent une pile Docker de test indépendante. Playwright démarre son API sur 13000 et son Angular sur 14200.

```powershell
npx.cmd playwright install chromium
npm.cmd run test:infra
npm.cmd run test:integration
npm.cmd run test:e2e
```

La base de test est sur 55433, son SMTP sur 11025 et son interface Mailpit sur 18025. `npm.cmd run test:infra:down` démonte uniquement la pile de test et ses données éphémères.

`npm.cmd run test:search:official` mesure séparément de vraies recherches autour d’Apt sur la pile de test. Utilisez cette commande en dehors des suites d’intégration et navigateur. Les captures de la recherche sont produites dans `test-results/phase-4/`.

Le [moteur de recherche](docs/SEARCH_ENGINE.md), les [fournisseurs](docs/DATA_PROVIDERS.md), la [cartographie](docs/GEOGRAPHY.md) et les [exports](docs/EXPORTS.md) décrivent les réglages et la couverture.

Consultez le [cahier des charges](docs/CAHIER_DES_CHARGES.md), l’[architecture](docs/ARCHITECTURE.md), les [principes de modélisation](docs/DATABASE.md), la [feuille de route](docs/ROADMAP.md) et le [journal des phases](docs/PROGRESS.md).

Les parcours, endpoints et commandes d’administration sont documentés dans [Authentification](docs/AUTHENTICATION.md). Les règles de session et d’isolation sont détaillées dans [Sécurité](docs/SECURITY.md).

La palette, les thèmes et les composants partagés figurent dans le [design system](docs/DESIGN_SYSTEM.md). Pour enregistrer les captures du parcours de test dans `test-results/`, définissez `$env:PZ_CAPTURE_UI = '1'` avant `npm.cmd run test:e2e`.
