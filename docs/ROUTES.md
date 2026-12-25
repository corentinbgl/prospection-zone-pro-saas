# Mes tournées

Ouvrir [Mes tournées](http://127.0.0.1:4200/app/tournees) ou utiliser **Créer une tournée** depuis une liste, une fiche ou une sélection de prospects. Sélectionner les sources, organiser la journée et cliquer sur **Calculer ma tournée**. Les adresses de départ et d’arrivée peuvent être géocodées sur demande ou saisies avec leurs coordonnées vérifiées. L’option de mémorisation enregistre les préférences pour ce compte dans l’organisation active.

La journée proposée commence à 08 h 30 et se termine à 17 h 30, avec une visite de 20 minutes et une pause de 12 h à 13 h. Les rendez-vous choisis dans le calendrier conservent leurs créneaux. La feuille de route réunit les arrêts, horaires, trajets, attentes et motifs d’exclusion. Le calendrier affiche une entrée **Tournée** sans créer de rendez-vous en masse.

La vue du résultat permet d’imprimer et d’exporter un CSV. Un réordonnancement manuel utilise les boutons Monter et Descendre et vérifie à nouveau les contraintes. Les horaires fixes restent intacts. Pour les étapes à corriger, saisir une adresse et choisir un numéro d’adresse retourné par le géocodeur. Les adresses privées de départ restent liées au collaborateur.

## Quotas et traitements

Pro dispose de 50 tournées par mois. Business dispose de 200 tournées par mois et par organisation, partagées entre les membres autorisés. Découverte ne donne pas accès aux tournées. Starter peut ouvrir les liens Waze et Google Maps individuels depuis une fiche disponible.

Un nouveau calcul réussi consomme un crédit. Trois recalculs réussis sont inclus par défaut. Un changement de jour ou de listes, un déplacement du départ de plus de 0,2 degré sur un axe ou un remplacement important des prospects demande confirmation avant un crédit supplémentaire. La composition des visites est comparée à la première version pour détecter aussi un changement majeur de la liste à critères identiques. Les tâches sont persistantes. Si une requête se répète avec sa clé d’idempotence, elle retrouve le travail existant. Les échecs et annulations préservent les crédits. La consultation, le démarrage et le mode terrain ne débitent rien.

Les endpoints sont documentés dans Swagger sous **Tournées commerciales**. Les mesures globales sont disponibles dans [l’administration](http://127.0.0.1:4200/admin/tournees). [Quotas](QUOTAS.md) · [Calcul](ROUTE_OPTIMIZATION.md) · [Terrain](FIELD_PROSPECTING.md)
