# Stripe et bac à sable

Le SDK officiel `stripe@23.2.0` utilise explicitement l’API `2026-11-18.endive`. Le serveur refuse le mode de production, les clés autres que celles de test et les événements `livemode`. L’environnement de test automatique neutralise la configuration Stripe afin que les régressions ordinaires restent sans accès réseau vers Stripe. [Version du SDK](https://github.com/stripe/stripe-node/releases/tag/v23.2.0) · [Version API de ce SDK](https://raw.githubusercontent.com/stripe/stripe-node/v23.2.0/src/apiVersion.ts)

1. Dans le bac à sable Stripe, obtenez une clé de test et installez Stripe CLI pour Windows (`winget install --id Stripe.StripeCli --exact`). [Installation de Stripe CLI](https://docs.stripe.com/cli/install)
2. Gardez les secrets dans le fichier `.env` à la racine du dépôt. Définissez `BILLING_MODE=test`, `STRIPE_ENABLED=true`, `STRIPE_SECRET_KEY` et `APP_PUBLIC_URL=http://127.0.0.1:4200`. La version Stripe est déjà épinglée. Le chemin de retour est construit par le serveur.
3. Lancez le relais local avec la clé de ce même bac à sable, transmise à la CLI par la variable `STRIPE_API_KEY` dans l’environnement de son processus. Pour une configuration manuelle dans le navigateur, utilisez `stripe login` et sélectionnez le bac à sable concerné. [Authentification de la CLI](https://docs.stripe.com/cli/api_keys)
4. Le secret fourni par `stripe listen` se renseigne dans `STRIPE_WEBHOOK_SECRET` dans `.env`. Redémarrez ensuite NestJS et gardez le relais actif pendant les tests. Le relais utilise l’URL locale de NestJS à travers Stripe CLI. [Écoute des événements](https://docs.stripe.com/cli/listen)

```powershell
stripe listen --forward-to http://127.0.0.1:3000/api/billing/stripe/webhook
npm.cmd run billing -- verifier
npm.cmd run billing -- catalogue
```

La commande `catalogue` synchronise les produits Starter, Pro et Business, leurs six tarifs mensuels et annuels et la configuration du portail. Les Price précédents restent référencés. Le portail autorise les moyens de paiement, les informations de facturation et les factures. Les changements d’offre et résiliations passent par l’application. [Checkout](https://docs.stripe.com/payments/checkout) · [Portail client](https://docs.stripe.com/customer-management)

Les événements signés sont enregistrés durablement par identifiant. Le serveur lit l’état actuel de l’abonnement et de la facture auprès de Stripe avant d’en déduire les droits. Le corps brut et les données de carte sont éphémères ou restent chez Stripe. Les événements échoués sont reprogrammés automatiquement. La réconciliation périodique vérifie progressivement les comptes liés. Un administrateur peut également utiliser la page Abonnements ou la commande ci-dessous.

```powershell
npm.cmd run billing -- reconcilier adresse-super-admin@example.test UUID-DE-L-ORGANISATION
```

Les scénarios de paiement du bac à sable utilisent les cartes officielles correspondant au succès, à l’échec et à l’authentification. Après un Checkout réussi, vérifiez l’activation après webhook, puis utilisez les horloges de test Stripe pour les renouvellements et l’impayé. Pour un parcours horaire, utilisez un client de bac à sable associé à une horloge et une organisation pilote dédiée. [Cartes de test](https://docs.stripe.com/testing) · [Test des abonnements et horloges](https://docs.stripe.com/billing/testing) · [Webhooks](https://docs.stripe.com/webhooks)

```powershell
npm.cmd run billing -- horloge adresse-super-admin@example.test UUID-DE-L-ORGANISATION
npm.cmd run billing -- avancer adresse-super-admin@example.test UUID-DE-L-ORGANISATION DATE-ISO-AVEC-FUSEAU
```

Créez l’horloge avant le premier Checkout de cette organisation pilote. Avancez par étapes compatibles avec les périodes Stripe, puis attendez les webhooks du bac à sable.

Au renouvellement, vérifiez d’abord la facture en brouillon. Avancez ensuite l’horloge Stripe d’au moins une heure pour déclencher la finalisation et le paiement automatique. Contrôlez la facture, les droits et la prochaine échéance dans Mon abonnement. L’horloge Stripe avance la facturation du client de test. Le compteur de prospects reste lié à l’horloge de la base locale. Le test d’intégration simule séparément le passage de la date de renouvellement du compteur. [Horloges de test Stripe](https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage)

La suite extérieure utilise le site local déjà configuré. Fournissez le courriel et le mot de passe d’un compte pilote `OWNER` via `PZ_STRIPE_REAL_EMAIL` et `PZ_STRIPE_REAL_PASSWORD`. Elle ne collecte aucune coordonnée bancaire et ne conserve ni trace ni capture du portail hébergé.

```powershell
$env:PZ_STRIPE_REAL_STEP = 'checkout'
npm.cmd run test:stripe:real
$env:PZ_STRIPE_REAL_STEP = 'etat'
$env:PZ_STRIPE_REAL_STATUS = 'ACTIVE'
npm.cmd run test:stripe:real
```

Après chaque scénario officiel, vérifiez selon le cas `PENDING`, `ACTIVE`, `PAST_DUE`, `CANCEL_SCHEDULED` ou `EXPIRED`. Les suites habituelles simulent les réponses distantes et signent localement les événements de test. L’état réel vérifié pour ce dépôt figure dans le rapport de phase.
