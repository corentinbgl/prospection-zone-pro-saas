# Base de données

PostgreSQL 17 fournit le stockage relationnel. L’extension PostGIS 3.6 calcule le filtrage géographique. Compose conserve les données dans le volume `postgres_data` et publie le port sur `127.0.0.1`.

La migration initiale crée PostGIS si nécessaire. Au retour arrière, elle préserve l’extension et les données spatiales. L’image locale peut déjà avoir initialisé l’extension au premier démarrage. Les commandes `npm.cmd run db:migrate`, `npm.cmd run db:migrations` et `npm.cmd run db:revert` appliquent, listent ou révoquent la dernière migration selon la commande choisie. TypeORM garde `synchronize` désactivé.

La migration `CreateIdentity1796169600000` ajoute les tables suivantes.

| Table                  | Contraintes et usage                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `users`                | UUID, email normalisé unique et indexé, hachage Argon2id, statut et rôle global                |
| `organizations`        | UUID, slug unique, SIRET facultatif, statut                                                    |
| `organization_members` | Clés étrangères, couple utilisateur–organisation unique, index par organisation, état et rôle  |
| `auth_sessions`        | Empreinte unique, expiration, dernière activité et révocation, organisation active facultative |
| `auth_tokens`          | Empreinte unique, expiration, usage unique et un lien ouvert par type et par utilisateur       |
| `audit_logs`           | Actions sensibles horodatées, références UUID et index de recherche                            |
| `auth_rate_limits`     | Compteurs atomiques par fenêtre avec index d’expiration                                        |

Cette migration peut être révoquée sur une base de test. Son retour arrière supprime les tables d’identité et leurs données. Le développement utilise le volume PostgreSQL du projet, en 5433. La pile de tests est éphémère, sur le port 55433, avec un nom de base et un compte distincts.

Les prospects, notes, contacts privés et historiques porteront un `organizationId`. Les requêtes sur ces données seront filtrées par organisation et soumises aux autorisations côté serveur. Les données publiques d’entreprises pourront être partagées.

## Migration de recherche

`AddBusinessSearch1796256000000` ajoute sept tables.

| Table                 | Rôle                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `companies`           | Unités légales publiques, SIREN, profil normalisé, date de création indexée, source et fraîcheur |
| `establishments`      | SIRET, unité légale, profil normalisé, commune et département indexés, point WGS84               |
| `company_officers`    | Nom, prénom et qualité diffusibles, rattachés au SIREN                                           |
| `search_jobs`         | Organisation, auteur, critères, zone, curseur, bail, état, compteurs et dates                    |
| `search_results`      | Établissements uniques par recherche et distance à vol d’oiseau calculée                         |
| `provider_cache`      | Empreinte de requête, identifiants diffusibles, échéance et métadonnées de pagination            |
| `search_usage_events` | Événements d’usage par organisation et auteur                                                    |

PostGIS indexe le point en géométrie et en géographie pour les requêtes de zone et de rayon. Lorsque cela est applicable, les profils JSONB donnent les champs d’affichage normalisés. Les références aux établissements sont supprimées en cascade quand une restriction impose leur retrait du répertoire. L’index GIN du cache permet d’invalider les pages qui les référençaient. Une base qui révoque cette migration perd ses recherches et son répertoire public.

## Migration commerciale

`CreateCrm1796428800000` ajoute `prospects`, `prospect_lists`, `prospect_list_members`, `prospect_contacts`, `prospect_notes`, `activities`, `calls`, `phoning_sessions`, `phoning_session_items`, `appointments`, `reminders`, `opportunities`, `notifications`, `suppression_lists`, `crm_suppression_keys`, `crm_usage_events` et `crm_import_receipts`. Les clés composées vérifient l’organisation des ressources liées. Le SIRET du prospect est une référence logique au répertoire pour que le retrait d’une fiche publique préserve les notes et l’historique. Les contraintes uniques couvrent le prospect par SIRET et organisation, les rattachements, le contact principal, les appels confirmés et les notifications. Les tables utilisent des index sur les statuts, les échéances, les responsables et les clés de recherche commerciale. Une révocation de cette migration supprime les tables commerciales de cette phase.

`AddCrmImportJobs1796515200000` ajoute le suivi des imports par organisation et auteur, les verrous temporaires de la file de traitement et deux clés de requête pour le phoning. La destination est liée à une liste de la même organisation. `TrackImportRetries1796515200001` ajoute le compteur de tentatives de réconciliation par lot. Les importations terminées libèrent les données de travail et les rapports expirent après sept jours.

## Migration de facturation

`AddBilling1796601600000` initialise les quatre offres et tarifs. Un déclencheur donne Découverte aux nouvelles organisations. Les tables des versions conservent les prix et les droits des souscriptions existantes. Les abonnements et accès offerts sont associés aux organisations. Les périodes, événements et compteurs enregistrent la consommation et l’idempotence. Le registre cumulatif reçoit les prospects existants. La migration ajoute aussi les factures, l’audit, les promotions et la file de webhooks de test. L’état de pause de l’import permet sa reprise lorsque des crédits deviennent disponibles. [Facturation](BILLING.md) · [Quotas](QUOTAS.md)

## Migration des tournées

`AddRoutes1796688000000` ajoute `route_preferences`, `routes`, `route_stops`, `route_jobs` et `route_versions`. Les préférences sont indexées par organisation et utilisateur. Une tournée et ses versions comportent les critères et les résultats JSONB, les dates de calcul et les références commerciales. Les relations publiques et privées sont revalidées à la lecture. Les tâches sont uniques par tournée et clé d’idempotence. Un index partiel limite une tournée à une seule tâche active. [Tournées](ROUTES.md)
