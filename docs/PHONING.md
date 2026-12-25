# Phoning

Depuis la page **Phoning**, sélectionnez une liste et cliquez sur **Commencer le phoning**. Les boutons de phoning après un import et depuis une liste présélectionnent cette liste. Si une session est ouverte, reprenez-la ou démarrez-en explicitement une nouvelle. Le raccourci depuis une fiche et les options avancées restent disponibles.

Chaque écran affiche un prospect, le dirigeant officiel s’il est disponible, le SIRET avec copie, l’adresse, la dernière note et la progression. Un bouton ouvre manuellement une recherche Google avec le nom et la commune. Le commercial peut saisir un numéro absent, modifier le numéro d’un contact actif et le lancer dans son composeur via `tel:`. Le formulaire vérifie la disponibilité du canal avant d’enregistrer le contact.

- **Répondu / Intéressé** distingue une réponse, un intérêt commercial et un client existant.
- **Pas de réponse** permet une relance facultative. **À rappeler** exige une date future et crée une relance téléphonique.
- **Rendez-vous pris** préremplit le contact, l’adresse et le créneau. La durée et la note restent modifiables avant l’enregistrement au calendrier.
- **Refus** enregistre le refus commercial. **Ne plus contacter** exige la confirmation de l’opposition et de son périmètre.
- **Numéro incorrect ou introuvable** peut être enregistré sans appel. Si un appel a été tenté, le résultat est inscrit dans les appels et le numéro concerné est invalidé.

L’enregistrement côté serveur valide l’élément courant avant de faire avancer la session. La pause et le passage sont persistés. Les éléments passés peuvent être repris. Les résultats déjà enregistrés restent consultables. La batterie de tests couvre notamment la reprise après actualisation et l’absence de double appel.

Une session prend jusqu’à 500 prospects. Quand une liste en contient davantage, les sessions suivantes privilégient les prospects encore non traités par le commercial. Les chiffres de la liste comptent les statuts du portefeuille. La sélection recalcule les oppositions et la disponibilité des contacts au moment du lancement. Un prospect devenu indisponible pendant la session peut être passé.
