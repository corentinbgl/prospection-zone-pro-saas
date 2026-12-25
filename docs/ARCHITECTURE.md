# Architecture

Le module NestJS `routes` sépare l’autorisation, la présélection PostGIS, le fournisseur routier, l’optimisation et l’exécution terrain. Sa file PostgreSQL exécute les calculs en arrière-plan et finalise chaque plan avec son éventuel crédit dans une même transaction. L’adaptateur OSRM est injecté derrière une interface de matrice et de tracé. Le calendrier, les notes et les activités restent gérés par le CRM. [Optimisation](ROUTE_OPTIMIZATION.md) · [Fournisseurs routiers](ROUTING_PROVIDERS.md)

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

Le module d’identité fournit les sessions, l’authentification, les comptes, les organisations et le contrôle du rôle global. Angular restaure son contexte depuis le serveur et utilise le proxy local pour les mêmes URL relatives en lecture et en écriture. Mailpit capture les emails transactionnels sur un service local.

Les tests HTTP et navigateur lancent le même module NestJS avec une connexion vérifiée vers un PostgreSQL distinct. Playwright sert aussi Angular sur un port indépendant et le relie à cette API. Le parcours de santé est disponible sur `/etat`.

Angular charge séparément les routes de vitrine, de l’espace client et de l’administration. La définition des menus réunit le libellé, le chemin, l’icône et, pour les fonctions prévues, leur description. Chaque entrée d’administration passe par le guard qui contrôle le rôle global via NestJS. [Navigation](NAVIGATION.md)

Le design system global fournit les variables SCSS et CSS, le thème Angular Material et les primitives partagées. Le choix de thème est indépendant de l’état de session. Le catalogue tarifaire est servi par NestJS depuis les offres versionnées. [Design system](DESIGN_SYSTEM.md) · [Facturation](BILLING.md)

Le socle utilise les lignes Angular 22, NestJS 12, TypeScript 6.0 et Node.js 24 LTS. Les dépendances résolues figurent dans `package-lock.json`. [Compatibilité Angular](https://angular.dev/reference/versions) · [Prérequis NestJS](https://docs.nestjs.com/first-steps)

Les surcharges npm de `glob` et `minimatch` imposent les versions corrigées aux dépendances de test. Elles pourront être retirées lorsque l’arbre de Jest les résoudra directement.

Le module CRM utilise les sessions et rôles existants. Un service partagé vérifie l’organisation, protège les transactions liées et historise les événements. Des services séparent portefeuille, calendrier, phoning, imports, exports et tableau de bord. Le répertoire partagé garde l’identité administrative, et la base CRM garde les notes et coordonnées privées. Les notifications internes sont vérifiées par le backend mono-instance. Les interfaces CRM sont chargées via le routage Angular et utilisent les styles de l’espace client. [CRM](CRM.md) · [Permissions](COMMERCIAL_PERMISSIONS.md)

Le module Recherche réutilise la session et l’organisation active du module d’identité. Les contrôleurs REST délèguent la politique d’accès, les tâches, le répertoire public, les référentiels et l’export à leurs services. Le worker PostgreSQL acquiert une page à la fois, normalise la réponse du fournisseur, puis écrit le résultat, le cache et son curseur dans une transaction. Le fournisseur et la coordination HTTP sont dissociés pour préparer une source locale ou une file distribuée. [Moteur de recherche](SEARCH_ENGINE.md) · [Fournisseurs](DATA_PROVIDERS.md)

Les routes Angular de recherche, carte et détail sont chargées à la demande. Leaflet affiche les résultats géolocalisés de la page courante. L’API applique la pagination, le tri et les filtres à la lecture. [Géographie](GEOGRAPHY.md) · [Exports](EXPORTS.md)

Le module de facturation sépare le catalogue, les droits et la consommation de l’adaptateur Stripe. Recherche et CRM intègrent le verrou d’organisation aux mêmes transactions que les écritures. L’export valide le fichier généré avant l’envoi. Les notifications Stripe utilisent un endpoint dédié au corps brut, un registre PostgreSQL et un bail par événement. [Quotas](QUOTAS.md) · [Droits](ENTITLEMENTS.md) · [Stripe](STRIPE_SETUP.md)
