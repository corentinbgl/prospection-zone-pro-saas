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

Le port PostgreSQL par défaut est **5432**. Sur le poste de validation, il est déjà occupé. Le fichier `.env` local utilise donc **5433**. Si vous recréez ce fichier sur ce poste, réglez `POSTGRES_PORT=5433` avant de lancer Docker. Compose et NestJS lisent la même valeur.

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run dev
```

| Service        | Adresse                                                    |
| -------------- | ---------------------------------------------------------- |
| Angular        | http://127.0.0.1:4200                                      |
| Santé de l’API | http://127.0.0.1:3000/api/health                           |
| Swagger        | http://127.0.0.1:3000/api/docs                             |
| PostgreSQL     | `127.0.0.1:5432` par défaut, `127.0.0.1:5433` sur ce poste |

Utilisez `Ctrl+C` pour arrêter Angular et NestJS. `npm.cmd run db:down` arrête PostgreSQL et conserve le volume de données. Le compte et le mot de passe PostgreSQL sont initialisés à la création du volume.

## Vérifications

```powershell
npm.cmd run check
npm.cmd run db:migrations
```

`check` exécute TypeScript, ESLint, Prettier, Jest et les builds. Pour vérifier le parcours Angular → NestJS → PostgreSQL, lancez le test navigateur dans un second terminal pendant que l’application et la base tournent.

```powershell
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

Consultez le [cahier des charges](docs/CAHIER_DES_CHARGES.md), l’[architecture](docs/ARCHITECTURE.md), les [principes de modélisation](docs/DATABASE.md), la [feuille de route](docs/ROADMAP.md) et le [journal de la phase 1](docs/PROGRESS.md).
