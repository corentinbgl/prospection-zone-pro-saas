# Règles du projet

- Travailler dans ce dépôt indépendant de Prospection Zone Pro SaaS. L’ancienne application reste hors du périmètre.
- Conserver le monorepo npm workspaces et l’architecture modulaire Angular standalone, Angular Material, NestJS REST, TypeORM et PostgreSQL/PostGIS. Utiliser TypeScript strict, ESLint et Prettier.
- Garder les contrôleurs et composants légers. Placer les règles métier dans les services et valider les entrées de l’API avec des DTO. Éviter les duplications, les dépendances inutiles et les types `any` sans justification.
- Gérer le schéma par migrations TypeORM. Laisser `synchronize` désactivé hors de tests isolés.
- Isoler les données commerciales privées par `organizationId` et vérifier les autorisations côté serveur. Les données publiques d’entreprises peuvent être partagées.
- Garder les secrets côté serveur. Les fichiers d’environnement locaux restent ignorés par Git. Les exemples contiennent des valeurs factices.
- Vérifier les changements avec les scripts du dépôt et consigner les résultats observés dans `docs/PROGRESS.md`. Mettre à jour la documentation à chaque phase.
- Attendre la validation de l’utilisateur avant de commencer la phase suivante. Demander son autorisation avant tout push GitHub. Les déploiements distants et services payants sont hors périmètre.
