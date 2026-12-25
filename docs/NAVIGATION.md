# Navigation

Les familles de routes sont chargées à la demande. Les variantes client et administrateur partagent la structure de navigation, avec des registres, libellés et contrôles d’accès distincts. Les nouvelles rubriques peuvent reprendre les mêmes registres pour intégrer leurs futures règles d’accès.

## Vitrine et compte

- Vitrine `/`, `/fonctionnalites`, `/tarifs`, `/demonstration`, `/solutions`, `/a-propos`, `/contact`, `/aide`.
- Informations juridiques `/mentions-legales`, `/cgv`, `/cgu`, `/confidentialite`. Les quatre documents sont des brouillons.
- Compte `/connexion`, `/inscription`, `/verification-email`, `/mot-de-passe-oublie`, `/reinitialisation-mot-de-passe`.
- État du service `/etat`. La page conserve l’appel de santé et le contrôle de connexion à PostgreSQL.
- Retour d’accès `/403` et page 404 pour les chemins inconnus.

Les pages marketing renseignent leur titre et leur description. Les routes de compte, de diagnostic, de brouillon et les espaces protégés utilisent `noindex`. Les règles de `robots.txt` complètent la configuration. Les guards et l’API appliquent les contrôles d’accès.

## Espace client

| Groupe                   | Routes                                                              |
| ------------------------ | ------------------------------------------------------------------- |
| Général                  | `/app/dashboard`                                                    |
| Prospection              | `/app/recherche`, `/app/carte`, `/app/prospects`                    |
| Activité commerciale     | `/app/phoning`, `/app/calendrier`, `/app/relances`                  |
| Terrain                  | `/app/tournees`                                                     |
| Intelligence commerciale | `/app/radar`, `/app/copilote`, `/app/statistiques`                  |
| Organisation             | `/app/equipe`                                                       |
| Compte                   | `/app/abonnement`, `/app/profil`, `/app/parametres`, `/app/support` |

La barre supérieure propose le sélecteur d’organisation quand le compte en possède plusieurs. La mutation appelle `PATCH /api/auth/active-organization`, qui contrôle l’appartenance et conserve le choix côté serveur. Le menu du profil permet de se déconnecter. Le tableau de bord utilise les données de compte et les états « Prochainement » pour l’activité future.

Les changements de page dans l’espace client réutilisent pendant 15 secondes la dernière session vérifiée et les droits d’abonnement du même utilisateur dans l’organisation active. Ces données restent en mémoire. Une réponse HTTP 401 impose une nouvelle vérification de session à la prochaine navigation. Le changement d’organisation et la page Mon abonnement demandent des droits à jour. L’API contrôle les autorisations de chaque requête protégée.

## Administration

`/admin/dashboard` présente le compte connecté et son droit administratif vérifié. Les routes `/admin/utilisateurs`, `/admin/organisations`, `/admin/abonnements`, `/admin/paiements`, `/admin/consommation-api`, `/admin/consommation-ia`, `/admin/journaux` et `/admin/configuration` donnent accès aux rubriques de gestion et d’exploitation.

## Support

Dans `/app/support`, un utilisateur connecté crée et consulte ses propres tickets pour l’organisation active. La page `/admin/support` permet aux seuls SUPER_ADMIN de voir les tickets de toutes les organisations, avec l’adresse du demandeur et le nom de l’organisation. Le filtre propose les états À traiter, Répondu et Fermé. Une réponse du client remet le ticket à traiter. Une réponse du support le marque comme répondu. Les deux parties peuvent fermer ou rouvrir le ticket. Les messages sont en texte simple et restent dans le site. Le bouton Actualiser recharge les échanges.

L’API expose `/api/support/tickets` et `/api/admin/support/tickets`. Les listes sont paginées par 25. La version du ticket protège les réponses et changements d’état concurrents. En cas de conflit, actualiser la conversation avant de réessayer. L’adresse de secours pour les personnes sans accès reste à configurer via `SUPPORT_EMAIL`.

Le guard de la phase 2 interroge `GET /api/admin/access` avant chaque page administrative. La navigation comprend un retour vers l’espace client.

`/app/recherche` propose la recherche d’établissements et `/app/carte` ouvre la même recherche sur le mode rayon. Le tableau mène aux fiches `/app/entreprises/:identifier`. [Moteur de recherche](SEARCH_ENGINE.md)
