# Connector — TODO

> Découpage de [`PRD.md`](PRD.md) en phases. Les identifiants entre crochets (ex. `[F2.1]`) renvoient aux exigences du PRD.
> Légende : `[ ]` à faire · `[x]` fait · `[~]` en cours · ⛳ = point de validation par toi avant de passer à la suite.

## État au 19 nov. 2026 (fin de la passe « tout finir »)

| Domaine | État |
|---|---|
| Connexion iPhone (serveur intégré Rust, HTTPS, certificat ré-signé, QR à la vraie IP) | ✅ |
| Webcam « Connector Camera » alimentée par l'iPhone (décodage Rust + mémoire partagée + DLL, image d'attente, CPU seulement si utilisée) | ✅ codé et testé automatiquement — à valider en appel réel |
| Audio réel (micros, niveau, gain, AGC, bruit, test) + micro de l'iPhone dans le Studio | ✅ — iPhone à valider en réel |
| Studio réel (caméra sans ré-encodage, écran H.264, scènes, zooms Ctrl+W, raccourcis système, disque, masquage de Connector, prompteur en fenêtre) | ✅ — à valider en réel |
| Éditeur (vraies prises, scènes rejouées, tête de lecture, zooms, coupes, LUT) | ✅ |
| Export MP4 réel (composition, transitions, zooms, LUT, son normalisé, 16:9 / 9:16 / 1:1, encodeur matériel) | ✅ testé sur une vraie prise |
| Préférences réelles (dossier, lancement avec Windows, journal) | ✅ |
| Installeur (caméra virtuelle + pare-feu, désinstallation propre) | ✅ |
| Tests automatiques Rust (7) | ✅ |
| Reste « plus tard » (PRD P2 / dépend d'un matériel ou d'une app native) | Cadrage centré (suivi du visage), LUT appliquée à la webcam en direct, câble USB, app iPhone native, curseur redessiné/lissé, sous-titres, flou d'arrière-plan |

## Vue d'ensemble

| Phase | Contenu | Livrable |
|---|---|---|
| 0 | Mise en place + 2 preuves techniques | Projet qui compile, risques majeurs levés |
| 1 | **Interface complète** (données simulées) | App navigable à tester et valider ⛳ |
| 2 | Connexion iPhone | Flux vidéo iPhone → PC |
| 3 | Mode Webcam | « Connector Camera » dans les appels ⛳ |
| 4 | Audio | Choix du micro, niveau, test |
| 5 | Studio : enregistrement | Prises en pistes séparées |
| 6 | Zoom au clic et curseur | Zooms enregistrés dans la timeline |
| 7 | Bibliothèque, éditeur et rendu | Exports MP4 16:9 / 9:16 / 1:1 ⛳ |
| 8 | Tests | Scénarios d'acceptation validés ⛳ |
| 9 | Livraison | Installeur, v1.0 |
| 10 | Bonus (après v1) | Flou, sous-titres, USB… |

---

## Phase 0 — Mise en place et preuves techniques

> Courte mais importante : on vérifie tout de suite les deux points qui pourraient remettre l'architecture en cause (R1, R2), pour ne pas construire l'interface sur une hypothèse fausse.

### 0.1 Environnement
- [x] Installer Rust (`rustup`, toolchain MSVC stable)
- [x] Installer Visual Studio Build Tools (C++ desktop + SDK Windows 11) et CMake
- [x] Vérifier WebView2 (présent sur Windows 11)
- [x] `git init` du projet + `.gitignore` (build, pistes vidéo, `node_modules`, `target`)

