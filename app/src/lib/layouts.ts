// Mises en page du Studio (PRD F4.3 / F4.4).
// Chaque mise en page calcule, pour un format donné, la position de l'écran et de la caméra
// en coordonnées normalisées (0..1) du cadre de sortie.

export type Format = "16:9" | "9:16" | "1:1";
export type LayoutId = "bulle" | "moitie" | "ecran-large" | "toi-grand" | "ecran-seul" | "toi-seul";
export type Corner = "tl" | "tr" | "bl" | "br";
export type CamShape = "cercle" | "arrondi";
export type Background = "noir" | "gris" | "blanc" | "bleu" | "degrade" | "image";

export interface Rect { x: number; y: number; w: number; h: number; visible: boolean }
export interface LayoutSettings {
  bubbleSize: number; // 0.12 – 0.4 (part de la hauteur du cadre)
  corner: Corner;
  shape: CamShape;
  margin: number; // 0 – 0.08
  shadow: boolean;
  border: boolean;
  background: Background;
  radius: number; // arrondi des blocs, en px à la taille d'affichage
  swap: boolean; // inverse gauche / droite (moi à gauche ou à droite)
  camPos: { x: number; y: number } | null; // position libre du centre de la bulle (0..1), null = coin
  bgImage: string | null; // image de fond importée (URL locale)
  frameStyle?: FrameStyle; // plat / ombre / relief (dégradé léger + ombre douce + liseré, façon Apple)
}

export type FrameStyle = "plat" | "ombre" | "relief";
export interface Overlay { src: string | null; corner: Corner; size: number; opacity: number; margin: number; pos?: { x: number; y: number } | null /* centre du logo (0..1), placé à la souris ; null = coin */ }
export const defaultOverlay: Overlay = { src: null, corner: "tr", size: 0.1, opacity: 0.92, margin: 0.035 };
/** Position du logo (coordonnées normalisées), largeur = size × largeur du cadre ; hauteur selon l'image. */
export function overlayRect(o: Overlay, ratio: number, imgRatio: number): Rect {
  const w = o.size, h = (o.size / imgRatio) * ratio, mx = o.margin / ratio, my = o.margin;
  if (o.pos) {
    const clamp = (v: number, d: number) => Math.min(1 - d, Math.max(0, v));
    return { x: clamp(o.pos.x - w / 2, w), y: clamp(o.pos.y - h / 2, h), w, h, visible: !!o.src };
  }
  return { x: o.corner.endsWith("l") ? mx : 1 - mx - w, y: o.corner.startsWith("t") ? my : 1 - my - h, w, h, visible: !!o.src };
}
export interface Frame { screen: Rect; cam: Rect; camRound: boolean }

export const defaultSettings: LayoutSettings = {
  bubbleSize: 0.26, corner: "br", shape: "cercle", margin: 0.035, shadow: true, border: true, background: "noir", radius: 12,
  swap: false, camPos: null, bgImage: null, frameStyle: "relief",
};

export const FORMATS: { id: Format; label: string; ratio: number; out: string }[] = [
  { id: "16:9", label: "16:9", ratio: 16 / 9, out: "1920 × 1080" },
  { id: "9:16", label: "9:16", ratio: 9 / 16, out: "1080 × 1920" },
  { id: "1:1", label: "1:1", ratio: 1, out: "1080 × 1080" },
];

export const LAYOUTS: { id: LayoutId; name: string; hint: string; key: string }[] = [
  { id: "bulle", name: "Bulle", hint: "Tutos, démos de code", key: "1" },
  { id: "moitie", name: "Moitié / moitié", hint: "Explications, réactions", key: "2" },
  { id: "ecran-large", name: "Écran large + toi", hint: "Présentations", key: "3" },
  { id: "toi-grand", name: "Toi en grand", hint: "Face caméra, écran en rappel", key: "4" },
  { id: "ecran-seul", name: "Écran seul", hint: "Démo sans visage", key: "5" },
  { id: "toi-seul", name: "Toi seul", hint: "Intro, conclusion", key: "6" },
];

const hidden: Rect = { x: 0.5, y: 0.5, w: 0, h: 0, visible: false };
const full = (m = 0): Rect => ({ x: m, y: m, w: 1 - 2 * m, h: 1 - 2 * m, visible: true });

