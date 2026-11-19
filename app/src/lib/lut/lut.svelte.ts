// LUT (PRD F4.17 / F2.11) : bibliothèque de LUT 3D (préréglages + fichiers .cube importés),
// et choix actif pour la Webcam et pour le Studio.

export interface Lut { id: string; name: string; size: number; data: Float32Array; builtin?: boolean }

/** Lit un fichier .cube (format Adobe/Resolve) : LUT_3D_SIZE N puis N³ lignes « r g b » (rouge varie le plus vite). */
export function parseCube(text: string, name: string): Lut {
  let size = 0;
  const values: number[] = [];
  let min = [0, 0, 0], max = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [k, ...rest] = line.split(/\s+/);
    if (k === "LUT_3D_SIZE") { size = +rest[0]; continue; }
    if (k === "DOMAIN_MIN") { min = rest.map(Number); continue; }
    if (k === "DOMAIN_MAX") { max = rest.map(Number); continue; }
    if (k === "TITLE" || k === "LUT_1D_SIZE" || /^[A-Z_]+$/.test(k)) continue;
    const nums = line.split(/\s+/).map(Number);
    if (nums.length === 3 && nums.every((n) => !Number.isNaN(n))) values.push(...nums.map((n, i) => (n - min[i]) / (max[i] - min[i])));
  }
  if (!size || values.length !== size * size * size * 3) throw new Error("Fichier .cube invalide ou LUT 1D non prise en charge");
  return { id: `cube-${Date.now()}`, name, size, data: new Float32Array(values) };
}

/** Génère une LUT 17³ à partir d'une fonction de couleur. */
function make(id: string, name: string, f: (r: number, g: number, b: number) => [number, number, number]): Lut {
  const n = 17, data = new Float32Array(n * n * n * 3);
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const o = f(r / (n - 1), g / (n - 1), b / (n - 1));
    data[i++] = clamp(o[0]); data[i++] = clamp(o[1]); data[i++] = clamp(o[2]);
  }
  return { id, name, size: n, data, builtin: true };
}
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const contrast = (v: number, k: number) => clamp((v - 0.5) * k + 0.5);

export const PRESETS: Lut[] = [
  make("chaud", "Chaud", (r, g, b) => [r * 1.06 + 0.02, g * 1.01, b * 0.9]),
  make("froid", "Froid", (r, g, b) => [r * 0.93, g * 1.0, b * 1.07 + 0.02]),
  make("cinema", "Cinéma (teal & orange)", (r, g, b) => {
    const l = luma(r, g, b);
    const t = l; // ombres bleu-vert, hautes lumières orangées
    return [contrast(mix(r * 0.9, r * 1.1 + 0.03, t), 1.08), contrast(g * 1.0, 1.06), contrast(mix(b * 1.12 + 0.03, b * 0.85, t), 1.08)];
  }),
  make("doux", "Doux (fade)", (r, g, b) => [0.06 + r * 0.9, 0.06 + g * 0.9, 0.08 + b * 0.88]),
  make("contraste", "Contrasté", (r, g, b) => [contrast(r, 1.2), contrast(g, 1.2), contrast(b, 1.2)]),
  make("nb", "Noir et blanc", (r, g, b) => { const l = contrast(luma(r, g, b), 1.1); return [l, l, l]; }),
];

class LutStore {
  imported = $state<Lut[]>([]);
  webcam = $state<{ id: string | null; intensity: number }>({ id: null, intensity: 1 });
  studio = $state<{ id: string | null; intensity: number }>({ id: null, intensity: 1 });
  get all(): Lut[] { return [...PRESETS, ...this.imported]; }
  get(id: string | null) { return id ? this.all.find((l) => l.id === id) ?? null : null; }
  async importFile(file: File) {
    const lut = parseCube(await file.text(), file.name.replace(/\.cube$/i, ""));
    this.imported = [...this.imported, lut];
    return lut;
  }
}
export const luts = new LutStore();
