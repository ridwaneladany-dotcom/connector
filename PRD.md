# Connector — PRD (Product Requirements Document)

> Version 1.0 · 18 nov. 2026
> Sources : analyse (`docs/analyse/index.html` + `docs/analyse/retours.json`), brand design (`brand.md`), échanges de cadrage.
> Plan de réalisation : [`TODO.md`](TODO.md).

---

## 1. Vision

**Connector** est une app Windows légère qui transforme l'iPhone en **webcam système de haute qualité** et qui permet d'**enregistrer des vidéos** où l'on voit à la fois la personne (filmée par l'iPhone) et l'écran du PC, avec une mise en page réglable et un zoom au clic. L'expérience vise celle d'Apple (Continuity Camera, Screen Studio) sur un PC Windows, sans abonnement.

**En une phrase :** je pose mon iPhone sur un trépied, il se connecte tout seul, et je peux soit prendre un appel avec une image nette, soit enregistrer une vidéo « moi + mon écran » prête à publier.

## 2. Utilisateur et usages

Un seul utilisateur : un développeur créateur de contenu, sur son propre PC, à la maison.

| # | Usage | Fréquence |
|---|---|---|
| U1 | Prendre un appel (Meet, Teams, Zoom, Discord) avec l'iPhone comme caméra | Quotidienne |
| U2 | Enregistrer un tutoriel / une démo de code : écran + lui en bulle, avec zoom sur les zones expliquées | Hebdomadaire |
| U3 | Enregistrer une vidéo « face caméra » avec l'écran en rappel, en 16:9 (YouTube), 9:16 (Shorts/TikTok/Reels) ou 1:1 (LinkedIn) | Hebdomadaire |
| U4 | Changer la mise en page ou les zooms **après** l'enregistrement, puis exporter | À chaque vidéo |

## 3. Objectifs et non-objectifs

### Objectifs
- O1. Image d'appel nettement meilleure que la webcam du laptop, latence imperceptible (< 150 ms).
- O2. Connexion sans câble, automatique après le premier appairage.
- O3. Studio d'enregistrement simple, avec mises en page prêtes à l'emploi et modifiables.
- O4. Audio maîtrisé : choix du micro, test, niveau correct même avec le micro sans fil.
- O5. App **légère** : ~10–15 Mo installée, < 150 Mo de RAM en mode Webcam.

### Non-objectifs (v1)
- Pas de comptes, pas de cloud, pas de serveur distant, pas de télémétrie. Tout reste sur le réseau local.
- Pas de sécurité avancée (usage personnel). Seul un minimum est prévu (voir §9).
- Pas d'app iPhone native (une page web suffit en v1).
- Pas de montage vidéo complet (timeline multipiste type Premiere) : uniquement mise en page, zooms, coupe début/fin.
- Pas de diffusion en direct (streaming YouTube/Twitch).
- Pas de publication sur GitHub requise (repo Git local).

## 4. Environnement cible

| Élément | Valeur |
|---|---|
| PC | HP, Intel Core i5-8250U (4 cœurs / 8 threads, 15 W), Intel UHD Graphics 620, 16 Go RAM |
| Système | Windows 11 Pro 25H2, build 26200 |
| Stockage | ~61 Go libres sur 238 Go |
| Téléphone | iPhone 13 (objectifs 1× grand-angle et 0,5× ultra grand-angle), iOS 27.2.1 |
| Réseau | Box maison, bande 5 GHz non confirmée → à vérifier par l'app |
| Micros | Micro intégré du PC, micro sans fil (récepteur USB), micro de l'iPhone |
| Logiciels d'appel | Meet (navigateur), Teams, Zoom, Discord |

