import { liveFeed } from "$lib/live/feed.svelte";

// Audio RÉEL (PRD F3) : vrais micros Windows, vrai niveau, gain / niveau automatique / réduction du bruit
// appliqués par une chaîne Web Audio, test 5 s avec réécoute. Le Studio enregistre ce micro traité.

export interface AudioDevice { id: string; name: string; detail: string; kind: "pc" | "usb" | "iphone"; disabled?: boolean }

const KEY = "connector.audio";

class AudioEngine {
  devices = $state<AudioDevice[]>([]);
  selected = $state("default");
  gains = $state<Record<string, number>>({});
  agc = $state(true);
  noise = $state(true);
  systemSound = $state(false);
  level = $state(0); // 0..1
  peak = $state(0);
  active = $state(false); // un micro est ouvert et envoie du son
  error = $state("");
  testState = $state<"idle" | "recording" | "playing">("idle");
  testProgress = $state(0);
  #testUrl: string | null = null;
  #phoneLevelAt = 0;
  get isPhone() { return this.selected === "iphone"; }

  #users = 0;
  #ctx: AudioContext | null = null;
  #stream: MediaStream | null = null;
  #gain: GainNode | null = null;
  #comp: DynamicsCompressorNode | null = null;
  #makeup: GainNode | null = null;
  #analyser: AnalyserNode | null = null;
  #dest: MediaStreamAudioDestinationNode | null = null;
  #raf = 0;

