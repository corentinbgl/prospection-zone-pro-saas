# Fournisseurs routiers

## OSRM auto-hébergé

OSRM calcule les matrices orientées avec `table/v1/driving` et le tracé avec `route/v1/driving`. Le moteur est sous licence BSD 2-Clause. Les données OpenStreetMap sont sous ODbL, avec attribution dans la carte. La documentation OSRM indique 100 points par défaut pour une table. Le service local est limité à 50 points et l’application présélectionne 30 candidats par défaut. Les rendez-vous obligatoires sont intégrés même lorsque le nombre ordinaire de candidats est atteint. Si les rendez-vous dépassent la capacité du fournisseur, le calcul est interrompu avec un motif explicite. Le débit et le volume dépendent de la machine locale. [API OSRM](https://project-osrm.org/docs/v26.5.0/http) · [Limites OSRM](https://project-osrm.org/docs/v26.4.0/tools) · [Licence OSRM](https://github.com/Project-OSRM/osrm-backend/blob/master/LICENSE.TXT) · [Attribution OpenStreetMap](https://www.openstreetmap.org/copyright)

Le backend accepte une origine HTTP de boucle locale uniquement. Les coordonnées ne sont pas transmises à un serveur routier public. Les matrices sont conservées en mémoire 15 minutes avec un espace distinct par organisation et une empreinte des coordonnées et options. L’URL du serveur OSRM est interne. Les demandes de géocodage explicites transmettent l’adresse à l’IGN. Les coordonnées saisies manuellement évitent cette transmission. [CGU Géoplateforme](https://cartes.gouv.fr/cgu/)

## Solutions étudiées

- **Géoplateforme IGN** publie des endpoints d’itinéraires et d’isochrones. Le catalogue et le Swagger consultés ne documentent pas de matrice publique utilisable pour cette fonction. La page des limites annonce 10 itinéraires et 5 isochrones par seconde et par IP. La page d’itinéraire indique également une ancienne valeur de 5 requêtes par seconde. L’IGN reste utilisé pour proposer ou confirmer des adresses au numéro. [Itinéraire](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/calcul-itineraire/) · [Limites](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/limites-d-usage/)
- **OpenRouteService** publie une API de matrice et un moteur auto-hébergeable. Le plan Standard affiche 500 requêtes de matrice par jour et 40 par minute. La documentation indique 3 500 couples origine–destination et une limite inférieure avec options dynamiques. Un service partagé soumet les requêtes à son plan et à ses conditions. Le plan collaboratif impose notamment une restriction d’usage commercial. Aucun compte externe ni abonnement n’a été ouvert. [Plans](https://openrouteservice.org/plans/) · [Limites](https://openrouteservice.org/restrictions/) · [Conditions](https://openrouteservice.org/terms-of-service/)
- **Les démonstrations OSRM publiques** ne servent pas à cette instance. Le calcul a lieu dans le conteneur local avec un extrait régional. Le téléchargement de données est gratuit et les coûts éventuels relèvent des ressources d’hébergement. [OSRM et Docker](https://github.com/Project-OSRM/osrm-backend#using-docker)

## Préparation et démarrage local

Les commandes suivantes exécutent l’image officielle épinglée à l’empreinte validée. Utiliser un extrait régional PBF complet placé dans le dossier indiqué. L’extrait Provence-Alpes-Côte d’Azur couvre le parcours de validation. [Extrait régional Geofabrik](https://download.geofabrik.de/europe/france/provence-alpes-cote-d-azur.html)

```powershell
New-Item -ItemType Directory -Force -Path test-results/osrm-apt | Out-Null
$dataset = (Resolve-Path test-results/osrm-apt).Path
curl.exe --fail --location 'https://download.geofabrik.de/europe/france/provence-alpes-cote-d-azur-latest.osm.pbf' -o (Join-Path $dataset 'paca.osm.pbf')
$image = 'ghcr.io/project-osrm/osrm-backend@sha256:e1929ae2818226284d7ef007329098a30851c11528ab3712bc9c8d68da78278b'
docker run --rm --volume "${dataset}:/data" $image osrm-extract -t 4 -p /opt/car.lua /data/paca.osm.pbf
docker run --rm --volume "${dataset}:/data" $image osrm-partition -t 4 /data/paca.osrm
docker run --rm --volume "${dataset}:/data" $image osrm-customize -t 4 /data/paca.osrm
docker run -d --name pz-osrm-apt -p 127.0.0.1:5000:5000 --volume "${dataset}:/data:ro" $image osrm-routed --algorithm mld --max-table-size 50 /data/paca.osrm
```

Pour relancer un conteneur existant, utiliser `docker start pz-osrm-apt`. Dans `.env`, définir `ROUTING_OSRM_URL=http://127.0.0.1:5000` puis démarrer le backend. Laisser l’URL vide pour une instance sans moteur. `ROUTING_CANDIDATES` limite la sélection et `ROUTING_INCLUDED_RECALCULATIONS` règle les recalculs inclus. Activer `ROUTING_OSRM_TOLLS=true` si le profil prend en charge `exclude=toll`. Cette option a été vérifiée sur le graphe régional local.

```powershell
$env:ROUTING_OSRM_URL='http://127.0.0.1:5000'
$env:PZ_VERIFY_OSRM='true'
npm.cmd run test:routes:real
```
