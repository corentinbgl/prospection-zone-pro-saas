# Feuille de route

1. Socle technique, base locale, documentation et vérifications.
2. Authentification, sessions, organisations, rôles et socle administratif.
3. Design system, vitrine, parcours de compte et navigation client et administrative.
4. Données publiques d’entreprises, recherche géographique, fiches et exports.
5. CRM, pipeline, phoning, rendez-vous et relances.
6. Données tarifaires côté serveur, abonnements, quotas, Stripe Billing de test et super administration.
7. Planification des tournées, mesures routières locales OSRM, exécution terrain et intégration CRM.

La priorité du 23 décembre 2026 est la recette du MVP commercial centré sur la recherche, la carte et les exports. La publication des autres modules suit le calendrier des pilotes. [Checklist de lancement](LAUNCH_CHECKLIST.md)

Les phases après l’initialisation sont proposées. Chaque phase débute après validation de son périmètre.

Les phases 1 à 5.1 ont été validées fonctionnellement par le propriétaire. La phase 6 couvre la facturation locale, le bac à sable Stripe et l’administration des offres. La phase 7 porte sur les tournées. Le radar, le copilote et la gestion complète des équipes restent à planifier après validation.

Avant toute mise en production, exécuter la saisie et soumission manuelles de Checkout hébergé, les paiements de test 3D Secure et les renouvellements accélérés Stripe. Ces vérifications ont été reportées à la demande du propriétaire.

La phase 4.1 corrige le confinement de la carte, retire le plafond local de cinq pages et détaille la couverture effectivement obtenue auprès du fournisseur.
