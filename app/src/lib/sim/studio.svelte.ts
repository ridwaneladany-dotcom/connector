// Studio simulé (PRD F4, F4b, F5).
import { defaultSettings, defaultOverlay, type Format, type LayoutId, type LayoutSettings, type Overlay } from "$lib/layouts";
import { library } from "./library.svelte";
import { toasts } from "./toast.svelte";
import { goto } from "$app/navigation";
import { recorder } from "$lib/live/recorder.svelte";
import { liveFeed } from "$lib/live/feed.svelte";
import { audio } from "./audio.svelte";
import { armRecordingShortcuts, cursorRel, pointerLog } from "$lib/live/hotkeys";
import { buildZooms } from "$lib/zoom";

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

  /** Logo incrusté sur toute la vidéo (toutes les scènes), mémorisé. */
  overlay = $state<Overlay>((() => { try { return { ...defaultOverlay, ...JSON.parse(localStorage.getItem("connector.overlay") || "{}") }; } catch { return { ...defaultOverlay }; } })());
  saveOverlay() {
    try { localStorage.setItem("connector.overlay", JSON.stringify(this.overlay)); } catch {}
    if (this.rec !== "idle") recorder.setOverlay($state.snapshot(this.overlay)); // logo déplacé pendant la prise
  }

  // Prompteur (F4b)
  prompter = $state({ enabled: false, text: SAMPLE_SCRIPT, speed: 1, size: 30, mirror: false, running: false, position: 0 });

  rec = $state<RecState>("idle");
  count = $state(3);
  elapsed = $state(0);
  zoom = $state<ZoomState>({ active: false, x: 0.5, y: 0.5, factor: 1.8 });
  layoutChanges = $state<{ t: number; layout: LayoutId }[]>([]);
  zoomEvents = $state(0);
  /** true si la prise en cours est réellement enregistrée (iPhone et/ou écran), false = simulation */
  real = $state(false);
  #zoomStart = 0;
  #zoomGlobal = false;
  chapters = $state(0);
  // 0.3.0 : horloge réelle (Date.now). Les minuteurs de l'interface sont fortement ralentis par Windows
  // quand la fenêtre est réduite : le chrono, les scènes et les zooms se décalaient dans la vidéo.
  #origin = 0;
  #pausedAt = 0;
  #pausedTotal = 0;
  /** Temps écoulé depuis le début de la prise (s), horloge réelle, pauses comprises (les pistes continuent). */
  now() { return this.#origin ? (Date.now() - this.#origin) / 1000 : 0; }
  #disarm: (() => Promise<void>) | null = null;
  #follow: ReturnType<typeof setInterval> | null = null;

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
  /** Déplace une scène dans la barre (glisser-déposer) ; les raccourcis Ctrl+1…9 suivent l'ordre. */
  moveScene(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= this.scenes.length || to >= this.scenes.length) return;
    const list = [...this.scenes];
    const [s] = list.splice(from, 1);
    list.splice(to, 0, s);
    this.scenes = list;
  }
  removeScene(id: number) {
    if (this.scenes.length <= 1) return;
    const i = this.scenes.findIndex((s) => s.id === id);
    this.scenes = this.scenes.filter((s) => s.id !== id);
    if (this.activeId === id) this.activeId = this.scenes[Math.max(0, i - 1)].id;
  }
  #log() {
    if (this.rec === "recording" || this.rec === "paused") {
      this.layoutChanges = [...this.layoutChanges, { t: this.elapsed, layout: this.layout }];
      if (this.real) recorder.logScene(this.now(), this.layout, $state.snapshot(this.settings), this.active.name);
    }
  }

  // ----- enregistrement -----
  start() {
    if (this.rec !== "idle") return;
    if (library.freeSpace < 1e9) { toasts.show("error", "Disque presque plein", "Moins de 1 Go libre : libère de la place ou change de dossier (Préférences)."); return; }
    if (library.freeSpace < 5e9) toasts.show("warning", "Espace disque faible", `${(library.freeSpace / 1e9).toFixed(1)} Go libres, soit environ ${Math.round(library.freeSpace / this.estimatedSizePerMin)} min d'enregistrement.`);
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
  async #begin() {
    // Enregistrement réel dès qu'il y a quelque chose à enregistrer (iPhone en direct et/ou écran capturé)
    this.real = recorder.available && (liveFeed.live || !!recorder.screen);
    if (this.real) {
      const ok = await recorder.start({
        title: `Prise du ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} à ${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`,
        format: this.format, mic: audio.isPhone ? null : audio.processedStream, phoneMic: audio.isPhone, // micro choisi (gain / niveau auto) ou micro de l'iPhone
      });
      if (!ok) this.real = false;
      else { recorder.logScene(recorder.now(), this.layout, $state.snapshot(this.settings), this.active.name); recorder.setOverlay($state.snapshot(this.overlay)); }
    }
    this.#origin = this.real ? recorder.origin : Date.now();
    this.#pausedTotal = 0; this.#pausedAt = 0; this.chapters = 0;
    this.rec = "recording";
    // pendant la prise : double-clic gauche = zoom à la souris, Ctrl+1…9 scènes, Ctrl+Maj+R arrêt
    armRecordingShortcuts({
      scene: (i) => this.setSceneByIndex(i),
      stop: () => this.stop(),
      zoom: (c) => this.triggerZoom(c.x, c.y, true),
      chapter: () => this.addChapter(),
    }, this.#origin).then((d) => (this.#disarm = d)).catch(() => {});
    if (this.prompter.enabled) { this.prompter.position = 0; this.prompter.running = true; }
    this.#timer = setInterval(() => { if (this.rec === "recording") this.elapsed = this.now() - this.#pausedTotal; }, 100);
    const disk = setInterval(async () => {
      if (this.rec === "idle") { clearInterval(disk); return; }
      await library.refreshDisk();
      if (library.freeSpace < 1e9) { clearInterval(disk); toasts.show("error", "Disque plein", "La prise a été arrêtée proprement pour ne rien perdre."); this.stop(); }
    }, 15000);
  }
  togglePause() {
    if (this.rec === "recording") { this.rec = "paused"; this.prompter.running = false; this.#pausedAt = Date.now(); }
    else if (this.rec === "paused") { this.rec = "recording"; this.#pausedTotal += (Date.now() - this.#pausedAt) / 1000; if (this.prompter.enabled) this.prompter.running = true; }
  }
  cancelCountdown() { if (this.rec === "countdown") this.rec = "idle"; }
  async stop() {
    if (this.rec === "countdown") { this.rec = "idle"; return; }
    if (this.rec === "idle") return;
    await this.#disarm?.(); this.#disarm = null;
    if (this.#timer) clearInterval(this.#timer);
    const dur = Math.max(1, this.real ? recorder.now() : this.elapsed);
    this.rec = "idle";
    this.prompter.running = false;
    if (this.zoom.active) this.#endZoom();
    if (this.real) {
      this.real = false;
      // zooms de la vidéo : calculés à partir des double-clics et de la trajectoire de la souris (horloge exacte)
      const pl = await pointerLog();
      if (pl) recorder.setPointer(pl.cursor, buildZooms(pl.clicks, pl.cursor, this.zoomFactor, this.zoomIdle, dur));
      const meta = await recorder.stop(dur);
      this.elapsed = 0;
      if (meta) {
        await library.loadReal();
        const t = library.get(meta.id), src = t?.media?.camera ?? t?.media?.screen;
        if (t && src) import("$lib/media/thumbs").then(async ({ makeThumb }) => { const u = await makeThumb(t.id, src, Math.min(3, t.duration / 3)); if (u) t.thumb = u; });
        toasts.show("success", "Prise enregistrée", `${meta.title} · pistes séparées prêtes`, { label: "Ouvrir", run: () => goto(`/editeur/${meta.id}`) });
      }
      return;
    }
    const take = library.addFromStudio({ duration: dur, format: this.format, layout: this.layout, changes: this.layoutChanges, zooms: this.zoomEvents });
    this.elapsed = 0;
    toasts.show("success", "Prise enregistrée", `${take.title} · pistes séparées prêtes`, { label: "Ouvrir", run: () => goto(`/editeur/${take.id}`) });
  }
  toggle() { if (this.rec === "idle") this.start(); else this.stop(); }

  // ----- zoom au clic (F5.1 – F5.3) -----
  triggerZoom(x: number, y: number, global = false) {
    if (!this.zoomOnClick) return;
    if (this.zoom.active) { this.#endZoom(); return; }
    this.zoom = { active: true, x, y, factor: this.zoomFactor };
    this.#zoomStart = this.real ? recorder.now() : this.elapsed;
    this.#zoomGlobal = global;
    if (this.rec === "recording") this.zoomEvents++;
    this.#armIdle();
    // zoom déclenché par raccourci : la zone suit la souris sur tout l'écran
    if (global && !this.#follow) this.#follow = setInterval(async () => {
      if (!this.zoom.active) { clearInterval(this.#follow!); this.#follow = null; return; }
      const c = await cursorRel();
      if (c) this.followCursor(c.x, c.y);
    }, 100);
  }
  #endZoom() {
    // zoom au double-clic (partout) : noté tout de suite (secours en cas de plantage), puis recalculé
    // plus finement à la fin de la prise depuis le journal de la souris
    if (this.real && this.zoom.active) recorder.logZoom({ live: this.#zoomGlobal, start: this.#zoomStart, end: recorder.now(), x: this.zoom.x, y: this.zoom.y, factor: this.zoom.factor });
    this.zoom = { ...this.zoom, active: false };
  }
  /** Aperçu du Studio seulement (la vidéo finale est calculée à part, plus finement) : la zone suit la souris. */
  #lastCursor = { x: -1, y: -1 };
  followCursor(x: number, y: number) {
    if (!this.zoom.active) return;
    // la souris bouge (même un peu) : le zoom reste (même règle que le calcul de la vidéo finale)
    if (Math.abs(x - this.#lastCursor.x) > 0.002 || Math.abs(y - this.#lastCursor.y) > 0.002) { this.#lastCursor = { x, y }; this.#armIdle(); }
    const dx = x - this.zoom.x, dy = y - this.zoom.y;
    const dead = 0.35 * 0.5 / this.zoom.factor;
    if (Math.abs(dx) > dead || Math.abs(dy) > dead) {
      this.zoom = { ...this.zoom, x: Math.abs(dx) > dead ? x - Math.sign(dx) * dead : this.zoom.x, y: Math.abs(dy) > dead ? y - Math.sign(dy) * dead : this.zoom.y };
    }
  }
  /** Chapitre (repère pour YouTube) à l'instant présent : Ctrl+Maj+M pendant la prise. */
  addChapter() {
    if (this.rec !== "recording" && this.rec !== "paused") return;
    this.chapters++;
    const name = `Chapitre ${this.chapters + 1}`;
    if (this.real) recorder.logChapter(recorder.now(), name);
    toasts.show("info", `${name} marqué`, `À ${Math.floor(this.elapsed / 60)} min ${String(Math.floor(this.elapsed % 60)).padStart(2, "0")} s — renomme-le dans l'éditeur.`, undefined, 2500);
  }
  #armIdle() {
    if (this.#zoomTimer) clearTimeout(this.#zoomTimer);
    this.#zoomTimer = setTimeout(() => this.#endZoom(), this.zoomIdle * 1000);
  }
}

export const studio = new Studio();
