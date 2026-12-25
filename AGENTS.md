# Règles du projet

- Travailler dans ce dépôt indépendant de Prospection Zone Pro SaaS. L’ancienne application reste hors du périmètre.
- Conserver le monorepo npm workspaces et l’architecture modulaire Angular standalone, Angular Material, NestJS REST, TypeORM et PostgreSQL/PostGIS. Utiliser TypeScript strict, ESLint et Prettier.
- Garder les contrôleurs et composants légers. Placer les règles métier dans les services et valider les entrées de l’API avec des DTO. Éviter les duplications, les dépendances inutiles et les types `any` sans justification.
- Gérer le schéma par migrations TypeORM. Laisser `synchronize` désactivé hors de tests isolés.
- Isoler les données commerciales privées par `organizationId` et vérifier les autorisations côté serveur. Les données publiques d’entreprises peuvent être partagées.
- Pour le CRM, vérifier les relations inter-ressources dans l’organisation active, séparer refus et opposition, et conserver les oppositions lors de l’effacement d’une fiche. Les appels et imports doivent rester idempotents.
- Garder les quotas transactionnels par organisation et les prix versionnés. Stripe reste limité au bac à sable pour cette phase. Les accès offerts sont audités et restent distincts des abonnements payants.
- Pour les tournées, garder les préférences et points de départ privés, utiliser un moteur routier local autorisé et réappliquer les contraintes horaires et l’opposition avant les opérations terrain.
- Pour la recherche, appliquer les statuts de diffusion et l’opposition commerciale à l’entrée, au cache, aux fiches et aux exports. Réutiliser la file globale des fournisseurs. Documenter les sources et la couverture partielle.
- Séparer les rôles globaux et les rôles d’organisation. Faire passer les mutations d’appartenance par les contrôles du service d’organisations, dont la protection du dernier propriétaire actif.
- Garder les secrets côté serveur. Les fichiers d’environnement locaux restent ignorés par Git. Les exemples contiennent des valeurs factices.
- Utiliser des cookies de session opaques, une protection CSRF et la vérification d’email. Garder les secrets et liens transactionnels hors des journaux.
- Conserver PostgreSQL de développement sur 5433. Exécuter les tests d’intégration et navigateur sur la pile de test dédiée. Utiliser Mailpit en local.
- Utiliser les variables du design system et les composants partagés pour les nouvelles interfaces. Indiquer explicitement la disponibilité des modules et réserver les données commerciales aux résultats réels.
- Vérifier les changements avec les scripts du dépôt et consigner les résultats observés dans `docs/PROGRESS.md`. Mettre à jour la documentation à chaque phase.
- Attendre la validation de l’utilisateur avant de commencer la phase suivante. Demander son autorisation avant tout push GitHub. Les déploiements distants et services payants sont hors périmètre.
