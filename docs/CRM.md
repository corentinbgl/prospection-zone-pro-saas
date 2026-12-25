# CRM commercial

Dans **Rechercher**, le résultat individuel, la sélection ou les résultats filtrés sont ajoutés au portefeuille de l’organisation active. La sélection conserve la même portée serveur que le tableau. La transaction reçoit au plus 500 SIRET, revérifie leur présence dans la recherche et leur diffusion, puis crée les associations. Une liste existante ou une nouvelle liste peut être choisie. Le bilan distingue les nouveaux prospects, les prospects déjà présents, les rattachements et les exclusions. Un prospect en base est unique par organisation et SIRET. La consommation `PROSPECT_ADDED` est unique par prospect créé.

## Portefeuille et listes

Les vues tableau et Kanban utilisent une pagination serveur. Les filtres portent sur le statut, la liste, la commune, le code NAF, l’effectif, la priorité, les dates, les contacts, les rendez-vous, les relances et l’archivage. Le tableau permet de sélectionner un lot, de changer son statut, de l’archiver, de le rattacher ou de le retirer d’une liste, puis de l’utiliser pour une session de phoning ou un export selon les droits. Les listes sont multi-affectations. Leur fiche affiche les prospects et les tâches ouvertes, avec un accès au phoning. Supprimer une liste retire ses liens et conserve les prospects.

La colonne « À contacter » regroupe aussi Nouveau, Sans réponse et À relancer. « Client perdu » représente aussi le refus commercial. Archivé et Ne plus contacter restent consultables dans le tableau. Une carte se déplace par glisser-déposer ou avec le menu « Déplacer vers ». Le changement est visible après confirmation du serveur. L’opposition explicite utilise une action distincte. Un archivage conserve l’historique.

## Fiche

L’identité administrative vient du répertoire partagé et est contrôlée à l’affichage et à l’export. Le lien technique par SIRET permet de conserver l’historique commercial si le répertoire expire. La saisie commerciale conserve les coordonnées privées, leur provenance et leur vérification déclarée. Un seul contact principal est possible. Les liens `tel:` et `mailto:` sont disponibles dans la fiche quand le canal est autorisé. Les notes privées gardent leur auteur et leur date. Les événements inscrits dans la chronologie contiennent le minimum nécessaire. L’ouverture dans Waze ou Google Maps dépend de l’adresse publique disponible.

Les opportunités peuvent coexister pour un même prospect. Le statut de l’opportunité reste indépendant du statut commercial du prospect. Les montants sont en centimes EUR, avec un montant final facultatif pour une opportunité gagnée. Le tableau de bord additionne seulement les montants finaux des opportunités gagnées. Les montants estimés restent prévisionnels.

## Exports

Le format simplifié garde les cinq colonnes de la recherche. Les colonnes commerciales avancées couvrent le statut, les listes, le contact principal, ses coordonnées autorisées, et les échéances. Les notes nécessitent une sélection explicite. Le serveur lit les données par lots de 100 et limite l’export à 2 000 lignes. Le moteur commun écrit le XLSX avec des cellules texte et protège le CSV contre les formules. Un événement `EXPORT_DONE` est enregistré lorsque la réponse est terminée.

## API

Toutes les routes sont sous `/api/crm`. La documentation interactive figure dans Swagger.

| Périmètre                               | Routes                                                                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Référentiels                            | `GET /references`, `GET /responsibles`                                                                                                              |
| Recherche et portefeuille               | `POST /presence`, `POST /search/:job`, `GET /prospects`, `GET/PATCH /prospects/:id`, `POST /prospects/batch`                                        |
| Listes                                  | `GET/POST /lists`, `PATCH/DELETE /lists/:id`                                                                                                        |
| Fiche                                   | `POST/PATCH /prospects/:id/contacts` et leurs identifiants, notes et opportunités                                                                   |
| Oppositions                             | `POST /prospects/:id/suppression`, `POST /prospects/:id/suppression/:child/correct`, `POST /prospects/:id/erase`                                    |
| Calendrier, relances et tableau de bord | `GET /calendar`, `GET /reminders`, `GET /dashboard`, création et édition depuis le prospect, `POST/PATCH /tasks`                                    |
| Appels et phoning                       | `GET/POST /phoning`, `POST /phoning/preview`, `GET /phoning/:id`, `POST /phoning/:id/state`, `POST /phoning/:id/calls`, `POST /prospects/:id/calls` |
| Notifications                           | `GET /notifications`, `POST /notifications/read`, `POST /notifications/:id/read`                                                                    |
| Import et export                        | `POST /import/preview`, `POST /import/resolve`, `POST /import/commit`, `POST /export/:format`                                                       |

Les écritures commerciales liées sont transactionnelles et sérialisées au sein de l’organisation pour sécuriser les transitions concurrentes, les oppositions et les doubles enregistrements.

Le parcours d’import guidé utilise `POST /import/analyze`, `POST /import/jobs`, `GET /import/jobs/latest`, `GET /import/jobs/:id`, `POST /import/jobs/:id/correct` et `POST /import/jobs/:id/dismiss`. Le phoning enregistre le numéro du prospect courant via `PATCH /phoning/:id/phone`.
