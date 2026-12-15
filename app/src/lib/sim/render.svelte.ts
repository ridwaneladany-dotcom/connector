// File de rendu simulée (PRD F7).
import type { Format } from "$lib/layouts";
import { library } from "./library.svelte";
import { toasts } from "./toast.svelte";
import { exportTake } from "$lib/export/render";
import type { Lut } from "$lib/lut/lut.svelte";
import { log } from "$lib/log.svelte";
import { chaptersText } from "$lib/chapters";
import { revealFile } from "$lib/platform";
import { recorder } from "$lib/live/recorder.svelte";

export interface Job {
  id: number;
  takeId: string;
  title: string;
  format: Format;
  quality: "standard" | "haute";
  fps: 30 | 60;
  progress: number;
  status: "attente" | "rendu" | "fini" | "annule" | "erreur";
  real?: boolean;
  normalize?: boolean;
  lut?: Lut | null;
  lutIntensity?: number;
  error?: string;
  eta: number;
  file: string;
  /** Chemin complet de la vidéo finale (dossier « Vidéos finales »). */
  path?: string;
}

let n = 0;

class RenderQueue {
  jobs = $state<Job[]>([]);
  ffmpegReady = $state(false);
  ffmpegDownload = $state<number | null>(null);

  get active() { return this.jobs.filter((j) => j.status === "attente" || j.status === "rendu").length; }

  downloadFfmpeg(done: () => void) {
    this.ffmpegDownload = 0;
    const t = setInterval(() => {
      this.ffmpegDownload = Math.min(1, (this.ffmpegDownload ?? 0) + 0.07);
      if (this.ffmpegDownload >= 1) { clearInterval(t); this.ffmpegReady = true; this.ffmpegDownload = null; done(); }
    }, 120);
  }

  #controllers = new Map<number, AbortController>();

  add(takeId: string, formats: Format[], quality: Job["quality"], fps: Job["fps"], extra: { normalize?: boolean; lut?: Lut | null; lutIntensity?: number } = {}) {
    const take = library.get(takeId);
    if (!take) return;
    for (const format of formats) {
      const suffix = format === "16:9" ? "" : format === "9:16" ? " (vertical)" : " (carré)";
      this.jobs = [...this.jobs, { id: ++n, takeId, title: take.title, format, quality, fps, progress: 0, status: "attente", eta: (take.trimEnd - take.trimStart) * 1.1, file: `${take.title}${suffix}.mp4`, real: !!take.real, ...extra }];
    }
    take.status = "en-cours";
    this.#pump();
  }

  cancel(id: number) {
    this.#controllers.get(id)?.abort();
    this.jobs = this.jobs.map((j) => (j.id === id ? { ...j, status: "annule" } : j));
    this.#pump();
  }
  clearDone() { this.jobs = this.jobs.filter((j) => j.status === "attente" || j.status === "rendu"); }

  /** Export réel d'une vraie prise (moteur WebCodecs). */
  async #runReal(job: Job) {
    const take = library.get(job.takeId);
    if (!take) return;
    const ctrl = new AbortController();
    this.#controllers.set(job.id, ctrl);
    try {
      const res = await exportTake(take, { format: job.format, fps: job.fps, quality: job.quality, normalize: job.normalize ?? true, lut: job.lut ?? null, lutIntensity: job.lutIntensity ?? 1 },
        (p, eta) => { const j = this.jobs.find((x) => x.id === job.id); if (j) { j.progress = p; j.eta = eta; } }, ctrl.signal);
      const j = this.jobs.find((x) => x.id === job.id);
      if (j) { j.status = "fini"; j.progress = 1; j.file = res.file; }
      take.exports = [...take.exports, { format: job.format, file: res.file }];
      // visible dans « Vidéos finales » sous un nom lisible : « 2026-12-14 – Titre.mp4 » (+ chapitres YouTube)
      const d = take.date, p2 = (n: number) => String(n).padStart(2, "0");
      const suffix = job.format === "9:16" ? " (vertical)" : job.format === "1:1" ? " (carré)" : "";
      const name = take.title.startsWith("Prise du") ? `${take.title}${suffix}` : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} – ${take.title}${suffix}`;
      const chapters = job.format === "16:9" ? chaptersText(take) : "";
      const pub = await fetch("http://localhost:8080/api/publish", { method: "POST", body: JSON.stringify({ take: take.id, file: res.file, name, chapters }) })
        .then((r) => r.json()).catch(() => null);
      const shown: string = pub?.path ? (String(pub.path).split(/[\\/]/).pop() ?? "") : "";
      if (j && pub?.path) { j.path = pub.path; j.file = shown; }
      toasts.show("success", "Vidéo prête", pub?.path ? `Dans Vidéos › Connector › Vidéos finales : ${shown}${chapters ? " (+ chapitres YouTube)" : ""}` : `${take.title} · ${res.file} (${Math.round(res.bytes / 1e6)} Mo)`,
        pub?.path ? { label: "Ouvrir le dossier", run: () => revealFile(pub.path) } : undefined);
      await library.loadReal();
    } catch (e) {
      const j = this.jobs.find((x) => x.id === job.id);
      if ((e as Error).name === "AbortError") { if (j) j.status = "annule"; }
      else { if (j) { j.status = "erreur"; j.error = (e as Error).message; } log("error", `Export : ${(e as Error).message}`); toasts.show("error", "Export impossible", (e as Error).message); }
    } finally {
      this.#controllers.delete(job.id);
      this.#running = false;
      this.#pump();
    }
  }

  #running = false;
  #held = false;
  #pump() {
    if (this.#running) return;
    const job = this.jobs.find((j) => j.status === "attente");
    if (!job) return;
    // 0.3.0 : jamais d'export pendant une prise (il décode deux vidéos et réencode en 1080p : c'est ce qui
    // a saturé la mémoire du PC le 14/12). Il démarre tout seul dès la fin de la prise.
    if (job.real && recorder.phase !== "idle") {
      if (!this.#held) { this.#held = true; toasts.show("info", "Export en attente", "Il démarrera tout seul à la fin de l'enregistrement, pour ne pas ralentir la prise."); }
      setTimeout(() => this.#pump(), 2000);
      return;
    }
    this.#held = false;
    this.#running = true;
    job.status = "rendu";
    if (job.real) { this.#runReal(job); return; }
    const t = setInterval(() => {
      const j = this.jobs.find((x) => x.id === job.id);
      if (!j || j.status !== "rendu") { clearInterval(t); this.#running = false; this.#pump(); return; }
      j.progress = Math.min(1, j.progress + 0.012 + Math.random() * 0.01);
      j.eta = Math.max(0, j.eta * (1 - j.progress) / Math.max(0.01, 1 - j.progress + 0.012));
      if (j.progress >= 1) {
        j.status = "fini"; clearInterval(t); this.#running = false;
        const take = library.get(j.takeId);
        if (take) {
          take.exports = [...take.exports, { format: j.format, file: j.file }];
          if (!this.jobs.some((x) => x.takeId === take.id && (x.status === "attente" || x.status === "rendu"))) take.status = "rendu";
        }
        toasts.show("success", "Export terminé", j.file);
        this.#pump();
      }
    }, 200);
  }
}

export const renderQueue = new RenderQueue();
