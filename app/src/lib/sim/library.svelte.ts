// Bibliothèque de prises simulée (PRD F6).
import type { Format, LayoutId, LayoutSettings, Overlay } from "$lib/layouts";

export interface Segment { id: number; start: number; end: number; layout: LayoutId; settings?: LayoutSettings; name?: string }
export interface Zoom { id: number; start: number; end: number; x: number; y: number; factor: number }
export interface Chapter { id: number; t: number; name: string }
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
  /** Prise réelle (fichiers sur le disque, via le relais) ; sinon exemple de démonstration. */
  real?: boolean;
  media?: { camera?: string; screen?: string; mic?: string };
  offsets?: { camera: number; screen: number; mic: number };
  cameraAudio?: boolean;
  thumb?: string;
  overlay?: Overlay;
  /** Trajectoire de la souris pendant la prise ([t, x, y], temps de la prise) : le zoom la suit. */
  cursor?: [number, number, number][];
  /** Chapitres (repères YouTube) ; le premier (0:00) est implicite. */
  chapters?: Chapter[];
}

const API = "http://localhost:8080/api";
const fileUrl = (take: string, file: string) => `${API}/file?take=${encodeURIComponent(take)}&file=${encodeURIComponent(file)}`;

function fromMeta(m: any): Take {
  const tracks = m.tracks ?? {};
  const starts = Object.values(tracks).map((t: any) => t.startedAt).filter((x: any) => typeof x === "number") as number[];
  const base = starts.length ? Math.min(...starts) : m.startedAt;
  const off = (k: string) => (tracks[k]?.startedAt ? (tracks[k].startedAt - base) / 1000 : 0);
  const files: { name: string; size: number }[] = m.files ?? [];
  const has = (n: string) => files.some((f) => f.name === n && f.size > 0);
  const duration = Math.max(1, m.duration ?? 1);
  // 0.3.0 : temps de la timeline comptés depuis le début de la prise ; on les ramène au temps des pistes
  const sh = m.timeline?.clock === "origin" && typeof m.startedAt === "number" ? (base - m.startedAt) / 1000 : 0;
  const scenes = [...(m.timeline?.scenes ?? [])].map((x: any) => ({ ...x, t: Math.max(0, x.t - sh) })).sort((a: any, b: any) => a.t - b.t);
  const segments = (scenes.length ? scenes : [{ t: 0, layout: "bulle" }]).map((sc: any, i: number, arr: any[]) => ({
    id: ++nextId, start: Math.max(0, sc.t), end: arr[i + 1]?.t ?? duration, layout: sc.layout, settings: sc.settings, name: sc.name,
  }));
  const zooms = (m.timeline?.zooms ?? []).map((z: any) => ({ id: ++nextId, start: Math.max(0, z.start - sh), end: Math.max(0, z.end - sh), x: z.x, y: z.y, factor: z.factor })).filter((z: any) => z.end - z.start > 0.2);
  const cursor = Array.isArray(m.timeline?.cursor) ? (m.timeline.cursor as [number, number, number][]).map(([t, x, y]) => [t - sh, x, y] as [number, number, number]) : undefined;
  const chapters = (m.timeline?.chapters ?? []).map((c: any) => ({ id: ++nextId, t: Math.max(0, c.t - sh), name: c.name }));
  const names: Record<string, string> = { camera: "Caméra (iPhone)", ecran: "Écran", micro: "Micro" };
  const fileOf = (k: string) => (tracks[k]?.file as string | undefined) ?? files.find((f) => f.name.startsWith(k + "."))?.name;
  // montage enregistré (titre, coupes, mises en page, zooms, logo) : il remplace la timeline d'origine
  const ed = m.edit;
  const edSegments = ed?.segments?.length ? ed.segments.map((x: any) => ({ ...x, id: ++nextId })) : null;
  const edZooms = Array.isArray(ed?.zooms) ? ed.zooms.map((x: any) => ({ ...x, id: ++nextId })) : null;
  const edChapters = Array.isArray(ed?.chapters) ? ed.chapters.map((x: any) => ({ ...x, id: ++nextId })) : null;
  return {
    id: m.id, title: m.title ?? m.id, date: new Date(m.startedAt ?? Date.now()), duration, size: files.reduce((a, f) => a + f.size, 0),
    format: (m.format ?? "16:9") as Format, status: m.status ?? "brut",
    trimStart: Math.max(0, Math.min(duration - 1, ed?.trimStart ?? 0)), trimEnd: Math.min(duration, ed?.trimEnd ?? duration),
    segments: edSegments ?? segments, zooms: edZooms ?? zooms,
    tracks: files.filter((f) => f.name !== "thumb.jpg" && !f.name.startsWith("export-")).map((f) => ({ name: names[f.name.split(".")[0]] ?? f.name, file: f.name, size: f.size })),
    exports: files.filter((f) => f.name.startsWith("export-")).map((f) => ({ format: (f.name.includes("9x16") ? "9:16" : f.name.includes("1x1") ? "1:1" : "16:9") as Format, file: f.name })),
    real: true, thumb: has("thumb.jpg") ? fileUrl(m.id, "thumb.jpg") : undefined, overlay: ed?.overlay ?? m.timeline?.overlay ?? undefined,
    media: Object.fromEntries((["camera", "ecran", "micro"] as const).map((k) => { const f = fileOf(k); return [k === "ecran" ? "screen" : k === "micro" ? "mic" : "camera", f && has(f) ? fileUrl(m.id, f) : undefined]; })),
    offsets: { camera: off("camera"), screen: off("ecran"), mic: off("micro") },
    cameraAudio: false,
    cursor, chapters: edChapters ?? chapters,
  };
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

  /** Charge les vraies prises (dossier recordings/ via le relais) et les place avant les exemples. */
  async loadReal() {
    try {
      const d = await (await fetch(`${API}/takes`)).json();
      const real = (d.takes ?? []).map(fromMeta);
      this.takes = [...real, ...this.takes.filter((t) => !t.real)];
      this.folder = d.dir;
      this.finalFolder = d.final ?? "";
    } catch {}
  }
  /** Fichiers bruts des prises (un sous-dossier par prise). */
  folder = $state("");
  /** Vidéos terminées, prêtes à publier. */
  finalFolder = $state("");
  /** Espace libre réel sur le disque du dossier des prises. */
  async refreshDisk() {
    const { diskFree } = await import("$lib/system.svelte");
    if (!this.folder) await this.loadReal();
    const free = await diskFree(this.folder);
    if (free !== null) this.freeSpace = free;
  }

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
    if (t?.real) fetch(`${API}/take?take=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    this.takes = this.takes.filter((x) => x.id !== id);
    if (t) this.freeSpace += t.size;
  }

  /** Enregistre le montage d'une prise dans son take.json (regroupé : au plus une écriture toutes les 0,6 s). */
  #saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  save(take: Take) {
    if (!take.real) return;
    clearTimeout(this.#saveTimers.get(take.id));
    this.#saveTimers.set(take.id, setTimeout(() => {
      const strip = ({ id: _id, ...rest }: { id: number }) => rest;
      const body = {
        title: take.title,
        edit: {
          trimStart: take.trimStart, trimEnd: take.trimEnd,
          segments: $state.snapshot(take.segments).map(strip), zooms: $state.snapshot(take.zooms).map(strip),
          chapters: $state.snapshot(take.chapters ?? []).map(strip),
          overlay: take.overlay ? $state.snapshot(take.overlay) : null,
        },
      };
      fetch(`${API}/take?take=${encodeURIComponent(take.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
    }, 600));
  }

  newZoomId() { return id(); }
  newSegmentId() { return id(); }
}

export const library = new Library();
