# Authentification et organisations

## Parcours local

1. Créez un compte sur `/inscription`. L’inscription crée l’utilisateur, son organisation et l’appartenance `OWNER` dans une transaction.
2. Ouvrez Mailpit sur http://127.0.0.1:8025. Suivez le lien reçu et cliquez sur **Vérifier mon email**. La connexion exige une adresse vérifiée.
3. Connectez-vous sur `/connexion`. Le tableau de bord affiche votre organisation active. Si vous êtes membre de plusieurs organisations, le sélecteur vérifie votre appartenance et mémorise le choix côté serveur.
4. Utilisez `/app/profil` pour modifier vos coordonnées et `/app/parametres` pour modifier votre mot de passe, gérer vos sessions ou modifier votre organisation si vous en êtes propriétaire.
5. Pour récupérer un compte, demandez un lien sur `/mot-de-passe-oublie`, puis ouvrez le message dans Mailpit. La réinitialisation révoque toutes les sessions existantes.

La page `/verification-email` sans lien permet de demander un renvoi. Les messages d’inscription ou de récupération donnent la même confirmation pour une demande recevable et un compte déjà existant ou inconnu, selon le parcours. La vérification et la réinitialisation exigent un lien valide et à usage unique.

## API

Swagger est disponible sur http://127.0.0.1:3000/api/docs. Les chemins ci-dessous utilisent le préfixe `/api`. Un client HTTP doit conserver les cookies. Avant une mutation, il récupère `GET /auth/csrf` et transmet la valeur du cookie `XSRF-TOKEN` dans `X-XSRF-TOKEN` avec l’origine exacte de l’application.

| Méthode et chemin                 | Succès                             | Accès                                 |
| --------------------------------- | ---------------------------------- | ------------------------------------- |
| `GET /auth/csrf`                  | 204, cookie CSRF                   | Public                                |
| `POST /auth/register`             | 202, confirmation générique        | Public                                |
| `POST /auth/login`                | 200, profil et organisation active | Compte actif et email vérifié         |
| `POST /auth/logout`               | 204, session révoquée              | Session valide                        |
| `GET /auth/me`                    | 200, profil et organisation active | Session valide                        |
| `POST /auth/verify-email`         | 204, vérification enregistrée      | Jeton de vérification                 |
| `POST /auth/resend-verification`  | 202, confirmation générique        | Public                                |
| `POST /auth/forgot-password`      | 202, confirmation générique        | Public                                |
| `POST /auth/reset-password`       | 204, mot de passe changé           | Jeton de réinitialisation             |
| `POST /auth/change-password`      | 204, session courante renouvelée   | Session valide et mot de passe actuel |
| `GET /auth/sessions`              | 200, sessions du compte            | Session valide                        |
| `DELETE /auth/sessions/:id`       | 204, session révoquée              | Titulaire de la session               |
| `PATCH /auth/active-organization` | 200, nouveau contexte              | Membre actif                          |
| `GET /users/me`                   | 200, profil public                 | Session valide                        |
| `PATCH /users/me`                 | 200, profil mis à jour             | Session valide                        |
| `GET /organizations`              | 200, organisations accessibles     | Session valide                        |
| `GET /organizations/:id`          | 200, organisation et rôle          | Membre actif                          |
| `PATCH /organizations/:id`        | 200, nom ou SIRET modifié          | `OWNER`                               |
| `GET /admin/access`               | 200, rôle global                   | `SUPER_ADMIN`                         |

Les DTO et erreurs figurent dans Swagger. Les écritures à partir de Swagger doivent passer par l’origine Angular, par exemple http://127.0.0.1:4200/api/docs. Les erreurs 400 couvrent les DTO invalides et les liens expirés ou consommés. Le code 401 indique une authentification absente ou refusée. Le code 403 indique un échec CSRF ou des droits insuffisants. Le code 404 couvre les organisations et sessions étrangères. Les opérations limitées renvoient 429 au-delà du quota.

## Premier super administrateur

Créez un compte nominatif et vérifiez son adresse. Depuis la racine, avec le fichier `.env` de la base voulue et les migrations appliquées :

```powershell
npm.cmd run admin:bootstrap -- adresse-du-compte@example.test
```

La commande promeut un compte existant, vérifié et actif. Un verrou transactionnel réserve l’opération au premier super administrateur. Elle est journalisée. `/admin/dashboard` confirme l’accès après vérification par l’API.

## Mails en production

`EmailService` sépare l’authentification de l’envoi. L’adaptateur de cette phase capture uniquement dans Mailpit sur la boucle locale et est désactivé quand `NODE_ENV=production`. Avant une mise en service publique, branchez un fournisseur dans ce service avec TLS, un expéditeur vérifié et des identifiants côté serveur. Configurez `APP_ORIGIN` sur l’origine HTTPS publique. La vérification d’adresse reste obligatoire, y compris si aucun fournisseur n’est configuré.
