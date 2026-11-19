# Connector — Brand design

> Décisions validées le 18 nov. 2026 (source : `docs/brand/retours.json`, maquette : `docs/brand/index.html`).
> Ce fichier est la référence visuelle de l'app. Toute l'interface doit le respecter.

## 1. Décisions validées

| Sujet | Décision |
|---|---|
| Nom de l'app | **Connector** (on garde) |
| Logo | **Piste A · « La Bulle »** — un écran et toi en bulle |
| Police du nom | **Inter** (sobre, style Apple) |
| Thème par défaut | **Suivre Windows** (clair ou sombre selon le système) |
| Couleurs | Noir, blanc, et un seul accent : le **bleu WANE `#0052FF`** |
| Retour général | « C'est bon ». D'autres retours viendront une fois l'interface réelle visible. |

## 2. Principes (inspirés des Human Interface Guidelines d'Apple)

1. **Clarté** — une seule action principale (bouton bleu) visible par écran. Le reste en noir, blanc ou gris.
2. **Déférence** — le contenu (aperçu vidéo, écran) est la vedette. Pas de dégradés ni d'illustrations décoratives, bordures fines, beaucoup d'air.
3. **Profondeur** — la hiérarchie vient des matières (Mica de Windows 11 ≈ « vibrancy » macOS), des ombres douces et des niveaux de gris, pas de la couleur.

## 3. Logo

- Carré arrondi noir (rayon 23 % ≈ « squircle » Apple), même famille que le logo WANE.
- Un écran (contour blanc) + une bulle bleue `#0052FF` en bas à droite, détourée de noir, avec un point blanc au centre (l'objectif).
- Sur fond noir : ajouter un liseré `#3A3A42` de 1 px autour du carré pour qu'il reste visible.
- Tailles testées : 112, 48, 32, 16 px (barre des tâches) — lisible partout.
- Fichier source : [`assets/brand/logo.svg`](assets/brand/logo.svg)

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="23" fill="#000"/>
  <rect x="19" y="27" width="56" height="40" rx="7" fill="none" stroke="#fff" stroke-width="5.5"/>
  <circle cx="70" cy="66" r="16" fill="#000"/>
  <circle cx="70" cy="66" r="12" fill="#0052FF"/>
  <circle cx="70" cy="66" r="3.6" fill="#fff"/>
</svg>
```

Logotype : icône + « Connector » en **Inter SemiBold**, interlettrage −3,5 %.

## 4. Couleurs (jetons)

Les noms de jetons sont identiques dans les deux thèmes ; seules les valeurs changent.

### Accent et couleurs fonctionnelles

| Jeton | Valeur | Usage |
|---|---|---|
| `--blue` | `#0052FF` | Bouton principal, élément sélectionné, focus, interrupteur activé |
| `--blue-hover` | `#0047DD` | Survol |
| `--blue-press` | `#003BB8` | Appui |
| `--blue-text` | clair `#0052FF` · sombre `#5C8DFF` | Texte/lien bleu (le `#0052FF` sur noir est trop peu contrasté : 3,6:1) |
| `--blue-tint` | clair `#EDF2FD` · sombre `rgba(0,82,255,.16)` | Fond de pastille, halo de focus |
| `--rec` | `#FF3B30` | **Uniquement** « ça enregistre / c'est en direct ». Jamais décoratif. |
| `--ok` | `#34C759` | **Uniquement** l'état « connecté / prêt » (pastilles de statut). Ajouté après la revue n°1 : l'utilisateur attend du vert pour « iPhone connecté ». |

### Neutres

| Jeton | Clair | Sombre |
|---|---|---|
| `--bg` | `#FFFFFF` | `#000000` |
| `--bg-2` (barre latérale, barre de titre) | `#F5F5F7` | `#0F0F11` |
| `--bg-3` (fond des contrôles segmentés) | `#EDEDF0` | `#1C1C1F` |
| `--surface` (cartes, groupes) | `#FFFFFF` | `#141416` |
| `--line` | `#E3E3E8` | `#2A2A30` |
| `--line-strong` | `#D1D1D8` | `#3A3A42` |
| `--txt` | `#141416` | `#FCFCFD` |
| `--txt-2` (secondaire) | `#5B5B66` | `#A8A8B3` |
| `--txt-3` (tertiaire, libellés) | `#8E8E99` | `#6E6E7A` |

Contrastes vérifiés : blanc sur bleu 5,7:1 ✔ · `#5C8DFF` sur noir 6,7:1 ✔.

## 5. Typographie

- **Inter** pour toute l'interface (SF Pro d'Apple n'est pas autorisée hors appareils Apple ; Inter est sa cousine libre, licence OFL, embarquée dans l'app).
- **JetBrains Mono** pour les chronos, timecodes et valeurs techniques (chiffres à largeur fixe).
- Interface dense comme macOS : **13 px** pour le texte courant.

