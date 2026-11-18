# Phase 0 — Résultats des preuves techniques

> Ce document consigne ce qui a été vérifié avant de construire l'app (voir `TODO.md` §Phase 0).

## Environnement constaté (18 nov. 2026)

| Élément | Constat | Conséquence |
|---|---|---|
| Carte Wi-Fi | Intel Dual Band Wireless-AC 8265 | Compatible 5 GHz |
| Réseau actuel | **5 GHz**, canal 64, 802.11ac, 585 Mb/s, signal 75 % | Largement suffisant (besoin ~8 Mb/s) |
| IP du PC | 192.168.1.5 | Adresse servie à l'iPhone |
| Profil réseau Windows | **Public** | La future règle de pare-feu de l'app devra couvrir ce profil, ou proposer de passer le réseau en « Privé » |
| Pare-feu | `node.exe` autorisé en entrée (profil Public) | La preuve B fonctionne sans réglage |
| Outils | Git 2.52, Node 24, Python 3.14, OpenSSL 3.5 ; Build Tools / Rust / CMake en cours d'installation | — |

## Preuve A — Caméra virtuelle « Connector Camera »

**But :** vérifier qu'une source Media Foundation (`MFCreateVirtualCamera`) est vue par les logiciels d'appel.

Code : `vcam/` (DLL `ConnectorVCam.dll` qui diffuse une mire NV12 animée 1080p/720p à 30 i/s + outil `vcamctl.exe`).

Mise en route : `vcam\build.cmd` (compilation), `regsvr32 ConnectorVCam.dll` en admin (une fois), puis `vcamctl.exe` qui maintient la caméra tant qu'il tourne. Contrôle automatique : `vcamprobe.exe`.

**Test automatique (`vcamprobe`, 19 nov. 2026) :**
- Vue par **Media Foundation** : « Connector Camera (Caméra virtuelle Windows) » ✔
- Vue par **DirectShow** : « Connector Camera (Caméra virtuelle Windows) » ✔ (le pont DirectShow de Windows l'expose aussi → bon signe pour Zoom / Discord)
- Formats proposés : NV12 1920×1080 @30 et 1280×720 @30 ✔
- Lecture réelle : 89/90 images, **29,7 i/s** mesurés, image conforme (mire correcte) ✔

| Application | Voit la caméra ? | Image OK ? | Remarques |
|---|---|---|---|
| Media Foundation (test natif) | ✔ | ✔ | 29,7 i/s en 1080p |
| DirectShow (test natif) | ✔ | — | listée |
| Appli Caméra Windows | — | — | à tester par toi |
| Meet (Chrome / Edge) | ✔ | — | listée « Connector Camera (Caméra virtuelle Windows) » |
| Teams | ✔ | — | listée |
| Zoom | — | — | à tester par toi |
| Discord | — | — | à tester par toi |

**Verdict :** ✔ la brique la plus risquée (R1) fonctionne : vue par Media Foundation, DirectShow, Meet et Teams. Zoom / Discord / appli Caméra à confirmer quand l'occasion se présente (même mécanisme, risque faible).

## Preuve B — iPhone → PC

**But :** vérifier que Safari sur iPhone 13 encode en H.264 matériel (WebCodecs) et mesurer la latence réelle sur le Wi-Fi.

Code : `phone/` (page iPhone) + `tools/spike-relay/` (relais HTTPS/WebSocket + page de mesure `viewer.html`).

Test réel le 19 nov. 2026, iPhone 13 / iOS 27.2.1, Wi-Fi 5 GHz, caméra arrière 1×.

| Mesure | Résultat | Cible |
|---|---|---|
| Codec obtenu | **H.264 High (`avc1.640028`)**, WebCodecs, Annex B | H.264 matériel ✔ |
| Résolution / i/s | 1080×1920 (téléphone tenu vertical), **30 i/s** stables | 1080p / 30 ✔ |
| Débit | 11 à 15 Mb/s (Safari dépasse la consigne de 8 Mb/s) | ~8 Mb/s → à régler |
| Latence capture → affichage (hors capteur) | **médiane 48–59 ms, moyenne 59–60 ms, p95 80–128 ms** | < 100 ms ✔ |
| Dont décodage sur le PC | 2–3 ms | ✔ |
| Latence totale estimée (+ capteur et écran ≈ 40–60 ms) | ≈ 100–120 ms | < 150 ms ✔ |
| Erreurs décodeur / images perdues | 0 | < 1 % ✔ |
| Reconnexion automatique | ✔ l'iPhone s'est reconnecté seul après redémarrage du relais | ✔ |
| Installation du certificat | ✔ via profil `.mobileconfig` servi en HTTP (le lien HTTPS direct échouait à cause de l'avertissement Safari) | ✔ |

**Constats à reporter dans la suite :**
- **Orientation :** Safari envoie l'image dans l'orientation du téléphone (portrait si l'iPhone est tenu vertical). Mode Webcam → sortie toujours paysage 16:9 (recadrage ou invitation à tourner le téléphone) ; mode Studio 9:16 → le portrait est un atout.
- **Pics de latence ponctuels** (p95 jusqu'à 128 ms, ressentis par moments) : à lisser avec un débit plus bas et mieux régulé (`bitrateMode`), et un tampon de gigue minimal côté PC.
- **Débit** supérieur à la consigne : à plafonner (moins de charge Wi-Fi, moins de pics).
- **Profil iOS « Non signé »** : normal (voir ci-dessous), sans impact fonctionnel.

**Verdict :** ✔ l'architecture « page web Safari + WebCodecs + WebSocket » est validée. Pas besoin d'app iPhone native.

## Note — profil « Non signé »

iOS affiche « Vérifié » uniquement si le profil est signé par un certificat émis par une autorité qu'il reconnaît déjà (certificat de signature commercial / S/MIME). Un profil signé avec notre propre autorité resterait « Non vérifié ». Pour un usage personnel, aucun intérêt pratique : le profil fonctionne pareil. Si l'app est un jour partagée, on pourra signer le profil avec un certificat S/MIME au nom de Ridwane Ladany. Le profil affiche désormais « Ridwane Ladany » comme organisation.