**Conséquences :**
- L'encodage/décodage H.264 passe par **Intel Quick Sync** (présent sur l'UHD 620) → peu de CPU.
- Le CPU est modeste : tout traitement lourd (flou d'arrière-plan, sous-titres) se fait **au rendu**, jamais en direct.
- Le rendu final tourne environ au temps réel (1 min de vidéo ≈ 1 min de rendu), parfois un peu plus.

## 5. Architecture

```
┌──────────── iPhone 13 (Safari) ────────────┐        ┌──────────────────── PC Windows — app Connector ────────────────────┐
│ Page web Connector (servie par le PC)       │        │ Cœur Rust (Tauri 2)                                                 │
│  · getUserMedia : caméra arrière + micro    │ Wi-Fi  │  · Serveur HTTPS + WebSocket local (appairage, réception)            │
│  · WebCodecs : H.264 matériel temps réel    │──────► │  · Décodage H.264 matériel (Media Foundation / Quick Sync)          │
│  · Audio (Studio) : Opus ou AAC             │ LAN    │  · Diffusion des images → caméra virtuelle « Connector Camera »     │
│  · Wake Lock, batterie, contrôle à distance │        │  · Capture d'écran (Windows.Graphics.Capture)                       │
└─────────────────────────────────────────────┘        │  · Capture audio (WASAPI) + traitement (gain, AGC, réduction bruit) │
                                                       │  · Enregistrement pistes séparées + timeline.json                   │
                                                       │  · Rendu final via FFmpeg (h264_qsv)                                │
                                                       │ Interface : WebView2 (Svelte + TypeScript), design `brand.md`       │
                                                       └──────────────┬──────────────────────────────────────────────────────┘
                                                                      │ mémoire partagée (images NV12)
                                                       ┌──────────────▼──────────────┐
                                                       │ DLL caméra virtuelle (C++)  │  chargée par le service Windows
                                                       │ MFCreateVirtualCamera       │  « Frame Server » → visible par
                                                       └─────────────────────────────┘  toutes les apps d'appel
```

### Choix techniques

| Brique | Choix | Raison |
|---|---|---|
| Coquille de l'app | **Tauri 2** (Rust + WebView2) | ~10 Mo, peu de RAM, interface en HTML/CSS |
| Interface | **Svelte 5 + TypeScript + Vite** | Très léger à l'exécution, rapide à écrire |
| Côté iPhone | **Page web** (PWA) servie par le PC en HTTPS | Pas besoin de Mac ni d'App Store |
| Encodage iPhone | **WebCodecs `VideoEncoder`** H.264, `latencyMode: "realtime"`, pas de B-frames, image clé toutes les 2 s | Encodeur matériel de l'iPhone |
| Transport | **WebSocket** (TLS) sur le réseau local, paquets binaires horodatés | Plus simple que WebRTC sur un LAN ; WebRTC = plan B |
| Décodage PC | **Media Foundation** (décodeur matériel Quick Sync) | GPU, ~0 % CPU |
| Caméra virtuelle | **DLL COM C++** basée sur l'exemple officiel Microsoft `VirtualCamera` (`MFCreateVirtualCamera`, Windows 11) | API officielle, pas de driver noyau ni de signature |
| Échange app → DLL | **Mémoire partagée** nommée (anneau de 3 images NV12) + événement | Copie minimale, latence minimale |
| Capture d'écran | **Windows.Graphics.Capture** (crate `windows`) | API moderne, écran / fenêtre, curseur optionnel |
| Audio | **WASAPI** (capture), traitement maison en Rust (gain, compresseur/AGC, gate) + `nnnoiseless` (réduction de bruit RNNoise) | Léger, sans dépendance lourde |
| Encodage des pistes | Caméra : **copie du flux H.264 reçu** (aucun ré-encodage) · Écran : H.264 Quick Sync via Media Foundation · Audio : WAV 48 kHz | 0 CPU pour la caméra |
| Rendu final | **FFmpeg** (binaire séparé, téléchargé au premier rendu) avec `h264_qsv` | Robuste, composition par filtres |
| Suivi souris | Hook bas niveau Windows (`WH_MOUSE_LL`) + raccourcis globaux | Positions et clics pour le zoom |

### Structure du dépôt

```
Connector Apple/
├── PRD.md · TODO.md · brand.md
├── assets/brand/            logo et icônes
├── app/                     application Tauri
│   ├── src/                 interface Svelte (écrans, composants, jetons de brand.md)
│   └── src-tauri/           cœur Rust (réseau, décodage, capture, audio, enregistrement, rendu)
├── phone/                   page web servie à l'iPhone
├── vcam/                    DLL caméra virtuelle (C++, CMake)
├── docs/                    pages de revue (analyse, brand…)
└── tools/                   scripts (serveur de revue, mesure de latence…)
```

## 6. Exigences fonctionnelles

Chaque exigence a un identifiant repris dans `TODO.md`. Priorité : **P0** indispensable v1 · **P1** v1 si possible · **P2** plus tard.

### F1 — Appairage et connexion de l'iPhone

| ID | Exigence | Prio |
|---|---|---|
| F1.1 | L'app démarre un serveur HTTPS + WebSocket local sur un port fixe (configurable) et affiche un **QR code** contenant l'adresse et un jeton d'appairage. | P0 |
| F1.2 | Premier lancement : l'app génère une **autorité de certification locale** et un certificat pour l'IP du PC. Un assistant guide l'installation du profil sur l'iPhone (Réglages → Général → Informations → Réglages des certificats). | P0 |
| F1.3 | L'iPhone scanne le QR code avec l'Appareil photo → la page s'ouvre dans Safari → l'utilisateur autorise la caméra → la connexion s'établit. | P0 |
| F1.4 | La page iPhone peut être **ajoutée à l'écran d'accueil** (PWA) pour se rouvrir d'un tap ; elle se reconnecte automatiquement au PC connu. | P1 |
| F1.5 | **Reconnexion automatique** en cas de coupure Wi-Fi ou de mise en veille, sans action côté PC. | P0 |
| F1.6 | L'app affiche l'état : connecté / en attente / perdu, qualité du lien (débit, latence, images perdues), bande Wi-Fi si détectable, batterie et charge de l'iPhone. | P0 |
| F1.7 | La page iPhone garde l'écran allumé (**Wake Lock**) et affiche un écran sombre minimal (« Connecté à Connector », bouton pour assombrir au maximum). | P0 |
| F1.8 | Règle de pare-feu Windows créée au premier lancement (réseau privé uniquement). | P0 |
| F1.9 | Si le réseau est public / isolé (les appareils ne se voient pas), message clair + suggestion du point d'accès mobile du PC. | P1 |

### F2 — Mode Webcam

| ID | Exigence | Prio |
|---|---|---|
| F2.1 | Une caméra **« Connector Camera »** apparaît dans Windows et dans Meet, Teams, Zoom, Discord. | P0 |
| F2.2 | Elle diffuse l'image de l'iPhone en **1080p 30 i/s** (720p en option) avec une latence de bout en bout **< 150 ms**. | P0 |
| F2.3 | Quand l'iPhone est déconnecté, la caméra diffuse une **image d'attente** sobre (logo + « Caméra en pause ») au lieu d'un écran noir ou d'une erreur. | P0 |
| F2.4 | Réglages : objectif **1× / 0,5× / avant**, résolution, recadrage / zoom numérique, rotation. | P0 |
| F2.4b | **Miroir automatique** : l'aperçu dans Connector est en miroir quand la caméra avant est utilisée (comme un miroir), jamais pour la caméra arrière. L'image envoyée aux apps d'appel et enregistrée n'est **jamais** en miroir (texte lisible, gauche/droite réelles). L'image n'est **jamais déformée** : recadrage ou bandes, jamais d'étirement. | P0 |
| F2.4c | **Aperçu réel** : l'écran Webcam affiche le flux vivant de l'iPhone (latence, i/s) pour vérifier d'un coup d'œil que tout marche. | P0 |
| F2.11 | **LUT en direct** pour la webcam (même bibliothèque de LUT que le Studio), appliquée avant la caméra virtuelle. | P1 |
| F2.10 | **Cadrage centré** (suivi du visage) : l'image est recadrée et suit le visage quand on bouge, avec un mouvement lissé, comme le « Cadre centré » d'Apple. Détection via l'API Windows `FaceDetector` sur les images décodées. Réglages : activé, intensité du zoom. Disponible en Webcam et en Studio. | P1 |
| F2.5 | Réglages d'image transmis à l'iPhone quand Safari le permet : exposition, balance des blancs, verrouillage de la mise au point. | P2 |
| F2.6 | L'app vit dans la **barre des tâches** (icône + menu : interrupteur Webcam, état iPhone, Ouvrir le Studio, Quitter). Fermer la fenêtre ne coupe pas la webcam. | P0 |
| F2.7 | Option **Lancer au démarrage de Windows** (réduit dans la barre des tâches). | P1 |
| F2.8 | En appel, le son reste celui du micro choisi dans le logiciel d'appel (micro du PC). Connector ne touche pas à l'audio des appels. | P0 |
| F2.9 | La caméra virtuelle est utilisable par **plusieurs apps en même temps** (ex. aperçu Connector + Teams). | P1 |

### F3 — Audio

| ID | Exigence | Prio |
|---|---|---|
| F3.1 | Liste des sources : micros Windows (intégré, micro sans fil USB…) et **micro de l'iPhone** (Studio uniquement). | P0 |
| F3.2 | **Vumètre** en direct avec zones : trop bas / idéal / saturation, affichage en dB. | P0 |
| F3.3 | **Gain** réglable par source (−12 à +24 dB), mémorisé par périphérique. | P0 |
| F3.4 | **Niveau automatique** (AGC + compresseur doux + limiteur) pour remonter une voix trop faible sans saturer — réponse directe au problème du micro sans fil. | P0 |
| F3.5 | **Réduction du bruit** (RNNoise) activable. | P1 |
| F3.6 | **Test** : « m'enregistrer 5 s » puis réécoute, avec les traitements appliqués. | P0 |
| F3.7 | Le son du PC (son système) peut être ajouté comme piste séparée dans le Studio (ex. démo avec du son). | P1 |
| F3.8 | Option avancée : envoyer le micro traité vers un câble audio virtuel (VB-Cable, installé par l'utilisateur) pour en profiter aussi en appel. | P2 |
| F3.9 | Le micro de l'iPhone est transporté avec la vidéo, horodaté sur la même horloge que l'image. | P0 |

### F4 — Studio : enregistrement

| ID | Exigence | Prio |
|---|---|---|
| F4.1 | **Sources** : un écran entier, une fenêtre, ou une zone ; prise en charge de plusieurs écrans. | P0 (écran) · P1 (fenêtre, zone) |
| F4.2 | **Formats** : 16:9, 9:16, 1:1 (choisis avant ou après l'enregistrement). | P0 |
| F4.3 | **Mises en page prédéfinies** : Bulle · Moitié/moitié · Écran large + toi · Toi en grand (écran en rappel) · Écran seul · Toi seul. Chaque format a sa déclinaison (ex. 9:16 = écran en haut, toi en bas). | P0 |
| F4.4 | Réglages de mise en page : taille, forme de la bulle (rond / carré arrondi), marges, ombre, contour. Modèles sauvegardables. | P1 |
| F4.4b | **Placement libre** : la caméra (bulle) se déplace à la souris n'importe où sur l'aperçu, avec aimantation douce aux coins et aux bords. **Inverser** échange les côtés dans les mises en page à deux blocs (moi à gauche ou à droite). | P0 |
| F4.4c | **Fond** : couleurs (noir, gris, blanc, bleu WANE) ou **image importée** (PNG/JPG), visible autour de l'écran grâce aux marges. | P0 |
| F4.16 | ~~**Master iPhone**~~ (testé puis abandonné en revue n°4 : iPhone brûlant, envoi de 10 min, images noires — à reprendre avec le câble USB ou une app native). Remplacé par : **le PC écrit le flux H.264 de l'iPhone tel quel** (aucun ré-encodage, fichier prêt à l'arrêt) et l'iPhone monte son débit pendant la prise. Ancienne description : pendant une prise Studio, l'iPhone enregistre lui-même la caméra en **haute qualité** (1080p, ~40 Mb/s, orientation corrigée), sans la compression temps réel du direct. À l'arrêt, le fichier est envoyé au PC (Wi-Fi, ou câble). Le flux en direct ne sert qu'à l'aperçu ; le rendu final utilise le master. | P0 |
| F4.17 | **LUT** : import de fichiers `.cube`, quelques préréglages, intensité réglable ; aperçu en direct. Studio : appliquée au rendu final (master). | P1 |
| F4.13 | **Scènes** (façon OBS) : une scène = une mise en page + ses réglages (bulle, fond, inversion). Barre de scènes sous l'aperçu, bascule d'un clic ou par raccourci (Ctrl+Maj+1…9) pendant la prise, transition animée. Scènes renommables, ajout/suppression ; chaque bascule est notée dans la timeline. | P0 |
| F4.5 | **Aperçu en direct** de la composition dans l'app, fluide (≥ 24 i/s) sans dégrader l'enregistrement. | P0 |
| F4.6 | **Compte à rebours** (3 s), **pause / reprise**, arrêt, chrono, vumètre. | P0 |
| F4.7 | **Raccourcis globaux** : démarrer/arrêter, pause, changer de mise en page (1–6) pendant la prise. Chaque changement est noté dans la timeline. | P0 (démarrer/arrêter) · P1 (mise en page) |
| F4.8 | **Pistes séparées** par prise : `camera.h264/mp4` (flux iPhone copié tel quel), `ecran.mp4`, `micro.wav`, `systeme.wav` (optionnel), `souris.jsonl` (positions + clics), `timeline.json` (mises en page, zooms, marqueurs). | P0 |
| F4.9 | **Synchronisation** : toutes les pistes sont horodatées sur une horloge commune ; un **clap de calibration** (une fois) mesure le décalage iPhone ↔ PC et le corrige au rendu. Objectif : décalage son/image < 1 image (33 ms). | P0 |
| F4.10 | **Espace disque** : estimation affichée avant la prise, alerte sous 5 Go libres, arrêt propre sous 1 Go. | P0 |
| F4.11 | L'enregistrement continue si l'iPhone décroche brièvement (images d'attente insérées, reprise auto). | P1 |
| F4.12 | La fenêtre de Connector peut être **exclue de la capture** (pour ne pas se filmer en train de régler l'app). | P1 |

### F4b — Prompteur

| ID | Exigence | Prio |
|---|---|---|
| F4b.1 | **Prompteur** : coller ou écrire son texte, défilement automatique à vitesse réglable, taille du texte, miroir horizontal optionnel. | P0 |
| F4b.2 | Affiché dans une petite fenêtre toujours au premier plan, placée près de la caméra, **exclue de la capture** d'écran (`WDA_EXCLUDEFROMCAPTURE`). | P0 |
| F4b.3 | Démarre avec l'enregistrement ; pause / reprise / vitesse au clavier ; plusieurs textes mémorisés. | P1 |

### F5 — Zoom au clic et curseur

| ID | Exigence | Prio |
|---|---|---|
| F5.1 | Pendant l'enregistrement, le déclencheur crée un **zoom** centré sur le curseur. Déclencheur par défaut **Ctrl + clic droit**, configurable (ex. touche Inser, Alt). Le clic droit seul ne déclenche jamais de zoom. | P0 |
| F5.2 | Le zoom est **animé en douceur** (entrée ~400 ms, courbe amortie), facteur par défaut ×1,8 (réglable ×1,25 à ×3). | P0 |
| F5.3 | Pendant un zoom, la vue **suit le curseur** avec lissage ; second déclenchement ou délai d'inactivité (réglable, défaut 4 s) → dézoom. | P0 |
| F5.4 | Les zooms sont stockés dans la timeline (début, fin, centre, facteur) et appliqués **au rendu** → modifiables ou supprimables après coup. | P0 |
| F5.5 | **Curseur lissé** : le curseur est capturé à part et redessiné avec un mouvement adouci et une taille réglable. | P1 |
| F5.6 | Mise en valeur des clics (onde discrète). | P2 |
| F5.7 | Zoom automatique suggéré sur les zones de clics (sans déclencheur). | P2 |

### F6 — Enregistrements et post-production légère

| ID | Exigence | Prio |
|---|---|---|
| F6.1 | **Bibliothèque** des prises : vignette, date, durée, taille, état (brut / rendu). Ouvrir le dossier, supprimer (corbeille Windows). | P0 |
| F6.2 | **Éditeur léger** : lecture avec la composition appliquée, changement de mise en page sur toute la durée ou par segment, changement de format. | P0 |
| F6.3 | Édition des **zooms** sur une bande de timeline : déplacer, raccourcir, supprimer, ajouter. | P1 |
| F6.4 | **Coupe** début / fin ; suppression de segments. | P0 (début/fin) · P1 (segments) |
| F6.5 | Dossier de stockage configurable (défaut `Vidéos\Connector`). | P0 |

### F7 — Rendu / export

| ID | Exigence | Prio |
|---|---|---|
| F7.1 | Export **MP4 H.264 + AAC** via FFmpeg avec encodage matériel Quick Sync, repli logiciel `libx264` si indisponible. | P0 |
| F7.2 | Préréglages : YouTube 1080p 16:9 · Shorts/TikTok/Reels 1080×1920 · LinkedIn 1080×1080 ; 30 ou 60 i/s ; qualité Standard / Haute. | P0 |
| F7.3 | Plusieurs formats exportables d'une même prise (ex. 16:9 + 9:16). | P1 |
| F7.4 | File de rendu avec progression, temps restant, annulation ; le PC reste utilisable (priorité basse). | P0 |
| F7.5 | FFmpeg téléchargé à la première utilisation (avec accord), vérifié (somme SHA-256) et stocké dans le dossier de l'app. | P0 |
| F7.6 | Export des **pistes brutes** pour un logiciel de montage externe. | P1 |
| F7.7 | Normalisation du volume à l'export (−14 LUFS, standard YouTube). | P1 |

### F8 — Préférences

| ID | Exigence | Prio |
|---|---|---|
| F8.1 | Thème : **suivre Windows** (défaut) / clair / sombre. | P0 |
| F8.2 | Raccourcis clavier personnalisables, détection des conflits. | P1 |
| F8.3 | Dossier d'enregistrement, port réseau, lancement au démarrage. | P0 |
| F8.4 | Réinitialiser l'appairage (nouveau certificat, nouveau jeton). | P1 |
| F8.5 | Journal de diagnostic consultable (latence, erreurs) pour le débogage. | P1 |

### F9 — Fonctions bonus (après la v1)

| ID | Exigence | Prio |
|---|---|---|

| F9.2 | **Flou / remplacement d'arrière-plan** de la caméra, calculé au rendu (modèle de segmentation léger). | P2 |
| F9.3 | **Sous-titres automatiques** au rendu (whisper.cpp, hors ligne, français), incrustés ou en fichier `.srt`. | P2 |
| F9.4 | **Connexion USB** de l'iPhone (via le service Apple Mobile Device) quand le Wi-Fi est mauvais. | P2 |
| F9.5 | **App iPhone native** (contrôle complet de la caméra, écran éteint) — nécessite un Mac (local ou cloud). | P2 |

## 7. Exigences non fonctionnelles

| ID | Exigence | Cible |
|---|---|---|
| NF1 | Latence caméra (photon → image dans l'app d'appel) | < 150 ms (visé ~100 ms) |
| NF2 | Stabilité d'image en mode Webcam | < 1 % d'images perdues sur 30 min en 5 GHz |
| NF3 | RAM | < 150 Mo (Webcam) · < 400 Mo (Studio en enregistrement) |
| NF4 | CPU (i5-8250U) | < 10 % (Webcam) · < 35 % (Studio en enregistrement) |
| NF5 | Taille installée | ~15 Mo (hors FFmpeg ~80 Mo, téléchargé à la demande) |
| NF6 | Démarrage | Fenêtre affichée < 1,5 s ; reconnexion iPhone < 3 s |
| NF7 | Synchronisation son/image au rendu | < 33 ms |
| NF8 | Robustesse | Aucune perte d'enregistrement si l'app plante : pistes écrites en continu, récupérables |
| NF9 | Hors ligne | Fonctionne sans Internet (sauf téléchargement de FFmpeg) |
| NF10 | Langue | Interface en français, tutoiement |
| NF11 | Accessibilité de base | Contrastes AA, navigation clavier, tailles respectées (`brand.md`) |

## 8. Interface (résumé)

Référence complète : [`brand.md`](brand.md) et la maquette `docs/brand/index.html`.

- Logo **« La Bulle »**, couleurs noir / blanc / bleu WANE `#0052FF`, rouge réservé à l'enregistrement, police **Inter** (+ JetBrains Mono pour les chronos), thème qui suit Windows.
- Fenêtre : barre de titre personnalisée (boutons Windows à droite), barre latérale Mica (Webcam · Studio · Enregistrements · Audio · Préférences), carte d'état iPhone en bas.
- Écrans : **Accueil / premier lancement** (assistant), **Connecter un iPhone** (QR + étapes + installation du certificat), **Webcam**, **Studio**, **Enregistrements** (bibliothèque), **Éditeur** (post-production légère + export), **Audio**, **Préférences**, **Menu de la barre des tâches**, **page iPhone** (même identité, version mobile).
- États à concevoir pour chaque écran : vide, chargement, connecté, erreur.

## 9. Sécurité minimale (usage personnel)

Pas de chantier sécurité en v1, seulement le strict nécessaire pour ne pas exposer la caméra sur le Wi-Fi :
- Serveur à l'écoute sur le réseau **privé** uniquement ; règle de pare-feu limitée au profil Privé.
- **Jeton d'appairage** dans le QR code ; un appareil sans jeton est refusé.
- TLS obligatoire (imposé de toute façon par Safari pour la caméra).
- Aucune donnée ne quitte le PC.

## 9b. Qualité d'image — décisions (revue n°3, 19 nov. 2026)

- **Mode « qualité maximale » en direct : abandonné.** Testé (capture 4K + encodage orienté qualité) : latence beaucoup trop forte. Le direct reste en mode équilibré, faible latence.
- **Master iPhone (F4.16) abandonné après test réel** (revue n°4) : Safari ne tient pas un second encodage + l'envoi (chauffe, 10 min de finalisation, images noires). Le PC enregistre le flux reçu sans ré-encodage ; débit relevé pendant la prise. Piste suivante pour la qualité : câble USB (débit stable plus élevé) puis app iPhone native.
- **Raccourcis du Studio (revue n°4)** : Ctrl+K = zoom à la position de la souris sur tout l'écran, Ctrl+1…9 = scènes, Ctrl+Maj+R = arrêt ; raccourcis système actifs uniquement pendant une prise.
- **Vidéo « brute » / Log** (type Blackmagic Camera) : impossible depuis Safari (pas d'accès aux réglages de traitement d'image), et l'iPhone 13 ne gère pas Apple Log. Ce sera possible en partie avec une app iPhone native (F9.5 : moins d'accentuation et de réduction de bruit). En attendant : master à haut débit + LUT.
- **Stabilisation et HDR** de l'appli Appareil photo : non disponibles via Safari.

## 10. Risques

| # | Risque | Impact | Parade |
|---|---|---|---|
| R1 | Une app d'appel ne voit pas la caméra virtuelle Media Foundation | Élevé | Preuve technique en Phase 0 ; repli DirectShow |
| R2 | Limites de Safari (veille, résolution, réglages caméra) | Moyen | Wake Lock, réglages prudents ; app native en F9.5 |
| R3 | Wi-Fi 2,4 GHz ou saturé → saccades | Moyen | Débit adaptatif, abandon des images en retard, point d'accès PC, USB (F9.4) |
| R4 | CPU modeste → aperçu Studio + enregistrement trop lourds | Moyen | Tout le flux vidéo sur GPU (Quick Sync, D3D11), aperçu à résolution réduite |
| R5 | Débogage de la DLL chargée par le service Frame Server | Moyen | Journal dédié, tests avec mire avant d'y brancher le flux réel |
| R6 | Dérive du périmètre | Moyen | Respect de l'ordre des phases de `TODO.md`, P2 après la v1 |

## 11. Critères d'acceptation de la v1

1. Je scanne le QR code une fois ; ensuite, ouvrir la page sur l'iPhone suffit pour que la webcam soit active en < 3 s.
2. Dans Meet, Teams, Zoom et Discord, je sélectionne « Connector Camera » et mon interlocuteur me voit net, sans décalage gênant, pendant un appel de 30 min.
3. Si je coupe le Wi-Fi de l'iPhone, l'appel affiche l'image d'attente puis reprend seul.
4. Dans le Studio, j'enregistre 10 min « écran + moi en bulle » avec 5 zooms au Ctrl + clic droit, avec le micro sans fil à un bon niveau.
5. Après coup, je passe la mise en page en « Toi en grand » pour la conclusion, je supprime un zoom, et j'exporte en 16:9 et en 9:16.
6. Le son et l'image sont synchronisés dans les exports ; le rendu de 10 min prend moins de 15 min.
7. L'app reste sous les cibles de RAM / CPU de §7 pendant tout ce scénario.

## 12. Ouverture future : intégration de Claude

> Sujet **totalement séparé**, à développer **plus tard**, une fois la v1 validée. Rien n'est à construire maintenant ; on garde simplement l'architecture ouverte.

Pistes envisagées (à cadrer dans un PRD dédié) :
- Générer titre, description, chapitres et tags à partir de la transcription d'une vidéo.
- Rédiger ou reformuler le texte du **prompteur** à partir d'un plan.
- Suggérer les **zooms**, les changements de mise en page et les coupes (silences, hésitations).
- Produire les déclinaisons courtes (Shorts / Reels) d'une vidéo longue.
- Assistant dans l'app pour piloter Connector en langage naturel.

**Ce que la v1 prépare dès maintenant (sans coût) :**
- Les données de chaque prise sont en **formats ouverts et lisibles** (`timeline.json`, `souris.jsonl`, pistes séparées) → une IA pourra les lire et les modifier.
- Le cœur Rust expose ses actions sous forme de **commandes nommées** (démarrer, changer de mise en page, ajouter un zoom, exporter…) → elles pourront plus tard être exposées comme outils à Claude.
- Aucune clé d'API, aucun appel réseau vers Claude dans la v1.
