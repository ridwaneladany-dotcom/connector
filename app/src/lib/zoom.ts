// Zoom « façon Apple / Screen Studio » (0.3.0), le même calcul pour l'éditeur et la vidéo finale.
//
// Pendant la prise, Connector note la position de la souris (~20 fois/s) et chaque double-clic gauche.
// Ici on en déduit :
//  - les zooms : un double-clic zoome, le suivant dézoome ; sinon le zoom se termine tout seul quand
//    la souris ne bouge plus pendant quelques secondes ;
//  - la caméra virtuelle : la zone zoomée est CENTRÉE sur la souris (on voit tout ce qui l'entoure),
//    elle suit la souris en douceur (ressort amorti), avec une zone morte au centre pour ne pas
//    trembler au moindre mouvement, et ne sort jamais de l'écran (pas de bandes noires).
//  - les entrées / sorties de zoom sont lissées (0,8 s, accélération puis freinage).

export interface ZoomSpan { start: number; end: number; x: number; y: number; factor: number }
/** Points de la souris : [temps (s), x (0..1), y (0..1)], triés par temps. */
export type CursorPath = [number, number, number][];
export interface View { s: number; cx: number; cy: number }

export const ZOOM_IN = 0.8;   // durée de l'entrée dans le zoom (s)
export const ZOOM_OUT = 0.8;  // durée de la sortie (s)
const FOLLOW = 0.35;          // temps de réaction de la caméra (s) : plus grand = plus doux
const DEAD = 0.35;            // zone morte : part de la demi-largeur visible où la souris bouge sans déplacer l'image
const HZ = 30;

const smooth = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * k * (k * (k * 6 - 15) + 10); }; // smootherstep

/** Position de la souris à l'instant t (interpolée). */
export function cursorAt(path: CursorPath | undefined, t: number): [number, number] | null {
  if (!path?.length) return null;
  if (t <= path[0][0]) return [path[0][1], path[0][2]];
  const last = path[path.length - 1];
  if (t >= last[0]) return [last[1], last[2]];
  let lo = 0, hi = path.length - 1; // recherche dichotomique
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path[m][0] <= t) lo = m; else hi = m; }
  const a = path[lo], b = path[hi], k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Construit les zooms à partir des double-clics : un double-clic zoome, le suivant dézoome,
 *  ou fin automatique quand la souris reste immobile `idle` secondes. */
export function buildZooms(clicks: CursorPath, path: CursorPath, factor: number, idle: number, duration: number): ZoomSpan[] {
  const out: ZoomSpan[] = [];
  let i = 0;
  while (i < clicks.length) {
    const [t, x, y] = clicks[i];
    let end = duration;
    // fin : double-clic suivant (dézoom)…
    const next = clicks[i + 1];
    if (next) end = next[0];
    // …ou immobilité de la souris
    let lastMove = t;
    for (let k = 0; k < path.length; k++) {
      const p = path[k];
      if (p[0] <= t) continue;
      if (p[0] >= end) break;
      const prev = path[k - 1];
      if (prev && (Math.abs(p[1] - prev[1]) > 0.002 || Math.abs(p[2] - prev[2]) > 0.002)) lastMove = p[0];
      if (p[0] - lastMove > idle) { end = lastMove + idle; break; }
    }
    if (end - lastMove > idle && end === duration) end = Math.min(duration, lastMove + idle);
    if (end - t > 0.3) out.push({ start: t, end: Math.min(end, duration), x, y, factor });
    i += next && next[0] === end ? 2 : 1; // le clic qui a dézoomé est consommé
  }
  return out;
}

/** Calcule la vue (échelle + centre) à chaque instant. Résultat mis en cache par prise. */
export function makeZoomView(zooms: ZoomSpan[], path?: CursorPath): (t: number) => View | null {
  const tracks = zooms.map((z) => {
    // trajectoire du centre, précalculée à 30 Hz : déterministe (identique à chaque export)
    const n = Math.max(2, Math.ceil((z.end + ZOOM_OUT - z.start) * HZ) + 1);
    const cx = new Float32Array(n), cy = new Float32Array(n);
    let x = z.x, y = z.y;
    const half = 0.5 / z.factor, dead = half * DEAD, a = 1 - Math.exp(-1 / HZ / FOLLOW);
    for (let i = 0; i < n; i++) {
      const t = z.start + i / HZ;
      const p = t <= z.end ? cursorAt(path, t) : null; // pendant la sortie, la caméra ne bouge plus
      if (p) {
        let tx = x, ty = y;
        if (Math.abs(p[0] - x) > dead) tx = p[0] - Math.sign(p[0] - x) * dead;
        if (Math.abs(p[1] - y) > dead) ty = p[1] - Math.sign(p[1] - y) * dead;
        x += (tx - x) * a; y += (ty - y) * a;
      }
      cx[i] = x; cy[i] = y;
    }
    return { z, cx, cy };
  });
  return (t: number) => {
    for (const { z, cx, cy } of tracks) {
      if (t < z.start || t > z.end + ZOOM_OUT) continue;
      const kin = smooth((t - z.start) / ZOOM_IN), kout = t > z.end ? 1 - smooth((t - z.end) / ZOOM_OUT) : 1;
      const s = 1 + (z.factor - 1) * Math.min(kin, kout);
      const f = (t - z.start) * HZ, i = Math.min(cx.length - 2, Math.floor(f)), k = f - i;
      const x = cx[i] + (cx[i + 1] - cx[i]) * k, y = cy[i] + (cy[i + 1] - cy[i]) * k;
      return clampView(s, x, y);
    }
    return null;
  };
}

/** Garde la zone visible à l'intérieur de l'écran (jamais de bord noir). */
export function clampView(s: number, x: number, y: number): View {
  const h = 0.5 / Math.max(1, s);
  return { s, cx: Math.min(1 - h, Math.max(h, x)), cy: Math.min(1 - h, Math.max(h, y)) };
}
