# Sécurité de l’identité

## Mots de passe, sessions et jetons

- Les nouveaux mots de passe font entre 15 et 128 caractères. Les formulaires acceptent le collage et proposent les attributs d’autocomplétion aux gestionnaires de mots de passe. Le serveur calcule Argon2id de façon asynchrone avec sel aléatoire de 16 octets, 19 MiB, deux passes et un degré de parallélisme. Node.js 24 fournit la primitive sans module natif tiers. [API cryptographique Node.js](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback)
- Le navigateur reçoit un secret de session opaque de 32 octets dans un cookie `HttpOnly`, `SameSite=Lax`, limité à l’hôte et au chemin racine. En HTTPS de production, le cookie est `Secure` et préfixé `__Host-`. PostgreSQL conserve uniquement son empreinte SHA-256. La session expire après sept jours. La dernière utilisation est actualisée au plus une fois toutes les cinq minutes.
- La connexion révoque l’ancien identifiant présenté et émet un nouveau cookie. Un changement de mot de passe révoque les sessions existantes et en crée une nouvelle pour la session courante. Une réinitialisation révoque toutes les sessions du compte.
- Les liens de vérification valent 24 heures et ceux de réinitialisation 30 minutes. Leur secret de 32 octets est haché en base et vérifié atomiquement lors de la consommation. Un renvoi invalide les anciens liens du même type. Le secret figure dans le fragment du lien, qui est retiré de l’adresse affichée à l’ouverture de la page.
- L’application conserve le profil en mémoire et restaure la session avec `GET /api/auth/me`. Les réponses d’authentification sont servies avec `Cache-Control: no-store`. Les présentations de profil excluent le hachage du mot de passe.

## Protection des requêtes

- Toute écriture vérifie l’en-tête `Origin` contre `APP_ORIGIN`, la valeur du cookie et celle de l’en-tête CSRF. Pour une session authentifiée, le jeton CSRF est dérivé par HMAC du secret de la session. Angular utilise des URL relatives et initialise le cookie juste avant les écritures. CORS indique uniquement l’origine attendue et accepte les cookies pour celle-ci.
- PostgreSQL tient des compteurs atomiques sur des fenêtres de 15 minutes. Par opération, une IP dispose de 35 demandes. Le couple IP et compte est limité à 5 connexions ou changements de mot de passe, 3 demandes de réinitialisation ou renvois, et 8 inscriptions. Les compteurs expirés sont purgés au fil des requêtes. En local, l’adresse est celle du client TCP de l’API. Une configuration de proxy de confiance devra être choisie avant une mise en service publique.
- Les DTO rejettent les champs inconnus, notamment les rôles, et les paramètres SQL sont liés. Les journaux d’audit enregistrent des actions et des identifiants, avec des erreurs PostgreSQL remappées avant journalisation applicative. L’adaptateur Mailpit n’écrit ni lien ni jeton dans les logs applicatifs. [Image officielle Mailpit](https://mailpit.axllent.org/docs/install/docker/)

## Permissions

`USER` et `SUPER_ADMIN` sont des rôles globaux. `OWNER`, `MANAGER`, `SALES` et `VIEWER` décrivent une appartenance à une organisation. Tout membre actif peut lire son organisation, seul `OWNER` peut modifier son nom ou son SIRET. L’accès administratif global ne donne aucun droit de lecture ou d’écriture sur une organisation étrangère. La sélection est stockée par session et revalidée côté serveur.

Les opérations internes de changement de rôle et de désactivation sérialisent leurs écritures avec un verrou PostgreSQL sur l’organisation. Le dernier `OWNER` actif ne peut être rétrogradé ou désactivé par ce service. Aucun endpoint de suppression de membre n’est exposé à cette phase. Les prochaines mutations de membres ou de comptes devront passer par les mêmes invariants.

## Périmètre avant production

La phase livre le contrôle applicatif des organisations et un transport local de capture. Restent à définir le fournisseur d’emails, les paramètres du proxy et la politique de rétention des sessions, jetons et journaux. Les entreprises publiques et les futures données commerciales seront modélisées lors des phases validées.
