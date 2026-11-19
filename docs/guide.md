# Connector — guide de démarrage

## Installer

1. Ouvre le dossier **`Installeur`** à la racine du projet et double-clique sur `Connector_…_setup.exe` (le plus récent). Il s'installe par-dessus l'ancienne version : tes prises et réglages sont gardés.
2. Au premier lancement, Windows demande d'**autoriser Connector sur le réseau** : coche **réseaux publics ET privés**, puis *Autoriser*. Sans ça, l'iPhone ne peut pas joindre le PC (ton Wi-Fi est déclaré « Public » dans Windows).
3. Connector démarre réduit dans la barre des tâches (icône « La Bulle »). Clic gauche = petit panneau, clic droit = menu.

Plus besoin de lancer quoi que ce soit d'autre : le serveur de l'iPhone est intégré à l'app.

## Mises à jour

Une fois la version 0.2 installée, tu n'as plus à chercher d'installeur : quand une nouvelle version est déposée dans `Installeur/`, un **bandeau bleu « Connector x.y est disponible »** apparaît en haut de l'app (vérifié au démarrage puis toutes les 30 min, ou Préférences → Mises à jour → *Rechercher*). **Mettre à jour** → Windows demande l'autorisation → l'installation se fait seule et Connector se relance.

Côté développement : `npm run publier -- "Ce qui change"` (dans `app/`) construit la version suivante et la dépose dans `Installeur/`.

## Relier l'iPhone

- Le certificat déjà installé sur ton iPhone reste valable.
- Sur l'iPhone, ouvre l'adresse affichée dans Connector → *Connecter un iPhone* (QR code), puis **Démarrer la caméra**.
- Astuce Safari : `aA` → *Réglages du site web* → **Caméra : Autoriser**, pour ne plus avoir la demande d'autorisation à chaque changement de caméra.
- **Déconnecter** sur l'iPhone coupe tout. La page s'éteint aussi d'elle-même quand tu quittes Safari ou verrouilles le téléphone.

## Studio

| Action | Comment |
|---|---|
| Choisir l'écran à filmer | Sources → Écran → **Choisir…** |
| Démarrer / arrêter | Bouton rouge, ou **Ctrl + Maj + R** |
| Changer de scène | Clic sur la scène, ou **Ctrl + 1…9** (partout pendant la prise) |
| Zoom à la souris | **Ctrl + W** (partout pendant la prise) — ou ajoute les zooms au montage |
| Prompteur | Pendant la prise → Prompteur : fenêtre à part, toujours devant, invisible dans la vidéo |
| Micro de l'iPhone | Sources → Micro → iPhone 13 (quand l'iPhone est connecté) |
| Réordonner les scènes | Clic maintenu sur une scène, puis glisse-la à sa nouvelle place |
| Renommer une scène | Double-clic, ou le petit crayon au survol |
| Logo | Fond et cadres → Logo → *Importer…* ; **glisse-le dans l'aperçu** où tu veux, **molette** dessus = taille |

Les prises sont enregistrées dans **Vidéos\Connector** (modifiable dans Préférences) (une prise = un dossier : `camera.mp4`, `ecran.mp4`, `micro.mp4`, `take.json`, `thumb.jpg`). Le montage (coupes, zooms, logo, titre) est enregistré automatiquement dans `take.json`.

## Webcam

Dans Meet / Teams / Zoom, choisis **Connector Camera**. L'image de l'iPhone part même fenêtre fermée ; sans iPhone, la caméra montre une image d'attente (fond sombre, pastille bleue). Le son reste celui du micro choisi dans ton logiciel d'appel.

## Exporter

Enregistrements → ouvre une prise → **Exporter** (16:9, 9:16 et/ou 1:1). L'export se fait à la vitesse de la vidéo : garde Connector ouvert. Le MP4 est rangé dans le dossier de la prise (Exports → *Lire* / *Afficher dans le dossier*).

## Pas encore là

Cadrage centré (suivi du visage), LUT sur la webcam en direct, connexion par câble USB, app iPhone native.

## En cas de problème

Préférences → **Journal** → *Copier*, et colle-le dans la conversation. Le journal complet est aussi dans `%APPDATA%\\agency.wane.connector\\connector.log`.
