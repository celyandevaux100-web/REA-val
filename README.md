# REA-val

Éditeur de stratégies VALORANT en français. Le projet se limite à l’espace Stratégie.

## Lancer le projet

Sous Node.js 22 ou plus récent, lancer `npm start` puis ouvrir [localhost:3000](http://localhost:3000). Aucune dépendance npm à installer. Le serveur lit les variables `PORT` et `REA_VAL_DATA`. Il conserve les salons sur disque dans `.data/` par défaut. En hébergement statique, servir le dossier `public/` pour utiliser l’éditeur local et le partage par instantané. Le partage en temps réel nécessite le serveur Node.js. Le microphone nécessite HTTPS ou localhost.

## Modifier une stratégie

- Cliquer sur un portrait pose l’agent près du centre de la carte. Glisser le portrait pour choisir directement la position. Survoler le portrait pour afficher ses quatre sorts ou utiliser la touche Flèche haut après avoir sélectionné le portrait au clavier. Survoler un sort prévisualise son effet sur la carte. Le glisser déplace l’aperçu jusqu’à l’endroit du dépôt. Un clic pose le sort. Maj + glisser oriente un marqueur. Le menu contextuel d’un portrait donne accès aux favoris.
- Utiliser la molette pour zoomer et maintenir le clic droit ou Alt pour déplacer la carte. Appuyer sur Q pour le crayon, E pour la gomme, 1 à 0 pour les étapes, Espace pour la lecture, Ctrl/Cmd+Z pour annuler.
- Faire un double-clic sur une étape pour copier les objets de l’étape précédente. Déplacer ensuite les agents pour animer la transition. Ouvrir la timeline pour régler la durée et ajouter de l’audio.
- La stratégie se sauvegarde dans le navigateur. Les boutons au-dessus de la carte permettent d’importer ou d’exporter du JSON, d’exporter une image PNG ou une vidéo, et de créer un lien de partage.
- Un lien de salon permet à son détenteur de modifier la stratégie. Un conflit de révision conserve le dernier brouillon local de l’utilisateur concerné. Sur un hébergement statique, le lien contient un instantané de la stratégie et chaque destinataire peut le modifier de son côté.

Les cartes, portraits et icônes de compétence proviennent de [Valorant-API](https://valorant-api.com/). Les portraits et les icônes de compétence sont intégrés au site. Les cartes sont chargées depuis son serveur de médias.

Lancer `npm test` pour vérifier la validation des stratégies et la lecture des séquences.
