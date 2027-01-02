# Préproduction privée gratuite

Le fichier [render.yaml](../render.yaml) décrit un service web Render gratuit à Francfort. Il sert Angular et NestJS sous la même adresse HTTPS. Le navigateur conserve les cookies sécurisés et les appels relatifs à `/api`. Le service utilise une base Neon dédiée et Brevo en HTTPS. Les paiements et les tournées sont désactivés. Le dépôt local conserve ses commandes de développement habituelles.

## Préparer les comptes

1. Créer un projet Neon gratuit dans une région européenne avec une base vide réservée aux pilotes. Copier la chaîne de connexion PostgreSQL directe depuis **Connect**. Le serveur vérifie le certificat TLS et le nom de l’hôte. Les migrations TypeORM, dont PostGIS, passent au premier démarrage. [Neon et TLS](https://neon.com/docs/connect/connect-securely) · [PostGIS](https://neon.com/docs/extensions/postgis)
2. Créer un compte Brevo et vérifier l’adresse expéditrice. Générer une clé API pour les emails transactionnels. Les messages de vérification et de réinitialisation utilisent l’API HTTPS. Vérifier la réception des liens et leur fragment après livraison. [API Brevo](https://developers.brevo.com/reference/send-transac-email)
3. Après autorisation du propriétaire, relier le dépôt privé à Render et créer un Blueprint à partir de `render.yaml`. Garder le plan **Free**. Les déploiements automatiques sont désactivés. Saisir les valeurs suivantes dans les paramètres du service Render, hors du dépôt. [Blueprint Render](https://render.com/docs/blueprint-spec)

| Variable            | Valeur attendue                                                 |
| ------------------- | --------------------------------------------------------------- |
| `NEON_DATABASE_URL` | Chaîne de connexion de la base de préproduction vide            |
| `BREVO_API_KEY`     | Clé d’API transactionnelle Brevo                                |
| `BREVO_SENDER`      | Adresse expéditrice vérifiée, au format email simple            |
| `SUPPORT_EMAIL`     | Adresse de secours pour les personnes sans accès au site        |
| `PILOT_ACCESS_KEY`  | Valeur aléatoire générée par Render pour l’accès au site pilote |

Render fournit `PORT` et `RENDER_EXTERNAL_URL`. La seconde valeur sert d’origine HTTPS pour les cookies, les contrôles CSRF et les liens envoyés par email. Le service démarre avec `node apps/backend/dist/preview.js`. [Variables Render](https://render.com/docs/environment-variables)

Le point d’entrée du pilote active les mises à jour d’Avignon et de Châteaurenard. Une valeur vide de `SEARCH_BACKGROUND_COMMUNES` permet de les désactiver. La migration `CommuneRefresh1798156800000` s’applique au démarrage. [Fonctionnement des recherches](SEARCH_ENGINE.md)

## Vérifier avant d’inviter les pilotes

- Tester l’URL depuis une fenêtre privée. Le site et l’API demandent l’identifiant `pilote` et le code `PILOT_ACCESS_KEY`. Seul `GET /api/health` reste accessible sans ce code. La documentation Swagger est désactivée.
- Partager le code uniquement avec les testeurs autorisés. Chaque pilote crée ensuite son propre compte et vérifie son adresse. Pour retirer l’accès à une personne, renouveler le code commun et le transmettre aux autres pilotes.
- Vérifier l’inscription, la réinitialisation, les recherches, la carte, les exports, les tickets et la séparation entre organisations. Utiliser uniquement des données de recette. Les comptes locaux et les abonnements de test restent dans leur base d’origine.
- Pour créer le premier SUPER_ADMIN de la base pilote, utiliser la commande existante après vérification de l’email du propriétaire. Depuis un terminal local dédié, fournir `NODE_ENV=production` et `NEON_DATABASE_URL` pour la base pilote, puis exécuter `npm.cmd run admin:bootstrap -- adresse-du-proprietaire@example.test` avec son adresse réelle. Vérifier la cible avant exécution.

## Limites du plan gratuit

Render met le service en veille après 15 minutes sans trafic. Les traitements de fond reprennent au réveil. Vérifier une recherche interrompue en revenant sur son historique. Surveiller les quotas gratuits de calcul, de stockage, de trafic et d’emails. Pour les premières ventes, prévoir un service disponible en continu, des sauvegardes restaurables et une configuration Stripe distincte. [Render gratuit](https://render.com/docs/free) · [Neon](https://neon.com/pricing) · [Brevo](https://www.brevo.com/fr/pricing/)
