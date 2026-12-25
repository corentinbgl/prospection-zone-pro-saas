# Imports Excel et CSV

1. Déposez ou sélectionnez un fichier dans **Mes prospects → Importer un fichier**. Les formats du logiciel sont reconnus, y compris les colonnes d’un export avancé. Le panneau **Ajuster les colonnes du fichier** reste disponible pour un fichier externe.
2. Choisissez la destination. Le nom du fichier est proposé pour la nouvelle liste. L’aperçu indique les lignes détectées, prêtes, déjà présentes ou répétées, ainsi que celles à vérifier et celles qui nécessitent un rapprochement automatique.
3. Cliquez sur **Importer les prospects**. Le serveur traite des lots de 25 lignes. L’écran affiche le nombre de lignes réellement traitées et retrouve le dernier import en revenant sur la page.

Le fichier accepte jusqu’à 5 000 lignes de données, 80 colonnes et 2 Mo. Le CSV accepte des guillemets échappés, des cellules multilignes et l’UTF-8 avec ou sans BOM. Seule la première feuille du XLSX est lue. Le contrôle ZIP borne la taille décompressée. Les macros, objets actifs et liens externes sont écartés. Les cellules calculées sont ignorées.

Un SIRET de 14 chiffres est associé au répertoire si la fiche est utilisable. Le serveur demande à la source officielle de retrouver les autres établissements, via le cache partagé et la file de requêtes de la recherche. Sans SIRET, une concordance unique du nom et de l’adresse permet une association automatique sur la première page officielle. La ville et le code postal affinent le rapprochement. Les noms de dirigeants du fichier servent au contrôle de la ligne. Les noms affichés sur la fiche publique proviennent de la source officielle.

Un prospect existant est rattaché à la liste sélectionnée s’il est éligible. L’import ajoute les données commerciales manquantes et garde celles qui sont présentes, y compris les notes et les historiques. Si deux lignes renseignent une même information, la première valeur renseignée et valide est retenue. Chaque lot revalide les affiliations et les oppositions avant écriture. Les coordonnées restent privées à l’organisation. Les reprises du même import utilisent le même identifiant et les compteurs évoluent avec l’écriture du lot.

Le bilan donne accès à la liste et au phoning. Les lignes à vérifier peuvent être corrigées ou ignorées. Le rapport CSV identifie les lignes non importées et leur motif. Les exclusions liées à la diffusion, à l’archivage ou à une opposition restent bloquées. Les fichiers sources restent éphémères. Les lignes normalisées sont conservées pendant le traitement et le rapport est accessible à son auteur pendant sept jours dans son organisation.

Les opérations historiques par ligne existent dans l’API pour les intégrations. Le parcours standard utilise l’analyse, la création et le suivi d’un import côté serveur.