### 0.2 Squelette du dépôt
- [x] Créer `app/` : Tauri 2 + Svelte 5 + TypeScript + Vite
- [x] Créer `phone/` : page web minimale (servie par l'app plus tard)
- [x] Créer `vcam/` : projet CMake C++ de la DLL caméra virtuelle
- [x] Scripts de lancement (`npm run dev`, build vcam) + `.claude/launch.json` à jour

### 0.3 Preuve A — caméra virtuelle `[F2.1]` `[R1]`
- [x] DLL basée sur l'exemple Microsoft `VirtualCamera` qui diffuse une **mire animée**
- [x] Enregistrement de la caméra (`MFCreateVirtualCamera`) depuis un petit exécutable de test
- [x] Vérifier qu'elle apparaît dans : appli Caméra Windows, Meet (Chrome/Edge), Teams, Zoom, Discord (✔ MF, DirectShow, Meet, Teams ; Zoom/Discord à confirmer)
- [x] Noter les résultats dans `docs/preuves.md` (et le repli DirectShow si une app ne la voit pas)

### 0.4 Preuve B — iPhone → PC `[F2.2]` `[R2]`
- [x] Page iPhone : `getUserMedia` caméra arrière 1080p30 + `VideoEncoder` H.264 temps réel
- [x] Certificat HTTPS local de test installé sur l'iPhone
- [x] Réception des paquets sur le PC (WebSocket), décodage, affichage
- [x] **Mesure de latence** (chrono affiché à l'écran filmé par l'iPhone) + débit + images perdues
- [x] Vérifier la bande Wi-Fi (2,4 / 5 GHz) et noter les résultats dans `docs/preuves.md`

⛳ **Validation :** les deux preuves passent (ou un plan B est choisi ensemble).

---

## Phase 1 — Interface complète (données simulées)

> Toute l'interface, fidèle à [`brand.md`](brand.md), branchée sur des **données simulées** (faux iPhone, faux vumètre, fausses prises). Tu la testes et la valides avant qu'on écrive la logique.

### 1.1 Fondations
- [x] Jetons de design (`brand.md` §4) en variables CSS, thèmes clair / sombre, **suivi du thème Windows** `[F8.1]`
- [x] Polices Inter + JetBrains Mono embarquées
- [x] Icône de l'app « La Bulle » (`.ico` multi-tailles 16 → 256, tray, favicon page iPhone)
- [x] Fenêtre sans cadre : barre de titre personnalisée, boutons Windows, déplacement, matière Mica
- [x] Navigation : barre latérale (Webcam, Studio, Enregistrements, Audio, Préférences) + carte d'état iPhone
- [x] Couche « simulation » : faux services (iPhone, audio, enregistrement) derrière la même interface que les vrais

### 1.2 Bibliothèque de composants
- [x] Boutons (principal, secondaire, simple), contrôle segmenté, interrupteur, curseur
- [x] Liste déroulante, boutons radio, groupe de réglages, pastille de statut, touche de raccourci
- [x] Bouton d'enregistrement, vumètre (compact + large), chrono
- [x] Toasts / bannières d'erreur, boîtes de dialogue de confirmation, états vides
- [x] Page de démonstration des composants (pour la revue)

### 1.3 Écrans
- [x] **Premier lancement** : assistant (bienvenue → certificat → connexion iPhone → test caméra) `[F1.2]`
- [x] **Connecter un iPhone** : QR code, 3 étapes, aide installation du profil, états (attente, connecté, erreur réseau) `[F1.1]` `[F1.9]`
- [x] **Webcam** : aperçu, pastilles (caméra, résolution, latence), objectif 1× / 0,5×, résolution, miroir, recadrage, démarrage auto `[F2.4]` `[F2.7]`
- [x] **Studio** : aperçu composé, format 16:9 / 9:16 / 1:1, 6 mises en page, sources (écran, caméra, micro), zoom au clic, curseur lissé, barre d'enregistrement, compte à rebours, pause `[F4.1–F4.7]`
- [x] **Studio — réglage de mise en page** : taille, position, forme, marges, ombre, fond, modèles `[F4.4]`
- [x] **Enregistrements** : grille / liste des prises, vignettes, actions `[F6.1]`
- [x] **Éditeur** : lecteur, bande de timeline (mises en page, zooms), coupe début/fin, panneau d'export `[F6.2–F6.4]` `[F7.2]`
- [x] **File de rendu** : progression, temps restant, annulation `[F7.4]`
- [x] **Audio** : sources, vumètre large, gain, niveau automatique, réduction du bruit, test 5 s `[F3.1–F3.6]`
- [x] **Préférences** : thème, raccourcis, dossier, port, démarrage, réinitialiser l'appairage, journal `[F8]`
- [x] **Menu de la barre des tâches** `[F2.6]`
- [x] **Page iPhone** : écran de connexion, « Connecté », mode sombre/économie, erreurs (caméra refusée, PC introuvable) `[F1.7]`

### 1.4 Finitions
- [x] Animations (120–200 ms), focus clavier, contrastes AA `[NF11]`
- [x] Tous les textes en français, tutoiement, messages d'erreur actionnables (`brand.md` §8)
- [ ] Vérification aux tailles de fenêtre minimale / maximale et à 100 % / 125 % / 150 % d'échelle Windows

### 1.5 Retours de revue n°1 (19 nov. 2026)
- [x] Aperçu réel de l'iPhone dans l'écran Webcam (branché sur le relais de la Phase 0) `[F2.4c]`
- [x] Miroir automatique : aperçu en miroir pour la caméra avant uniquement, sortie jamais en miroir, jamais d'étirement `[F2.4b]`
- [x] Fonds : couleurs dont blanc + image importée, marges appliquées à toutes les mises en page `[F4.4c]`
- [x] Bulle déplaçable à la souris (aimantation) + « Inverser » les côtés `[F4.4b]`
- [x] Scènes façon OBS : barre de scènes, bascule clic / raccourci, renommer, ajouter, supprimer `[F4.13]`
- [x] Prompteur : éditeur de texte, vitesse, taille, aperçu flottant `[F4b.1]`
- [x] Cadrage centré qui suit le visage (interface + simulation) `[F2.10]`

### 1.6 Retours de revue n°2 (19 nov. 2026)
- [x] iPhone : l'encodeur suit l'orientation réelle (plus d'image écrasée/tournée), rotation/retournement des images appliqués avant l'encodage
- [x] iPhone : zoom continu 0,5× → 3× (natif via caméra « Dual Wide » si Safari le permet, sinon objectif + recadrage PC), caméra avant/arrière
- [x] iPhone : aperçu en miroir pour la caméra avant (comme l'appli Appareil photo), affiché dans son vrai format
- [x] Qualité : débit 12 Mb/s en 1080p (VBR), résolution réelle affichée
- [x] PC : iPhone vertical affiché en entier avec fond flou (« En entier ») ou rempli (« Remplir »)
- [x] Statut « connecté » instantané et en vert
- [x] Studio : seule la colonne de réglages défile
- [ ] Session de test avec l'iPhone : orientation, zoom, qualité, latence mesurées
- [ ] Connexion par câble USB (partage de connexion USB de l'iPhone) — nécessite le pilote « Appareils Apple »

### 1.7 Retours de revue n°3 (19 nov. 2026)
- [x] Orientation validée par Ridwane : avant et arrière, verticale et les deux horizontales, zooms 0,5 → 3
- [x] Mode « qualité maximale » en direct retiré (latence trop forte)
- [x] Cadrage centré marqué « Bientôt » (le vrai suivi arrive en Phase 3)
- [x] ~~Master iPhone~~ testé puis abandonné (revue n°4) → le PC écrit le flux H.264 de l'iPhone sans ré-encodage, débit relevé pendant la prise `[F4.16]`
- [x] Page iPhone : « Arrêter » coupe tout, bouton « Déconnecter », arrêt automatique quand Safari passe en arrière-plan
- [x] Raccourcis système pendant la prise : Ctrl+K zoom à la souris, Ctrl+1…9 scènes, Ctrl+Maj+R arrêt
- [x] Éditeur : chaque passage rejoue les réglages de sa scène (inversion, bulle placée à la main, fond)
- [~] Studio réel : capture de l'écran et du micro du PC, enregistrées en pistes séparées `[F4.8]` — codé, test réel à faire
- [~] Bibliothèque et éditeur branchés sur les vraies prises `[F6.1]` `[F6.2]` — codé, test réel à faire
- [~] LUT : import `.cube`, préréglages, intensité, aperçu en direct (Studio + Webcam) `[F4.17]` `[F2.11]` — codé, test réel à faire

### 1.8 Retours de revue n°5 (19 nov. 2026) — vers une app installable
- [x] Cause de la panne iPhone : le relais Node plantait en supprimant une prise ouverte → **serveur intégré à l'app en Rust** (HTTPS iPhone, API des prises, page du certificat), aucune erreur ne l'arrête `[Phase 2]`
- [x] Certificat serveur ré-signé au démarrage avec les IP actuelles (même autorité : pas de réinstallation sur l'iPhone)
- [x] QR code avec la vraie adresse IP du PC
- [x] Zoom : Ctrl+W (raccourci système pendant la prise) ou ajout des zooms au montage
- [x] Éditeur : tête de lecture rouge déplaçable à la souris
- [x] Studio : scènes réordonnables par glisser-déposer
- [x] Audio réel : vrais micros, vrai niveau (zéro si micro coupé/débranché), gain, niveau auto, réduction du bruit, test 5 s avec réécoute ; le Studio enregistre ce micro traité
- [x] Écran enregistré en H.264 MP4 à 16 Mb/s (VP9 en secours) ; journal de diagnostic (Préférences → Journal + connector.log)
- [x] Construire l'installeur et installer Connector (fin du localhost)
- [x] Caméra virtuelle alimentée par l'iPhone `[Phase 3]`
- [x] Export MP4 final (moteur WebCodecs intégré, sans FFmpeg) `[Phase 7]`

### 1.9 Retours de revues n°6 et n°7 (19 nov. 2026) — vitesse, logo, mises à jour
- [x] Optimisation : décodage iPhone seulement quand une image est affichée, vignettes fixes (thumb.jpg), vidéos libérées en quittant un écran, capture d'écran arrêtée hors Studio
- [x] Tête de lecture fluide (une seule recherche à la fois), scènes glissables à la souris et renommables
- [x] Style des cadres Plat / Ombre / **Relief** (dégradé léger + ombre douce, façon Apple), logo incrusté
- [x] **Logo déplaçable librement** à la souris (aimanté aux marges et au centre), molette = taille, réglable aussi dans l'éditeur
- [x] **Montage rapide** : l'écran était un WebM VP9 sans durée ni index (WebView2 ne sait pas faire de MP4 avec MediaRecorder) → écran en **H.264 matériel (Quick Sync) MP4, 1 image clé / s**, micro en AAC MP4. Recherche dans la vidéo : ~30 ms au lieu de ~350 ms. Anciennes prises réparées (index ajouté, sans ré-encodage)
- [x] Plus de bandes noires autour de l'écran (cadre ajusté à la forme de l'écran, Bulle et Écran seul)
- [x] Le montage (titre, coupes, zooms, début/fin, logo) est enregistré tout seul dans take.json
- [x] **Mises à jour** : bandeau « Connector x.y est disponible → Mettre à jour » (vérifié au démarrage et toutes les 30 min, Préférences → Mises à jour) ; `npm run publier` dépose la version dans `Installeur/` ; installeur passif qui relance l'app ; DLL caméra écartée si elle est encore chargée
- [ ] Signature du code (reportée)

⛳ **Validation :** tu testes l'app simulée, tu fais tes retours, on corrige jusqu'à ton feu vert.

---

## Phase 2 — Connexion iPhone (logique)

- [ ] Cœur Rust : serveur HTTPS + WebSocket (port configurable) `[F1.1]`
- [ ] Génération de l'autorité de certification locale + certificat pour l'IP du PC, export du profil iOS (`.mobileconfig`) `[F1.2]`
- [ ] Jeton d'appairage dans le QR code, refus des appareils inconnus (§9 du PRD)
- [ ] Règle de pare-feu (profil Privé) au premier lancement `[F1.8]`
- [ ] Page iPhone : capture, encodage WebCodecs, envoi binaire horodaté, Wake Lock, batterie `[F1.3]` `[F1.7]`
- [ ] PWA : manifeste, icône, mémorisation du PC connu `[F1.4]`
- [ ] Protocole : messages de contrôle (changer d'objectif, de résolution, demander une image clé), ping de latence
- [ ] Reconnexion automatique des deux côtés, gestion de changement d'IP `[F1.5]`
- [ ] Débit adaptatif + abandon des images en retard jusqu'à la prochaine image clé `[R3]`
- [ ] Statistiques de lien remontées à l'interface `[F1.6]`
- [ ] Détection réseau isolé / public + message `[F1.9]`
- [ ] Brancher l'écran « Connecter un iPhone » et la carte d'état sur les vraies données

---

## Phase 3 — Mode Webcam (logique)

- [ ] Décodage H.264 matériel (Media Foundation, Quick Sync) → images NV12
- [ ] Mémoire partagée app → DLL (anneau de 3 images + événement), format et horodatage
- [ ] DLL caméra virtuelle : lecture de la mémoire partagée, formats 1080p / 720p, 30 i/s `[F2.1]` `[F2.2]`
- [ ] Image d'attente quand l'iPhone est absent `[F2.3]`
- [ ] Recadrage / zoom numérique / rotation appliqués côté PC (GPU) `[F2.4]`
- [ ] Miroir sur l'aperçu local uniquement `[F2.4]`
- [ ] Plusieurs apps simultanées sur la caméra `[F2.9]`
- [ ] Cadrage centré : détection de visage (Windows `FaceDetector`) + recadrage lissé côté GPU `[F2.10]`
- [ ] Enregistrement / désenregistrement de la caméra virtuelle (installation, désinstallation)
- [ ] Barre des tâches : icône, menu, fermeture de fenêtre ≠ arrêt `[F2.6]`
- [ ] Lancement au démarrage de Windows `[F2.7]`
- [ ] Brancher l'écran Webcam sur les vraies données

⛳ **Validation :** tu fais un vrai appel avec « Connector Camera ».

---

## Phase 4 — Audio (logique)

- [ ] Énumération des micros WASAPI + micro iPhone, détection branchement / débranchement `[F3.1]`
- [ ] Transport du micro iPhone avec la vidéo, même horloge `[F3.9]`
- [ ] Chaîne de traitement : gain → réduction du bruit (RNNoise) → AGC / compresseur → limiteur `[F3.3–F3.5]`
- [ ] Vumètre (crête + RMS) envoyé à l'interface à ~30 Hz `[F3.2]`
- [ ] Gain mémorisé par périphérique `[F3.3]`
- [ ] Test 5 s + réécoute `[F3.6]`
- [ ] Capture du son système (loopback) en piste séparée `[F3.7]`
- [ ] Brancher l'écran Audio sur les vraies données

---

## Phase 5 — Studio : enregistrement (logique)

- [ ] Capture d'écran Windows.Graphics.Capture : écran, puis fenêtre et zone, multi-écrans `[F4.1]`
- [ ] Exclusion de la fenêtre Connector de la capture `[F4.12]`
- [ ] Horloge commune + horodatage de toutes les sources `[F4.9]`
- [ ] Écriture des pistes : flux caméra copié (sans ré-encodage), écran H.264 Quick Sync, WAV micro / système `[F4.8]`
- [ ] Écriture continue et récupérable après plantage `[NF8]`
- [ ] Moteur de composition GPU (D3D11) pour l'aperçu en direct, à résolution réduite `[F4.5]` `[R4]`
- [ ] Mises en page prédéfinies × formats (16:9, 9:16, 1:1) `[F4.2]` `[F4.3]`
- [ ] Réglages de mise en page + modèles sauvegardés `[F4.4]`
- [ ] Compte à rebours, pause / reprise, arrêt `[F4.6]`
- [ ] Raccourcis globaux + changement de mise en page en cours de prise → `timeline.json` `[F4.7]`
- [ ] Clap de calibration iPhone ↔ PC `[F4.9]`
- [ ] Estimation et surveillance de l'espace disque `[F4.10]`
- [ ] Tolérance aux décrochages de l'iPhone pendant la prise `[F4.11]`
- [ ] Scènes : moteur de bascule + transitions, journalisées dans la timeline `[F4.13]`
- [ ] Prompteur : fenêtre toujours au premier plan exclue de la capture `[F4b.2]`
- [ ] Brancher l'écran Studio sur les vraies données

---

## Phase 6 — Zoom au clic et curseur (logique)

- [ ] Hook souris bas niveau + enregistrement `souris.jsonl` (positions, clics)
- [ ] Déclencheur Ctrl + clic droit (sans ouvrir de menu contextuel) + déclencheur configurable `[F5.1]`
- [ ] Création des segments de zoom dans la timeline (début, fin, centre, facteur) `[F5.4]`
- [ ] Calcul de la caméra virtuelle de zoom : animation amortie, suivi lissé du curseur, dézoom auto `[F5.2]` `[F5.3]`
- [ ] Aperçu du zoom en direct dans le Studio
- [ ] Capture d'écran sans curseur + curseur redessiné et lissé `[F5.5]`

---

## Phase 7 — Bibliothèque, éditeur et rendu (logique)

- [ ] Indexation des prises, vignettes, tailles, suppression vers la corbeille `[F6.1]`
- [ ] Dossier de stockage configurable `[F6.5]`
- [ ] Lecteur de l'éditeur avec composition appliquée (même moteur que l'aperçu) `[F6.2]`
- [ ] Modification des mises en page par segment, changement de format `[F6.2]`
- [ ] Édition des zooms sur la timeline `[F6.3]`
- [ ] Coupe début / fin, puis suppression de segments `[F6.4]`
- [ ] Téléchargement de FFmpeg (avec accord) + vérification SHA-256 `[F7.5]`
- [ ] Traduction timeline → graphe de filtres FFmpeg (mises en page, zooms, coupes, synchro) `[F7.1]`
- [ ] Encodage `h264_qsv` + repli `libx264`, préréglages par format `[F7.1]` `[F7.2]`
- [ ] Normalisation −14 LUFS `[F7.7]`
- [ ] Multi-formats depuis une prise `[F7.3]`
- [ ] File de rendu basse priorité, progression, annulation `[F7.4]`
- [ ] Export des pistes brutes `[F7.6]`
- [ ] Brancher les écrans Enregistrements, Éditeur et File de rendu sur les vraies données

⛳ **Validation :** tu enregistres et exportes une vraie vidéo.

---

## Phase 8 — Tests

### 8.1 Tests automatiques
- [ ] Tests unitaires Rust : protocole, horloge et synchro, timeline, traduction vers FFmpeg, traitement audio
- [ ] Tests de l'interface (composants et écrans clés)
- [ ] Test de bout en bout du rendu : prise de référence → export → vérification durée, résolution, synchro

### 8.2 Mesures (cibles `PRD.md` §7)
- [ ] Latence de bout en bout (méthode du chrono filmé) `[NF1]`
- [ ] Images perdues sur 30 min `[NF2]`
- [ ] RAM et CPU en Webcam et en Studio `[NF3]` `[NF4]`
- [ ] Temps de démarrage et de reconnexion `[NF6]`
- [ ] Décalage son / image dans les exports `[NF7]`
- [ ] Durée de rendu de 10 min de vidéo

### 8.3 Scénarios réels
- [ ] Appels de 30 min dans Meet, Teams, Zoom, Discord
- [ ] Coupure Wi-Fi / verrouillage de l'iPhone / mise en veille du PC pendant un appel et pendant une prise
- [ ] Plantage simulé pendant une prise → récupération des pistes `[NF8]`
- [ ] Disque presque plein
- [ ] Les 7 critères d'acceptation de `PRD.md` §11

⛳ **Validation :** tous les critères d'acceptation passent.

---

## Phase 9 — Livraison

- [ ] Build de production Tauri (taille ≤ ~15 Mo) `[NF5]`
- [ ] Installeur (NSIS ou MSI) : installation de l'app, enregistrement de la DLL caméra (une fois, en admin), règle de pare-feu, raccourcis
- [ ] Désinstallation propre (caméra, pare-feu, démarrage auto)
- [ ] Icônes finales, nom et version dans Windows
- [ ] Guide de démarrage court (`docs/guide.md`) : premier appairage, certificat iPhone, conseils Wi-Fi
- [ ] Version **v1.0** taguée dans Git

---

## Phase 10 — Bonus (après la v1)

- [ ] Flou / remplacement d'arrière-plan au rendu `[F9.2]`
- [ ] Sous-titres automatiques (whisper.cpp) `[F9.3]`
- [ ] Mise en valeur des clics, zoom automatique suggéré `[F5.6]` `[F5.7]`
- [ ] Micro traité vers câble audio virtuel pour les appels `[F3.8]`
- [ ] Réglages caméra avancés depuis le PC `[F2.5]`
- [ ] Connexion USB `[F9.4]`
- [ ] App iPhone native `[F9.5]`

---

## Plus tard — Intégration de Claude

Sujet séparé (voir `PRD.md` §12). Il sera cadré dans son propre PRD une fois la v1 validée. Rien à faire maintenant.
