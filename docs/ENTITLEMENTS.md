# Droits commerciaux

La session, l’organisation active et le rôle existants restent la première vérification. La facturation et les factures sont réservées au propriétaire. Les rôles d’organisation gardent leurs permissions CRM même lorsqu’une formule supérieure est attribuée. Le rôle global `SUPER_ADMIN` ouvre uniquement les opérations administratives prévues.

Le serveur calcule séparément les droits de la version et l’état réel du module. La recherche, le CRM, les imports, le phoning, le calendrier et les exports vérifient les droits avant les actions. Les quotas sont contrôlés dans les transactions qui écrivent les données. Le composant de navigation informe l’utilisateur de la disponibilité et l’API fait autorité.

Les modules futurs sont indiqués comme tels, même lorsqu’ils figurent dans les conditions d’une offre. La variable `BILLING_DISABLED_MODULES` permet de désactiver temporairement des modules livrés par code, par exemple `IMPORT,PHONING`. L’état de disponibilité est commun au catalogue public et à Mon abonnement.

Les accès offerts et les crédits utilisent un début, une expiration ou une durée explicitement non limitée pour les offres, un motif et l’identité de l’administrateur. Une offre offerte active a ses propres dates et sa propre version. Une attribution ne crée ni facture ni revenu. En cas de suspension, l’accès offert ne remplace pas l’état suspendu. [Administration](ADMINISTRATION.md)
