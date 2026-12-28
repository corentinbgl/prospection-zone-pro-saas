# Exports de prospection

Le parcours MVP estime le nombre de lignes et de nouveaux crédits avant téléchargement. Le serveur recontrôle la diffusion, l’opposition et les quotas au moment où le fichier est prêt. L’estimation ne réserve aucun crédit.

Les exports Excel et CSV s’obtiennent depuis le tableau. L’export simplifié commence par cinq colonnes dans cet ordre.

1. Nom de l’entreprise
2. Ville
3. Nom du gérant ou dirigeant
4. SIRET
5. Adresse complète

Le bouton « Exporter CSV » de la recherche inclut toutes les colonnes pour les offres avec recherche avancée. Les prénoms, noms et fonctions des dirigeants diffusibles sont alignés par position et séparés par `|`. Un champ manquant reste vide. Les informations d’activité, d’effectif et de création de l’établissement sont distinctes de celles de l’entreprise. Les coordonnées, la source et la date d’actualisation complètent le fichier. La limite technique ne modifie pas les quotas de l’organisation.

L’export avancé ajoute les colonnes choisies après ces cinq champs. Il peut cibler les lignes sélectionnées ou les résultats filtrés. Les résultats partiels sont exportables. Le filtre des 24 mois et le texte du filtre servent aussi à l’export. Le tri d’export est stable par SIRET.

Le serveur vérifie la session, l’organisation, les droits et la CSRF. Les SIRET d’une sélection sont revalidés dans les résultats visibles de la recherche, et chaque lot de 100 lignes est relu sous les règles de diffusion et de fraîcheur. L’export est borné via `SEARCH_EXPORT_LIMIT`, 20 000 lignes par défaut et au maximum. La sélection explicite accepte jusqu’à 2 000 identifiants. Le serveur lit les groupes et transmet progressivement le fichier. Les téléchargements utilisent une réponse sans cache.

ExcelJS 4.4.0 (MIT) écrit les cellules en texte, y compris les identifiants, et les champs inconnus restent vides. Le CSV utilise UTF-8 avec BOM, séparateur point-virgule et guillemets échappés. Toute valeur commençant par un déclencheur de formule, y compris après espaces, est protégée par une apostrophe. Les lecteurs CSV qui infèrent des nombres peuvent reformater les identifiants à l’import. Pour les conserver comme texte dans un tableur, passer par l’export Excel ou régler explicitement les colonnes à l’import.
