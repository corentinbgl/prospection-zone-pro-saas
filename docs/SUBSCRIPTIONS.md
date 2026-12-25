# Abonnements par organisation

Toute organisation reçoit un abonnement Découverte rattaché à une version. Les offres payantes et offertes utilisent elles aussi une version précise. La publication d’une nouvelle version prépare de nouveaux droits et tarifs pour les nouvelles souscriptions ou attributions. Les références antérieures restent disponibles pour les abonnements en cours.

| État                   | Droits commerciaux                                                   |
| ---------------------- | -------------------------------------------------------------------- |
| Gratuit                | Découverte                                                           |
| Accès offert           | Version attribuée pendant le créneau audité                          |
| Essai                  | Version Stripe pendant l’essai confirmé                              |
| Actif                  | Version confirmée par une facture acquittée                          |
| Paiement en attente    | Droits Découverte                                                    |
| Impayé                 | Droits déjà acquis pendant le délai de grâce, puis droits Découverte |
| Résiliation programmée | Droits jusqu’à la fin de la période payée                            |
| Expiré                 | Droits Découverte et récupération des données commerciales           |
| Suspendu               | Droits commerciaux suspendus                                         |

Le délai de grâce de sept jours par défaut, configurable de zéro à trente, concerne les renouvellements d’un abonnement précédemment payé. Un propriétaire reçoit une notification interne lors du passage en impayé. Une redirection Checkout affiche une confirmation en attente. L’octroi effectif dépend de l’état récupéré auprès de Stripe, de la dernière facture et du type d’abonnement.

Si une facture de renouvellement est encore en brouillon, une organisation active conserve les droits de la période déjà payée jusqu’à son échéance. Le brouillon ne prolonge pas cette échéance. Le paiement confirmé ouvre la nouvelle période.

Une montée en gamme ou le passage du mensuel à l’annuel utilise une estimation Stripe puis les mises à jour en attente et une facture de prorata. Le tarif s’applique après paiement requis. Le passage à une formule inférieure ou de l’annuel au mensuel est programmé à la prochaine échéance avec un calendrier Stripe. Le portail est réservé aux moyens de paiement et aux factures. [Mises à jour en attente](https://docs.stripe.com/billing/subscriptions/pending-updates) · [Calendriers d’abonnement](https://docs.stripe.com/billing/subscriptions/subscription-schedules) · [Estimation de facture](https://docs.stripe.com/api/invoices/create_preview)

La récupération est réservée au propriétaire et journalisée. Elle télécharge les données commerciales acquises dans un fichier NDJSON, avec prospects, listes, contacts, notes, appels, rendez-vous, relances et opportunités. Ce parcours n’interroge ni le fournisseur d’entreprises ni le quota d’export courant. Les données commerciales ou factures ne font l’objet d’aucun effacement automatique dans cette phase.
