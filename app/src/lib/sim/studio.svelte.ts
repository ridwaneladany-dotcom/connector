// Studio simulé (PRD F4, F4b, F5).
import { defaultSettings, type Format, type LayoutId, type LayoutSettings } from "$lib/layouts";
import { library } from "./library.svelte";
import { toasts } from "./toast.svelte";
import { goto } from "$app/navigation";

export type RecState = "idle" | "countdown" | "recording" | "paused";
export interface ZoomState { active: boolean; x: number; y: number; factor: number }
export interface Scene { id: number; name: string; layout: LayoutId; settings: LayoutSettings }

let sceneId = 0;
const scene = (name: string, layout: LayoutId, over: Partial<LayoutSettings> = {}): Scene =>
  ({ id: ++sceneId, name, layout, settings: { ...defaultSettings, ...over } });

const SAMPLE_SCRIPT = `Salut tout le monde !

Aujourd'hui, je vous montre comment j'enregistre mes vidéos avec Connector : mon iPhone devient ma caméra, et je partage mon écran en même temps.

Regardez : quand je veux montrer un détail, je fais Ctrl + clic droit, et l'image zoome exactement là où je clique.

Je peux aussi changer de scène pendant la prise : face caméra pour l'intro, la bulle pour la démo, et l'écran large pour les explications.

Allez, on passe au code.`;

class Studio {
  format = $state<Format>("16:9");
  scenes = $state<Scene[]>([
    scene("Intro", "toi-seul"),
    scene("Démo", "bulle"),
    scene("Explication", "ecran-large"),
    scene("Conclusion", "toi-grand"),
  ]);
  activeId = $state(2);

  source = $state<"ecran-1" | "ecran-2" | "fenetre" | "zone">("ecran-1");
  zoomOnClick = $state(true);
  zoomFactor = $state(1.8);
  zoomIdle = $state(4);
  smoothCursor = $state(true);
  excludeSelf = $state(true);
  countdown = $state(true);

  // Prompteur (F4b)
  prompter = $state({ enabled: false, text: SAMPLE_SCRIPT, speed: 1, size: 30, mirror: false, running: false, position: 0 });

  rec = $state<RecState>("idle");
  count = $state(3);
  elapsed = $state(0);
  zoom = $state<ZoomState>({ active: false, x: 0.5, y: 0.5, factor: 1.8 });
  layoutChanges = $state<{ t: number; layout: LayoutId }[]>([]);
  zoomEvents = $state(0);

  #timer: ReturnType<typeof setInterval> | null = null;
  #zoomTimer: ReturnType<typeof setTimeout> | null = null;

  // ----- scène active -----
  get active(): Scene { return this.scenes.find((s) => s.id === this.activeId) ?? this.scenes[0]; }
  get layout(): LayoutId { return this.active.layout; }
  set layout(l: LayoutId) { this.active.layout = l; this.#log(); }
  get settings(): LayoutSettings { return this.active.settings; }
  set settings(s: LayoutSettings) { this.active.settings = s; }

  get estimatedSizePerMin() { return this.format === "16:9" ? 155e6 : 140e6; } // ≈ 9 Go/h toutes pistes

  setScene(id: number) {
    if (id === this.activeId) return;
    this.activeId = id;
    this.zoom = { ...this.zoom, active: false };
    this.#log();
  }
  setSceneByIndex(i: number) { const s = this.scenes[i]; if (s) this.setScene(s.id); }
  setLayout(id: LayoutId) { this.layout = id; }
  addScene() {
    const s = scene(`Scène ${this.scenes.length + 1}`, this.layout, { ...$state.snapshot(this.settings) });
    this.scenes = [...this.scenes, s];
    this.setScene(s.id);
  }
  removeScene(id: number) {
    if (this.scenes.length <= 1) return;
    const i = this.scenes.findIndex((s) => s.id === id);
    this.scenes = this.scenes.filter((s) => s.id !== id);
    if (this.activeId === id) this.activeId = this.scenes[Math.max(0, i - 1)].id;
  }
  #log() {
    if (this.rec === "recording" || this.rec === "paused") this.layoutChanges = [...this.layoutChanges, { t: this.elapsed, layout: this.layout }];
  }

  // ----- enregistrement -----
  start() {
    if (this.rec !== "idle") return;
    this.elapsed = 0; this.layoutChanges = [{ t: 0, layout: this.layout }]; this.zoomEvents = 0;
    if (!this.countdown) return this.#begin();
    this.rec = "countdown"; this.count = 3;
    const step = () => {
      if (this.rec !== "countdown") return;
      if (this.count <= 1) return this.#begin();
      this.count--; setTimeout(step, 1000);
    };
    setTimeout(step, 1000);
  }
  #begin() {
    this.rec = "recording";
    if (this.prompter.enabled) { this.prompter.position = 0; this.prompter.running = true; }
    this.#timer = setInterval(() => { if (this.rec === "recording") this.elapsed += 0.1; }, 100);
  }
  togglePause() {
    if (this.rec === "recording") { this.rec = "paused"; this.prompter.running = false; }
    else if (this.rec === "paused") { this.rec = "recording"; if (this.prompter.enabled) this.prompter.running = true; }
  }
  cancelCountdown() { if (this.rec === "countdown") this.rec = "idle"; }
  stop() {
    if (this.rec === "countdown") { this.rec = "idle"; return; }
    if (this.rec === "idle") return;
    if (this.#timer) clearInterval(this.#timer);
    const dur = Math.max(1, this.elapsed);
    this.rec = "idle";
    this.prompter.running = false;
    const take = library.addFromStudio({ duration: dur, format: this.format, layout: this.layout, changes: this.layoutChanges, zooms: this.zoomEvents });
    this.elapsed = 0;
    toasts.show("success", "Prise enregistrée", `${take.title} · pistes séparées prêtes`, { label: "Ouvrir", run: () => goto(`/editeur/${take.id}`) });
  }
  toggle() { if (this.rec === "idle") this.start(); else this.stop(); }

  // ----- zoom au clic (F5.1 – F5.3) -----
  triggerZoom(x: number, y: number) {
    if (!this.zoomOnClick) return;
    if (this.zoom.active) { this.zoom = { ...this.zoom, active: false }; return; }
    this.zoom = { active: true, x, y, factor: this.zoomFactor };
    if (this.rec === "recording") this.zoomEvents++;
    this.#armIdle();
  }
  followCursor(x: number, y: number) {
    if (!this.zoom.active) return;
    const dx = x - this.zoom.x, dy = y - this.zoom.y;
    if (Math.abs(dx) > 0.12 || Math.abs(dy) > 0.12) this.zoom = { ...this.zoom, x: this.zoom.x + dx * 0.5, y: this.zoom.y + dy * 0.5 };
    this.#armIdle();
  }
  #armIdle() {
    if (this.#zoomTimer) clearTimeout(this.#zoomTimer);
    this.#zoomTimer = setTimeout(() => (this.zoom = { ...this.zoom, active: false }), this.zoomIdle * 1000);
  }
}

export const studio = new Studio();