| Style | Taille / graisse | Interlettrage |
|---|---|---|
| Grand titre (titre d'écran) | 26 / Bold | −2,5 % |
| Titre | 20 / Bold | −2 % |
| En-tête de groupe | 13 / SemiBold | 0 |
| Corps | 13 / Regular | 0 |
| Légende | 11 / Regular, `--txt-2` | 0 |
| Libellé de section (barre latérale, inspecteur) | 11 / SemiBold, `--txt-3`, MAJUSCULES | +2 % |
| Chrono | JetBrains Mono 20 | −2 % |

## 6. Composants

| Composant | Spécification |
|---|---|
| Bouton principal | Fond `--blue`, texte blanc, rayon 8 px, padding 6×14, 13 px Medium. Un seul par écran. |
| Bouton secondaire | Fond `--surface`, bordure `--line-strong`, texte `--txt` |
| Bouton simple | Sans fond, texte `--blue-text` (Annuler, liens d'action) |
| Contrôle segmenté | Fond `--bg-3`, segment actif blanc (sombre : `#3A3A42`) avec ombre légère. Ex. 16:9 / 9:16 / 1:1 |
| Interrupteur | 38×22, rond blanc, fond `--blue` quand activé |
| Curseur | Piste 4 px, partie remplie `--blue`, poignée blanche 18 px |
| Bouton d'enregistrement | Cercle 44 px, anneau `--txt`, rond rouge → carré rouge arrondi pendant l'enregistrement |
| Vumètre | Segments : `--txt` (OK) → `--blue` (zone idéale) → `--rec` (saturation) |
| Statut | Point 7 px + texte 12 px. Bleu = connecté ; rouge clignotant = en direct |
| Groupe de réglages | Liste de lignes dans une carte (rayon 12), séparateurs `--line` — style « Réglages » iOS |
| Raccourci clavier | Touche dessinée (`Ctrl`, `Clic droit`), bordure basse plus épaisse |
| Liste déroulante | Bordure `--line-strong`, chevron gris |

Rayons : 6 (petits éléments) · 8 (boutons, contrôles) · 12 (cartes, fenêtres, aperçus) · 14–16 (panneaux flottants).
Animations : 120–200 ms, courbes douces, pas de rebonds.

## 7. Fenêtre et écrans

- Fenêtre Windows 11 avec **boutons système à droite** (réduire, agrandir, fermer), barre de titre personnalisée de 38 px avec icône + « Connector — <écran> ».
- **Barre latérale** 208 px en matière Mica : Webcam · Studio · Enregistrements · *Réglages* : Audio · Préférences. En bas, une carte d'état de l'iPhone (réseau, batterie).
- Élément actif de la barre latérale : fond bleu, texte blanc.
- Écrans de référence (maquette `docs/brand/index.html`, section 06) :
  1. **Webcam** — grand aperçu 16:9 avec pastilles (nom de la caméra, résolution, latence), réglages objectif / résolution / miroir / démarrage auto.
  2. **Studio** — aperçu composé + inspecteur à droite (format, mises en page, sources, zoom au clic, curseur lissé, prompteur) + barre d'enregistrement (bouton, chrono, vumètre, rappel du raccourci de zoom).
  3. **Audio** — choix du micro (boutons radio), vumètre large avec zones, gain, niveau automatique, réduction du bruit, « Tester : m'enregistrer 5 s ».
  4. **Connecter un iPhone** — QR code + 3 étapes.
  5. **Menu de la barre des tâches** — panneau flottant : interrupteur Webcam, état de l'iPhone, « Ouvrir le Studio ».

## 8. Ton éditorial

- Tutoiement, phrases courtes, verbes d'action (« Connecte ton iPhone », « Tester : m'enregistrer 5 s »).
- Messages d'erreur qui disent quoi faire (« L'iPhone n'est pas sur le même Wi-Fi que ce PC »), jamais de code d'erreur seul.
