# Base de données

PostgreSQL 17 fournit le stockage relationnel. L’extension PostGIS 3.6 prépare les futures recherches spatiales. Compose conserve les données dans le volume `postgres_data` et publie le port sur `127.0.0.1`.

La migration initiale crée PostGIS si nécessaire. Au retour arrière, elle préserve l’extension et les données spatiales. L’image locale peut déjà avoir initialisé l’extension au premier démarrage. Les commandes `npm.cmd run db:migrate`, `npm.cmd run db:migrations` et `npm.cmd run db:revert` appliquent, listent ou révoquent la dernière migration selon la commande choisie. TypeORM garde `synchronize` désactivé.

Les futures organisations seront indépendantes. Les prospects, notes, contacts privés et historiques porteront un `organizationId`. Les requêtes sur ces données devront être filtrées par organisation et soumises aux autorisations côté serveur. Les données publiques d’entreprises pourront être partagées.

Les rôles prévus sont `SUPER_ADMIN`, `OWNER`, `MANAGER`, `SALES` et `VIEWER`. Les migrations des tables métier seront introduites au fur et à mesure des phases validées.
