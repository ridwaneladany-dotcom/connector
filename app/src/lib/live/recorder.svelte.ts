// Enregistrement réel du Studio (pont avant le cœur Rust, Phase 5).
//
// Une prise = des pistes séparées, envoyées en continu au relais (tools/spike-relay → recordings/<ID>/) :
//   camera.mp4  flux H.264 de l'iPhone écrit tel quel par le PC (aucun ré-encodage, finalisation instantanée).
//               Le « master » enregistré sur l'iPhone via Safari a été testé puis abandonné (revue n°4) :
//               iPhone brûlant, envoi de plusieurs minutes, images noires.
//   ecran.mp4   capture de l'écran du PC, H.264 matériel, 1 image clé / s (encode.ts) — WebM en secours
//   micro.mp4   micro du PC en AAC (si la source audio choisie n'est pas l'iPhone) — WebM en secours
//   take.json   métadonnées : horodatages (synchro), scènes / mises en page, zooms, format, réglages
import { liveFeed } from "./feed.svelte";
import { H264Mp4Writer } from "./h264mux";
import { ScreenTrackWriter, MicTrackWriter, webcodecsRecording } from "./encode";
import { log } from "$lib/log.svelte";

const API = "http://localhost:8080/api";

/** Envoi séquentiel des morceaux d'un fichier. */
class Uploader {
  queue: Blob[] = [];
  seq = 0;
  sent = 0;
  busy = false;
  idle: Promise<void> = Promise.resolve();
  #resolve: (() => void) | null = null;
  constructor(public take: string, public file: string) {}
  push(b: Blob) { this.queue.push(b); this.#pump(); }
  async #pump() {
    if (this.busy) return;
    this.busy = true;
    this.idle = new Promise((r) => (this.#resolve = r));
    while (this.queue.length) {
      const b = this.queue[0];
      try {
        const r = await fetch(`${API}/upload?take=${this.take}&file=${this.file}&seq=${this.seq}`, { method: "POST", body: b });
        if (!r.ok) throw new Error(String(r.status));
        this.queue.shift(); this.seq++; this.sent += b.size;
      } catch { await new Promise((r) => setTimeout(r, 800)); }
    }
    this.busy = false;
    this.#resolve?.();
  }
}

function pickMime(kind: "video" | "audio") {
  // écran : H.264 en MP4 d'abord (encodeur matériel Intel Quick Sync quand Windows le fournit), sinon VP9
  const list = kind === "video"
    ? ["video/mp4;codecs=avc1.640033", "video/mp4;codecs=avc1.4d0033", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
    : ["audio/webm;codecs=opus", "audio/webm"];
  return list.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
}

export interface TakeMeta {
  id: string;
  title: string;
  startedAt: number;
  duration: number;
  format: string;
  tracks: Record<string, { file: string; startedAt?: number; mime?: string; width?: number; height?: number }>;
  timeline: { scenes: { t: number; layout: string; settings: unknown; name: string }[]; zooms: { start: number; end: number; x: number; y: number; factor: number }[]; overlay?: unknown };
  status: "brut";
}

class StudioRecorder {
  available = $state(false);   // relais joignable
  screen = $state<MediaStream | null>(null);
  phase = $state<"idle" | "recording" | "finalizing">("idle");
  phoneSent = $state(0);
  phonePending = $state(0);
  error = $state("");
  lastDir = $state("");

  #take = "";
  #meta: TakeMeta | null = null;
  #recs: MediaRecorder[] = [];
  #ups: Uploader[] = [];
  #mic: MediaStream | null = null;
  #cam: H264Mp4Writer | null = null;
  #writers: { key: string; file: string; w: ScreenTrackWriter | MicTrackWriter; mime: string; width?: number; height?: number }[] = [];
  #offPacket: (() => void) | null = null;
  camFrames = $state(0);

  constructor() {
    if (typeof window === "undefined") return;
    const ping = () => fetch(`${API}/takes`).then((r) => r.json()).then((d) => { this.available = true; this.lastDir = d.dir; }).catch(() => (this.available = false));
    ping(); setInterval(ping, 5000);
  }

  /** Demande à Windows quel écran / quelle fenêtre capturer. */
  async pickScreen(withSystemAudio = false) {
    this.error = "";
    try {
      this.screen?.getTracks().forEach((t) => t.stop());
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: withSystemAudio });
      s.getVideoTracks()[0].addEventListener("ended", () => { log("warn", "La capture d'écran s'est arrêtée"); if (this.screen === s) this.screen = null; });
      this.screen = s;
      const v = s.getVideoTracks()[0];
      log("info", `Écran choisi : ${v?.label} ${v?.getSettings().width}×${v?.getSettings().height}`);
      return true;
    } catch (e) {
      this.error = (e as Error).name === "NotAllowedError" ? "Capture d'écran refusée." : `Capture d'écran impossible : ${(e as Error).message}`;
      log("error", `getDisplayMedia : ${(e as Error).name} ${(e as Error).message}`);
      return false;
    }
  }
  stopScreen() { this.screen?.getTracks().forEach((t) => t.stop()); this.screen = null; }

  #phoneAudio: Promise<void> | null = null;
  #phoneAudioDone: (() => void) | null = null;

  async start(opts: { title: string; format: string; mic: MediaStream | null; phoneMic?: boolean }) {
    if (this.phase !== "idle") return false;
    this.error = "";
    this.#take = `prise-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
    const now = Date.now();
    this.#meta = { id: this.#take, title: opts.title, startedAt: now, duration: 0, format: opts.format, tracks: {}, timeline: { scenes: [], zooms: [] }, status: "brut" };
    this.#recs = []; this.#ups = []; this.#writers = [];
    this.phoneSent = 0; this.phonePending = 0;

    // 1. iPhone : le flux reçu est écrit tel quel en MP4 (le téléphone augmente son débit pendant la prise)
    if (liveFeed.live) {
      const up = new Uploader(this.#take, "camera.mp4");
      let expect = 0;
      const w = new H264Mp4Writer(liveFeed.width, liveFeed.height, (data, pos) => {
        if (pos !== expect) console.warn("mp4 : écriture non séquentielle", pos, expect);
        expect = pos + data.length;
        up.push(new Blob([data.slice()]));
      });
      this.#cam = w; this.camFrames = 0;
      this.#offPacket = liveFeed.onPacket((p) => {
        // téléphone tourné pendant la prise : on garde le cadrage du début (pas d'image déformée)
        if (liveFeed.width !== w.width || liveFeed.height !== w.height) return;
        if (w.push(p.data, p.key, p.cap)) this.camFrames = w.frames;
      });
      this.#ups.push(up);
      liveFeed.send({ t: "rec-start", take: this.#take });
      liveFeed.requestKeyframe();
    }

    // 2. écran du PC (texte net : débit élevé)
    if (this.screen && this.screen.getVideoTracks()[0]?.readyState === "live") {
      if (!(await this.#encodeScreen(this.screen.getVideoTracks()[0]))) this.#record(this.screen, "ecran", "video", 16_000_000);
    }
    else log("warn", `Écran non enregistré : ${this.screen ? "la capture s'est arrêtée" : "aucun écran choisi"}`);
    // 3. micro du PC
    if (opts.phoneMic && liveFeed.live) {
      // micro de l'iPhone : enregistré par le téléphone, envoyé au PC au fil de l'eau
      this.#phoneAudio = new Promise((r) => (this.#phoneAudioDone = r));
      const take = this.#take;
      const off = liveFeed.on((m) => {
        if (m.take !== take) return;
        if (m.t === "audio-started" && this.#meta) this.#meta.tracks.micro = { file: m.file, startedAt: m.startedAt, mime: m.mime };
        if (m.t === "audio-done" || m.t === "audio-error") { if (m.t === "audio-error") log("error", `Micro iPhone : ${m.error}`); this.#phoneAudioDone?.(); off(); }
      });
      liveFeed.send({ t: "audio-rec", take });
      log("info", "Piste micro : micro de l'iPhone");
    } else if (opts.mic) {
      const t = opts.mic.getAudioTracks()[0];
      if (!t || !(await this.#encodeMic(t))) this.#record(opts.mic, "micro", "audio", 0);
    }
    else log("warn", "Aucun micro actif : la prise sera sans son");
    this.phase = "recording";
    return true;
  }

  /** Écran en H.264 MP4 (WebCodecs). Retourne false si indisponible (repli MediaRecorder). */
  async #encodeScreen(track: MediaStreamTrack) {
    if (!webcodecsRecording()) return false;
    const up = new Uploader(this.#take, "ecran.mp4");
    try {
      const w = await ScreenTrackWriter.create(track, (d, _pos) => up.push(new Blob([d.slice()])));
      if (!w) return false;
      this.#writers.push({ key: "ecran", file: "ecran.mp4", w, mime: `video/mp4;codecs=${w.codec}`, width: w.width, height: w.height });
      this.#ups.push(up);
      return true;
    } catch (e) { log("error", `Encodeur écran indisponible : ${(e as Error).message}`); return false; }
  }
  /** Micro en AAC MP4 (WebCodecs). */
  async #encodeMic(track: MediaStreamTrack) {
    if (!webcodecsRecording()) return false;
    const up = new Uploader(this.#take, "micro.mp4");
    try {
      const w = await MicTrackWriter.create(track, (d, _pos) => up.push(new Blob([d.slice()])));
      if (!w) return false;
      this.#writers.push({ key: "micro", file: "micro.mp4", w, mime: `audio/mp4;codecs=${w.codec}` });
      this.#ups.push(up);
      return true;
    } catch (e) { log("error", `Encodeur micro indisponible : ${(e as Error).message}`); return false; }
  }

  #record(stream: MediaStream, key: string, kind: "video" | "audio", bps: number) {
    const mime = pickMime(kind);
    const file = `${key}.${mime.startsWith("video/mp4") ? "mp4" : "webm"}`;
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, ...(bps ? { videoBitsPerSecond: bps } : { audioBitsPerSecond: 192_000 }) });
    } catch (e) { log("error", `Enregistrement ${key} impossible (${mime}) : ${(e as Error).message}`); this.error = `Enregistrement ${key} impossible`; return; }
    rec.onerror = (e) => log("error", `Enregistreur ${key} : ${(e as ErrorEvent).message ?? "erreur"}`);
    log("info", `Piste ${key} : ${mime}${bps ? `, ${bps / 1e6} Mb/s` : ""}`);
    const up = new Uploader(this.#take, file);
    rec.ondataavailable = (e) => { if (e.data.size) up.push(e.data); };
    rec.onstart = () => {
      const v = stream.getVideoTracks()[0]?.getSettings();
      this.#meta!.tracks[key] = { file, startedAt: Date.now(), mime, width: v?.width, height: v?.height };
    };
    rec.start(1000);
    this.#recs.push(rec); this.#ups.push(up);
  }

  /** Journal de la prise (appelé par le Studio). */
  logScene(t: number, layout: string, settings: unknown, name: string) { this.#meta?.timeline.scenes.push({ t, layout, settings, name }); }
  logZoom(z: { start: number; end: number; x: number; y: number; factor: number }) { this.#meta?.timeline.zooms.push(z); }
  setOverlay(o: unknown) { if (this.#meta) this.#meta.timeline.overlay = o; }

  async stop(duration: number) {
    if (this.phase !== "recording" || !this.#meta) return null;
    this.phase = "finalizing";
    liveFeed.send({ t: "rec-stop", take: this.#take });
    if (this.#phoneAudio) liveFeed.send({ t: "audio-stop", take: this.#take });
    this.#offPacket?.(); this.#offPacket = null;
    if (this.#cam) {
      this.#cam.finish();
      if (this.#cam.frames) this.#meta.tracks.camera = { file: "camera.mp4", startedAt: this.#cam.startedAt, mime: "video/mp4", width: this.#cam.width, height: this.#cam.height };
      this.#cam = null;
    }
    const stopped = this.#recs.map((r) => new Promise<void>((res) => { r.onstop = () => res(); try { r.stop(); } catch { res(); } }));
    await Promise.all(stopped);
    await Promise.all(this.#writers.map(async (x) => {
      await x.w.finish();
      if (x.w.startedAt) this.#meta!.tracks[x.key] = { file: x.file, startedAt: x.w.startedAt, mime: x.mime, width: x.width, height: x.height };
    }));
    this.#writers = [];
    await Promise.all(this.#ups.map((u) => u.idle));
    if (this.#phoneAudio) { await Promise.race([this.#phoneAudio, new Promise((r) => setTimeout(r, 15000))]); this.#phoneAudio = null; }
    this.#meta.duration = duration;
    await fetch(`${API}/take?take=${this.#take}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(this.#meta) });
    const meta = this.#meta;
    this.#meta = null;
    this.phase = "idle";
    return meta;
  }
}

export const recorder = new StudioRecorder();
export const recordingsApi = API;