export function computeFrame(layout: LayoutId, format: Format, s: LayoutSettings = defaultSettings, screenAspect = 16 / 9): Frame {
  const f = baseFrame(layout, format, s);
  // Le cadre de l'écran épouse la forme exacte de l'écran capturé : plus de fines bandes noires
  // sur les côtés (le fond apparaît à la place). Pour « Bulle » et « Écran seul » uniquement.
  if ((layout === "bulle" || layout === "ecran-seul") && f.screen.visible) f.screen = fitAspect(f.screen, FORMATS.find((x) => x.id === format)!.ratio, screenAspect);
  // position libre de la bulle (glisser-déposer dans l'aperçu)
  if (layout === "bulle" && s.camPos && f.cam.visible) {
    f.cam = { ...f.cam, x: clamp(s.camPos.x - f.cam.w / 2, 0, 1 - f.cam.w), y: clamp(s.camPos.y - f.cam.h / 2, 0, 1 - f.cam.h) };
  } else if (s.swap) {
    const flip = (r: Rect): Rect => ({ ...r, x: 1 - r.x - r.w });
    f.screen = flip(f.screen); f.cam = flip(f.cam);
  }
  return f;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Réduit un cadre (coordonnées normalisées d'une sortie de rapport `ratio`) au rapport `aspect`, centré. */
export function fitAspect(r: Rect, ratio: number, aspect: number): Rect {
  const boxAspect = (r.w * ratio) / r.h;
  if (Math.abs(boxAspect - aspect) < 1e-3) return r;
  if (boxAspect > aspect) { const w = (r.h * aspect) / ratio; return { ...r, x: r.x + (r.w - w) / 2, w }; }
  const h = (r.w * ratio) / aspect; return { ...r, y: r.y + (r.h - h) / 2, h };
}

function baseFrame(layout: LayoutId, format: Format, s: LayoutSettings): Frame {
  const ratio = FORMATS.find((f) => f.id === format)!.ratio; // largeur / hauteur
  const m = s.margin;
  const mx = m / ratio > m ? m : m; // marge identique en px dans les deux axes
  const myPx = m, mxPx = m / ratio;
  const round = s.shape === "cercle";

  // taille de la bulle : carrée en pixels
  const bubble = (size: number): { w: number; h: number } => {
    const h = size; const w = size / ratio;
    return { w, h };
  };
  const place = (w: number, h: number, corner: Corner): Rect => ({
    x: corner.endsWith("l") ? mxPx : 1 - mxPx - w,
    y: corner.startsWith("t") ? myPx : 1 - myPx - h,
    w, h, visible: true,
  });

  if (format === "9:16") {
    switch (layout) {
      case "bulle": { const b = bubble(s.bubbleSize * 0.62); return { screen: { x: mxPx, y: myPx, w: 1 - 2 * mxPx, h: 1 - 2 * myPx, visible: true }, cam: place(b.w, b.h, s.corner), camRound: round }; }
      case "moitie": return { screen: { x: mxPx, y: myPx, w: 1 - 2 * mxPx, h: 0.5 - myPx * 1.5, visible: true }, cam: { x: mxPx, y: 0.5 + myPx / 2, w: 1 - 2 * mxPx, h: 0.5 - myPx * 1.5, visible: true }, camRound: false };
      case "ecran-large": return { screen: { x: mxPx, y: myPx, w: 1 - 2 * mxPx, h: 0.62, visible: true }, cam: { x: mxPx, y: 0.62 + myPx * 2, w: 1 - 2 * mxPx, h: 1 - 0.62 - myPx * 3, visible: true }, camRound: false };
      case "toi-grand": { const w = 0.5, h = w * ratio * (9 / 16); return { cam: full(), screen: { x: 1 - mxPx - w, y: myPx, w, h, visible: true }, camRound: false }; }
      case "ecran-seul": return { screen: full(), cam: hidden, camRound: false };
      case "toi-seul": return { screen: hidden, cam: full(), camRound: false };
    }
  }

  switch (layout) {
    case "bulle": { const b = bubble(s.bubbleSize); return { screen: { x: mxPx, y: myPx, w: 1 - 2 * mxPx, h: 1 - 2 * myPx, visible: true }, cam: place(b.w, b.h, s.corner), camRound: round }; }
    case "moitie": {
      if (format === "1:1") return { screen: { x: mxPx, y: myPx, w: 1 - 2 * mxPx, h: 0.5 - myPx * 1.5, visible: true }, cam: { x: mxPx, y: 0.5 + myPx / 2, w: 1 - 2 * mxPx, h: 0.5 - myPx * 1.5, visible: true }, camRound: false };
      return { screen: { x: mxPx, y: myPx, w: 0.5 - mxPx * 1.5, h: 1 - 2 * myPx, visible: true }, cam: { x: 0.5 + mxPx / 2, y: myPx, w: 0.5 - mxPx * 1.5, h: 1 - 2 * myPx, visible: true }, camRound: false };
    }
    case "ecran-large": {
      const sw = format === "1:1" ? 0.6 : 0.66;
      return { screen: { x: mxPx, y: myPx, w: sw, h: 1 - 2 * myPx, visible: true }, cam: { x: mxPx * 2 + sw, y: myPx, w: 1 - sw - mxPx * 3, h: 1 - 2 * myPx, visible: true }, camRound: false };
    }
    case "toi-grand": {
      const w = format === "1:1" ? 0.4 : 0.34; const h = (w * ratio * 9) / 16;
      return { cam: full(), screen: place(w, h, s.corner === "br" ? "tr" : s.corner), camRound: false };
    }
    case "ecran-seul": return { screen: { x: mxPx, y: myPx, w: 1 - 2 * mxPx, h: 1 - 2 * myPx, visible: true }, cam: hidden, camRound: false };
    case "toi-seul": return { screen: hidden, cam: full(), camRound: false };
  }
  void mx;
}

export const BACKGROUNDS: Record<Background, { label: string; css: string }> = {
  noir: { label: "Noir", css: "#000000" },
  gris: { label: "Gris", css: "#1C1C1F" },
  blanc: { label: "Blanc", css: "#F5F5F7" },
  bleu: { label: "Bleu", css: "#0052FF" },
  degrade: { label: "Dégradé", css: "linear-gradient(135deg, #0052FF 0%, #0A1A4F 55%, #000000 100%)" },
  image: { label: "Image", css: "#000000" },
};

export function backgroundCss(s: LayoutSettings): string {
  if (s.background === "image" && s.bgImage) return `center / cover no-repeat url("${s.bgImage}")`;
  return BACKGROUNDS[s.background].css;
}