  constructor() {
    if (typeof window === "undefined") return;
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "{}");
      if (s.selected) this.selected = s.selected;
      if (s.gains) this.gains = s.gains;
      if (typeof s.agc === "boolean") this.agc = s.agc;
      if (typeof s.noise === "boolean") this.noise = s.noise;
    } catch {}
    navigator.mediaDevices?.addEventListener?.("devicechange", () => this.refreshDevices(true));
    // micro de l'iPhone : niveau envoyé par le téléphone
    liveFeed.on((m) => {
      if (m.t === "alevel" && this.isPhone) { this.level = this.level * 0.5 + m.v * 0.5; this.peak = Math.max(this.level, this.peak - 0.02); this.active = true; this.#phoneLevelAt = performance.now(); }
      if (m.t === "audio-error") this.error = `iPhone : ${m.error}`;
    });
    setInterval(() => { if (this.isPhone && performance.now() - this.#phoneLevelAt > 1500) { this.active = false; this.level = 0; } }, 500);
    // l'option iPhone devient disponible quand l'iPhone est connecté
    $effect.root(() => { $effect(() => {
      const live = liveFeed.live;
      const d = this.devices.find((x) => x.id === "iphone");
      if (d) d.disabled = !live;
      if (d) d.detail = live ? "Micro de l'iPhone · Studio uniquement" : "Connecte l'iPhone pour l'utiliser";
    }); });
  }
  #save() { try { localStorage.setItem(KEY, JSON.stringify({ selected: this.selected, gains: this.gains, agc: this.agc, noise: this.noise })); } catch {} }

  get current() { return this.devices.find((d) => d.id === this.selected); }
  get gain() { return this.gains[this.selected] ?? 0; }
  get db() { return this.level <= 0 ? -60 : Math.round(-60 + this.level * 60); }
  get zone(): "bas" | "ideal" | "sature" { return this.level < 0.55 ? "bas" : this.level > 0.92 ? "sature" : "ideal"; }
  /** Micro traité (gain, niveau auto…) à enregistrer. */
  get processedStream(): MediaStream | null { return this.#dest?.stream ?? null; }

  async refreshDevices(reopen = false) {
    try {
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      const devices: AudioDevice[] = list
        .filter((d) => d.deviceId !== "communications")
        .map((d) => ({
          id: d.deviceId,
          name: d.deviceId === "default" ? `Par défaut — ${d.label.replace(/^(Par défaut|Default) - /i, "")}` : d.label || "Micro",
          detail: /usb|wireless|sans fil|bluetooth|rode|dji|hollyland|boya/i.test(d.label) ? "Micro externe" : /array|réseau|intégr|realtek|internal/i.test(d.label) ? "Micro intégré du PC" : "Entrée audio",
          kind: /usb|wireless|sans fil|bluetooth|rode|dji|hollyland|boya/i.test(d.label) ? "usb" : "pc",
        }));
      devices.push({ id: "iphone", name: "iPhone 13", detail: liveFeed.live ? "Micro de l'iPhone · Studio uniquement" : "Connecte l'iPhone pour l'utiliser", kind: "iphone", disabled: !liveFeed.live });
      this.devices = devices;
      if (!devices.some((d) => d.id === this.selected && !d.disabled)) this.selected = devices[0]?.id ?? "default";
      if (reopen && this.#users) await this.#open();
    } catch (e) { this.error = (e as Error).message; }
  }

  /** Les écrans qui affichent un niveau appellent acquire() / release(). */
  async acquire() {
    this.#users++;
    if (this.#users === 1) { await this.#open(); await this.refreshDevices(); }
  }
  release() {
    this.#users = Math.max(0, this.#users - 1);
    if (!this.#users) this.#close();
  }

  async select(id: string) {
    if (this.devices.find((d) => d.id === id)?.disabled) return;
    if (this.isPhone && id !== "iphone") liveFeed.send({ t: "audio-monitor", on: false });
    this.selected = id; this.#save();
    if (this.#users) await this.#open();
  }
  setGain(db: number) { this.gains = { ...this.gains, [this.selected]: db }; this.#save(); this.#applyChain(); }
  setAgc(v: boolean) { this.agc = v; this.#save(); this.#applyChain(); }
  async setNoise(v: boolean) { this.noise = v; this.#save(); if (this.#users) await this.#open(); }

  async #open() {
    this.#close(false);
    this.error = "";
    if (this.isPhone) { liveFeed.send({ t: "audio-monitor", on: true }); return; }
    try {
      this.#stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: this.selected === "default" ? undefined : { exact: this.selected }, echoCancellation: false, noiseSuppression: this.noise, autoGainControl: false, channelCount: 1 },
      });
      this.#ctx ??= new AudioContext({ latencyHint: "interactive" });
      if (this.#ctx.state === "suspended") await this.#ctx.resume();
      const src = this.#ctx.createMediaStreamSource(this.#stream);
      this.#gain = this.#ctx.createGain();
      this.#comp = this.#ctx.createDynamicsCompressor();
      this.#makeup = this.#ctx.createGain();
      this.#analyser = this.#ctx.createAnalyser();
      this.#analyser.fftSize = 1024;
      this.#dest = this.#ctx.createMediaStreamDestination();
      src.connect(this.#gain).connect(this.#comp).connect(this.#makeup).connect(this.#analyser);
      this.#makeup.connect(this.#dest);
      this.#applyChain();
      this.active = true;
      this.#stream.getAudioTracks()[0]?.addEventListener("ended", () => { this.active = false; this.level = 0; });
      this.#loop();
    } catch (e) {
      this.active = false; this.level = 0;
      this.error = (e as Error).name === "NotFoundError" || (e as Error).name === "OverconstrainedError" ? "Ce micro n'est pas branché." : `Micro indisponible : ${(e as Error).message}`;
    }
  }
  #applyChain() {
    if (!this.#gain || !this.#comp || !this.#makeup) return;
    this.#gain.gain.value = Math.pow(10, this.gain / 20);
    // « niveau automatique » : compresseur doux + gain de rattrapage (remonte une voix faible sans saturer)
    const c = this.#comp;
    if (this.agc) { c.threshold.value = -30; c.knee.value = 12; c.ratio.value = 4; c.attack.value = 0.005; c.release.value = 0.25; this.#makeup.gain.value = Math.pow(10, 10 / 20); }
    else { c.threshold.value = 0; c.knee.value = 0; c.ratio.value = 1; this.#makeup.gain.value = 1; }
  }
  #loop() {
    cancelAnimationFrame(this.#raf);
    const buf = new Float32Array(this.#analyser!.fftSize);
    const tick = () => {
      if (!this.#analyser) return;
      this.#analyser.getFloatTimeDomainData(buf);
      let sum = 0, pk = 0;
      for (const v of buf) { sum += v * v; pk = Math.max(pk, Math.abs(v)); }
      const rms = Math.sqrt(sum / buf.length);
      const db = 20 * Math.log10(Math.max(rms, 1e-6)); // −120 … 0
      const lvl = Math.min(1, Math.max(0, (db + 60) / 60));
      this.level = this.level * 0.6 + lvl * 0.4; // lissage
      this.peak = Math.max(Math.min(1, Math.max(0, (20 * Math.log10(Math.max(pk, 1e-6)) + 60) / 60)), this.peak - 0.01);
      this.#raf = requestAnimationFrame(tick);
    };
    this.#raf = requestAnimationFrame(tick);
  }
  #close(all = true) {
    if (this.isPhone) liveFeed.send({ t: "audio-monitor", on: false });
    cancelAnimationFrame(this.#raf);
    this.#stream?.getTracks().forEach((t) => t.stop());
    this.#stream = null; this.#analyser = null; this.#gain = null; this.#comp = null; this.#makeup = null; this.#dest = null;
    this.active = false; this.level = 0; this.peak = 0;
    if (all) { this.#ctx?.close(); this.#ctx = null; }
  }

  // ----- test 5 s -----
  async runTest() {
    if (this.testState !== "idle" || !this.processedStream) return;
    const rec = new MediaRecorder(this.processedStream);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = () => {
      if (this.#testUrl) URL.revokeObjectURL(this.#testUrl);
      this.#testUrl = URL.createObjectURL(new Blob(parts, { type: rec.mimeType }));
      this.replay();
    };
    this.testState = "recording"; this.testProgress = 0;
    rec.start();
    const t0 = performance.now();
    const step = () => {
      if (this.testState !== "recording") { if (rec.state !== "inactive") rec.stop(); return; }
      this.testProgress = Math.min(1, (performance.now() - t0) / 5000);
      if (this.testProgress >= 1) { rec.stop(); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  #player: HTMLAudioElement | null = null;
  replay() {
    if (!this.#testUrl) return;
    this.#player?.pause();
    this.#player = new window.Audio(this.#testUrl);
    this.testState = "playing"; this.testProgress = 0;
    this.#player.ontimeupdate = () => { if (this.#player?.duration) this.testProgress = this.#player.currentTime / this.#player.duration; };
    this.#player.onended = () => { this.testState = "idle"; this.testProgress = 1; };
    this.#player.play().catch(() => (this.testState = "idle"));
  }
  get hasTest() { return !!this.#testUrl; }
  stopTest() { this.#player?.pause(); this.testState = "idle"; this.testProgress = 0; }
}

export const audio = new AudioEngine();
