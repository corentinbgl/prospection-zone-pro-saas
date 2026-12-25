# Super administration

Les routes `/admin/dashboard`, `/admin/utilisateurs`, `/admin/organisations`, `/admin/offres`, `/admin/abonnements`, `/admin/paiements`, `/admin/promotions`, `/admin/consommation`, `/admin/journaux` et `/admin/configuration` utilisent le rôle global `SUPER_ADMIN`. Les endpoints correspondants utilisent `/api/admin/billing`. Les changements de compte, d’offre, de crédits, de promotion et de réconciliation font l’objet d’un audit.

Les tableaux utilisateurs et organisations s’arrêtent aux données d’administration nécessaires. Le rôle global ne donne pas accès aux fiches CRM, notes ou contacts privés des autres organisations. Le dernier propriétaire actif est protégé lors d’une suspension de compte. Les promotions sont préparées en brouillon. Le formulaire permet de préremplir Fondateur pour Pro à 29 € HT pendant douze mois, avec 50 bénéficiaires au maximum. L’activation et la liaison au bac à sable Stripe sont des opérations distinctes.

## Accorder temporairement Pro à une organisation locale

Un super administrateur vérifié peut choisir l’organisation dans l’administration ou utiliser la commande ci-dessous. Le courriel identifie l’administrateur qui signe l’audit. Le dernier nombre correspond au nombre de jours.

```powershell
npm.cmd run admin:bootstrap -- adresse-super-admin@example.test
npm.cmd run billing -- organisations adresse-super-admin@example.test
npm.cmd run billing -- offrir adresse-super-admin@example.test UUID-DE-L-ORGANISATION 30
```

Utilisez la première commande uniquement si aucun super administrateur n’a été initialisé. Les nouvelles organisations et les organisations déjà présentes ont une référence Découverte après la migration. Les accès pilotes se choisissent explicitement.

## Indicateurs

Le tableau affiche le mode TEST. Le MRR contractuel additionne les tarifs mensuels récurrents et un douzième des tarifs annuels, corrigés des remises récurrentes applicables. L’ARR agrège les montants annuels correspondants avant l’arrondi du MRR. Les accès offerts, essais et impayés sortent du MRR contractuel actif. Les factures émises, les encaissements Stripe et les remboursements projetés constituent trois indicateurs distincts. Les chiffres proviennent des données locales et, si configuré, du bac à sable. [Facturation](BILLING.md)
