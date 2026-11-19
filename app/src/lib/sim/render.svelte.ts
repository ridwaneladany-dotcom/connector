// File de rendu simulée (PRD F7).
import type { Format } from "$lib/layouts";
import { library } from "./library.svelte";
import { toasts } from "./toast.svelte";

export interface Job {
  id: number;
  takeId: string;
  title: string;
  format: Format;
  quality: "standard" | "haute";
  fps: 30 | 60;
  progress: number;
  status: "attente" | "rendu" | "fini" | "annule";
  eta: number;
  file: string;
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

  add(takeId: string, formats: Format[], quality: Job["quality"], fps: Job["fps"]) {
    const take = library.get(takeId);
    if (!take) return;
    for (const format of formats) {
      const suffix = format === "16:9" ? "" : format === "9:16" ? " (vertical)" : " (carré)";
      this.jobs = [...this.jobs, { id: ++n, takeId, title: take.title, format, quality, fps, progress: 0, status: "attente", eta: (take.trimEnd - take.trimStart) * 1.1, file: `${take.title}${suffix}.mp4` }];
    }
    take.status = "en-cours";
    this.#pump();
  }

  cancel(id: number) {
    this.jobs = this.jobs.map((j) => (j.id === id ? { ...j, status: "annule" } : j));
    this.#pump();
  }
  clearDone() { this.jobs = this.jobs.filter((j) => j.status === "attente" || j.status === "rendu"); }

  #running = false;
  #pump() {
    if (this.#running) return;
    const job = this.jobs.find((j) => j.status === "attente");
    if (!job) return;
    this.#running = true;
    job.status = "rendu";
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
