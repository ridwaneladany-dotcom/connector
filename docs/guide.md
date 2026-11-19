# Connector — guide de démarrage

## Installer

1. Lance l'installeur `Connector_0.1.0_x64-setup.exe` (dossier `app/src-tauri/target/release/bundle/nsis/`).
2. Au premier lancement, Windows demande d'**autoriser Connector sur le réseau** : coche **réseaux publics ET privés**, puis *Autoriser*. Sans ça, l'iPhone ne peut pas joindre le PC (ton Wi-Fi est déclaré « Public » dans Windows).
3. Connector démarre réduit dans la barre des tâches (icône « La Bulle »). Clic gauche = petit panneau, clic droit = menu.

Plus besoin de lancer quoi que ce soit d'autre : le serveur de l'iPhone est intégré à l'app.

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
| Réordonner les scènes | Glisse-dépose dans la barre des scènes |

Les prises sont enregistrées dans **Vidéos\Connector** (une prise = un dossier : `camera.mp4`, `ecran.mp4`, `micro.webm`, `take.json`).

## Ce qui n'est pas encore là

- « Connector Camera » dans Meet/Teams affiche encore la mire de test : la caméra virtuelle sera alimentée par l'iPhone en Phase 3.
- L'export MP4 final (mise en page + zooms + LUT « gravés ») arrive avec le moteur de rendu (Phase 7). En attendant, les pistes brutes sont dans le dossier de la prise.
- Le son de l'iPhone n'est pas encore transporté (micro du PC / micro sans fil uniquement).

## En cas de problème

Préférences → **Journal** → *Copier*, et colle-le dans la conversation. Le journal complet est aussi dans `%APPDATA%\\agency.wane.connector\\connector.log`.
