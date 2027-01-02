# Recherche d’entreprises

L’espace client propose `/app/recherche`, `/app/carte` et les fiches `/app/entreprises/:identifier`. Les critères sont normalisés côté serveur. Les tranches portent sur l’effectif de l’établissement. Les filtres NAF, section et forme juridique portent sur l’unité légale. Les unités légales actives et les établissements ouverts sont les réglages initiaux. Le filtre « moins de 24 mois » porte sur la date de création de l’unité légale, au jour civil en France métropolitaine. La borne inférieure est stricte, la date du jour est incluse et les dates inconnues sont exclues. La consultation paginée applique ce filtre dans PostgreSQL.

## Recherche de 0 à 19 salariés par commune

Une recherche par communes sans secteur ni code NAF parcourt les 21 sections d’activité de l’unité légale pour chaque commune lorsque l’effectif demandé est de 0 à 19 salariés. Le moteur conserve une seule tâche, un seul décompte de recherche et un résultat par SIRET. Le curseur de la version 3 identifie la commune, la section et la page. Les versions précédentes gardent leur découpage. Une commune est comptée une fois ses sections traitées. Les totaux annoncés additionnent les réponses du fournisseur et peuvent compter plusieurs fois un SIREN présent dans plusieurs communes.

Le filtre de l’établissement inclut les codes Sirene `NN` (non employeur), `00` (zéro salarié), `01`, `02`, `03` et `11`. L’effectif absent reste inconnu. Le fournisseur applique les sections à l’entreprise et le moteur vérifie l’effectif de chaque établissement après réception. Les sections ne couvrent pas les entreprises sans activité classée. Un secteur qui atteint le plafond de 10 000 unités légales ou des établissements associés tronqués peuvent encore produire une couverture partielle. [Définition des tranches Sirene](https://www.insee.fr/fr/statistiques/fichier/3711695/Description-liste-sirene-fr.pdf#page=83)

## Actualisation en arrière-plan des communes pilotes

En développement, le moteur planifie une recherche publique à Avignon (84007) et à Châteaurenard (13027) au démarrage puis toutes les 12 heures par défaut. La cadence est réduite si la durée de validité des fiches est plus courte. Le moteur vérifie les échéances chaque minute et réessaie après une heure en cas de couverture partielle ou d’échec. La file privilégie les recherches des utilisateurs. La contrainte d’unicité empêche deux actualisations concurrentes pour la même commune. Les tâches publiques ont leur propre curseur et ne consomment aucun quota client.

La variable `SEARCH_BACKGROUND_COMMUNES` accepte les deux codes séparés par une virgule. Une valeur vide désactive le mécanisme. Le point d’entrée de préproduction active les deux communes par défaut. Les environnements de test et de production ordinaires exigent une activation explicite. La base locale doit avoir reçu la migration `CommuneRefresh1798156800000`. L’API doit fonctionner pour que les actualisations s’exécutent.

Pour les recherches d’établissements ouverts et d’entreprises actives dans ces communes, le serveur applique les critères de chaque utilisateur aux fiches publiques encore valides. Une couverture complète et récente permet de répondre sans appel externe. L’interface indique la date de la plus ancienne vérification des communes demandées. En l’absence de couverture complète, les fiches connues sont provisoires et la recherche suit la pagination habituelle. Le bouton « Actualiser les données » demande une nouvelle lecture au fournisseur. Les droits, les oppositions propres à l’organisation, les quotas et l’historique s’appliquent à chaque recherche utilisateur.

Un parcours complet rend indisponibles les fiches de la commune qui n’ont pas été revues depuis son démarrage. Une actualisation partielle ne suffit pas pour conclure à une disparition. Une opposition ou une restriction explicite entraîne le retrait dès détection. Les changements de statut ou d’effectif sont contrôlés sur les résultats par commune. Les données restent soumises aux limites des sources et à leur délai de publication.

## API

Les opérations commencent par `/api/search` et utilisent la session opaque et l’organisation active. La politique de recherche distingue les droits de lecture, planification et export. Les rôles propriétaire, gestionnaire et commercial peuvent effectuer ces opérations. Le lecteur consulte l’historique, les résultats et le répertoire public. Les mutations requièrent aussi la CSRF.

| Méthode | Route                       | Opération                                                              |
| ------- | --------------------------- | ---------------------------------------------------------------------- |
| GET     | `/references`               | Départements, secteurs, NAF, effectifs et configuration cartographique |
| GET     | `/geography/communes?q=`    | Recherche de communes                                                  |
| GET     | `/geography/addresses?q=`   | Suggestions d’adresses BAN                                             |
| POST    | `/jobs`                     | Planifier une recherche                                                |
| GET     | `/jobs`                     | Dernières 30 recherches de l’organisation                              |
| GET     | `/jobs/:id`                 | État, progression, compteurs, motifs de couverture                     |
| GET     | `/jobs/:id/results`         | Résultats paginés, triés et filtrés                                    |
| POST    | `/jobs/:id/state/:action`   | `pause`, `cancel`, `resume`                                            |
| POST    | `/jobs/:id/refresh`         | Nouvelle recherche avec les mêmes critères et récupération fraîche     |
| GET     | `/companies/:siren`         | Fiche avec préférence au siège diffusible disponible                   |
| GET     | `/establishments/:siret`    | Fiche d’établissement                                                  |
| POST    | `/jobs/:id/exports/:format` | Export `xlsx` ou `csv`                                                 |

## File persistante

Quand une page se termine, le worker vérifie immédiatement la prochaine tâche. Il attend 350 ms si aucune tâche n’est disponible. La file HTTP garde la cadence du fournisseur. Les pages en cache avancent sans cet intervalle.

Le serveur traite une page par passage et privilégie l’organisation servie le moins récemment. Une transaction prend le prochain travail avec `FOR UPDATE SKIP LOCKED`. Le bail empêche le traitement concurrent et la validation de la page vérifie le jeton du bail. La page et le curseur avancent dans la même transaction. Une tâche interrompue en cours de traitement est reprise après expiration du bail de 100 secondes. La pause et l’annulation révoquent le bail. Une resoumission identique par le même utilisateur renvoie la tâche active existante. Les recherches et exports vérifient l’organisation à chaque accès, tandis que le répertoire ne contient que les données publiques admissibles.

Le moteur parcourt chaque périmètre jusqu’à la fin des pages accessibles, par groupes de 25 unités légales. Le curseur enregistre le périmètre, la page des unités légales et la tranche d’établissements. Les communes sont parcourues par code INSEE dans un ordre stable, avec 12 codes au maximum. Un résultat est unique par tâche et SIRET. Le compte des unités légales publiées déduplique par SIREN. Les compteurs de réception et d’exclusion portent sur des occurrences de traitement. Les annonces de plusieurs communes peuvent compter une même unité légale plusieurs fois. Les coordonnées manquantes ne retirent pas du tableau les établissements admissibles à une recherche par commune. Les recherches basées sur une zone, les plafonds du fournisseur et les réponses incomplètes peuvent produire une couverture partielle. L’interface indique les motifs et affiche « Indéterminé » quand le nombre restant est inconnu. Les résultats déjà persistés restent consultables et exportables.

Les variables `SEARCH_ORG_CONCURRENCY`, `SEARCH_USER_CONCURRENCY` et `SEARCH_DAILY_LIMIT` limitent techniquement les tâches à 3 par organisation, 2 par utilisateur et 40 par organisation sur 24 heures. Le budget `SEARCH_STEPS_PER_BATCH` est de 1 000 pages par passage, ou 4 800 pour les recherches par commune et secteur de la version 3, sauf réglage explicite. « Continuer la recherche » reprend le curseur sauvegardé lorsqu’il reste des pages accessibles. « Actualiser les données » crée une nouvelle recherche avec les mêmes critères et récupère à nouveau les pages. Les événements `SEARCH_STARTED`, `ESTABLISHMENT_VIEWED` et `EXPORT_GENERATED` préparent une future politique d’abonnement. Les sélections de résultats vivent dans l’écran courant. Le backend recalcule leur éligibilité à l’export dans l’organisation active.
