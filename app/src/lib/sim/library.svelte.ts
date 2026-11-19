// Bibliothèque de prises simulée (PRD F6).
import type { Format, LayoutId } from "$lib/layouts";

export interface Segment { id: number; start: number; end: number; layout: LayoutId }
export interface Zoom { id: number; start: number; end: number; x: number; y: number; factor: number }
export interface Take {
  id: string;
  title: string;
  date: Date;
  duration: number;
  size: number;
  format: Format;
  status: "brut" | "rendu" | "en-cours";
  trimStart: number;
  trimEnd: number;
  segments: Segment[];
  zooms: Zoom[];
  tracks: { name: string; file: string; size: number }[];
  exports: { format: Format; file: string }[];
}

let nextId = 100;
const id = () => ++nextId;

function makeTake(title: string, daysAgo: number, hour: number, duration: number, format: Format, status: Take["status"], layouts: LayoutId[], zooms: number): Take {
  const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 14, 0, 0);
  const segLen = duration / layouts.length;
  const segments = layouts.map((l, i) => ({ id: id(), start: i * segLen, end: (i + 1) * segLen, layout: l }));
  const zs: Zoom[] = Array.from({ length: zooms }, (_, i) => {
    const start = duration * (0.1 + (0.8 * i) / Math.max(1, zooms));
    return { id: id(), start, end: Math.min(duration, start + 6 + (i % 3) * 3), x: 0.3 + ((i * 37) % 50) / 100, y: 0.3 + ((i * 23) % 40) / 100, factor: 1.8 };
  });
  const mb = duration * 2.6e6;
  return {
    id: String(id()), title, date: d, duration, size: mb, format, status, trimStart: 0, trimEnd: duration, segments, zooms: zs,
    tracks: [
      { name: "Caméra (iPhone)", file: "camera.mp4", size: mb * 0.45 },
      { name: "Écran", file: "ecran.mp4", size: mb * 0.5 },
      { name: "Micro", file: "micro.wav", size: mb * 0.05 },
      { name: "Souris et timeline", file: "souris.jsonl · timeline.json", size: 2e5 },
    ],
    exports: status === "rendu" ? [{ format, file: `${title}.mp4` }] : [],
  };
}

class Library {
  takes = $state<Take[]>([
    makeTake("Démo du Studio Connector", 0, 10, 612, "16:9", "brut", ["toi-seul", "bulle", "bulle", "toi-grand"], 5),
    makeTake("Tuto Svelte 5 — les runes", 1, 18, 1284, "16:9", "rendu", ["toi-seul", "bulle", "ecran-large", "toi-grand"], 9),
    makeTake("Short : 3 astuces VS Code", 3, 21, 54, "9:16", "rendu", ["moitie", "toi-seul"], 2),
    makeTake("Live coding API Rust", 6, 15, 2310, "16:9", "brut", ["bulle", "ecran-seul", "bulle"], 12),
    makeTake("Annonce LinkedIn", 9, 11, 96, "1:1", "rendu", ["toi-seul", "moitie"], 0),
  ]);
  freeSpace = $state(61.2e9);
  totalSpace = 238e9;

  get(id: string) { return this.takes.find((t) => t.id === id); }

  addFromStudio(p: { duration: number; format: Format; layout: LayoutId; changes: { t: number; layout: LayoutId }[]; zooms: number }): Take {
    const take = makeTake(`Prise du ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`, 0, new Date().getHours(), p.duration, p.format, "brut", [p.layout], 0);
    if (p.changes.length) {
      take.segments = p.changes.map((c, i) => ({ id: id(), start: c.t, end: p.changes[i + 1]?.t ?? p.duration, layout: c.layout }));
    }
    take.date = new Date();
    this.takes = [take, ...this.takes];
    this.freeSpace -= take.size;
    return take;
  }

  remove(id: string) {
    const t = this.get(id);
    this.takes = this.takes.filter((x) => x.id !== id);
    if (t) this.freeSpace += t.size;
  }

  newZoomId() { return id(); }
  newSegmentId() { return id(); }
}

export const library = new Library();
