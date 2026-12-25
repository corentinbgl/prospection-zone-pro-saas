# Facturation locale

L’application démarre après `npm.cmd run db:migrate` et `npm.cmd run dev`. Stripe reste indépendant du catalogue, des quotas, des accès offerts et de la récupération des données du compte. `GET /api/billing/catalog` expose les offres publiques, les montants HT en centimes et la disponibilité des modules. Les données privées restent attachées à l’organisation active.

| Offre      | Mensuel HT | Annuel HT total | Utilisateurs | Acquisition                                                                       |
| ---------- | ---------: | --------------: | -----------: | --------------------------------------------------------------------------------- |
| Découverte |        0 € |               — |            1 | 50 SIRET distincts cumulés, 5 recherches par jour et 10 lignes exportées par mois |
| Starter    |       19 € |           190 € |            1 | 1 000 nouveaux prospects par mois                                                 |
| Pro        |       39 € |           390 € |            1 | 5 000 nouveaux prospects par mois                                                 |
| Business   |       99 € |           990 € |            3 | 20 000 nouveaux prospects par mois                                                |

Les fonctions futures de Pro incluent 50 demandes IA, 50 tournées par mois et 10 alertes Radar. Business prévoit 250 demandes IA, 200 tournées et 30 alertes. L’option future de place Business supplémentaire est préparée à 19 € HT par mois, avec commercialisation désactivée.

Les factures Stripe sont projetées à partir de la source officielle et consultables par les propriétaires de l’organisation concernée. La création Checkout collecte le nom, l’adresse de facturation et, le cas échéant, les identifiants fiscaux proposés par Stripe. Le SIRET facultatif peut être saisi dans les paramètres de l’organisation.

Les montants exposés par le catalogue sont HT. Aucun taux de TVA n’est fixé par l’application. Le déploiement commercial nécessite une décision sur le régime de TVA, les obligations de collecte, les mentions réglementaires, le SIRET de facturation et le raccordement à la facturation électronique et à l’e-reporting selon le cas. La politique de conservation définitive reste à valider. [Obligations et calendrier officiels](https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation) · [Franchise en base](https://www.impots.gouv.fr/professionnel/questions/franchise-en-base-micro-entrepreneur-ou-auto-entrepreneur-suis-je-concerne)
