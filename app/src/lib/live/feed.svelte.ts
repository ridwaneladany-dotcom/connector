// Flux réel de l'iPhone (pont temporaire Phase 1 → Phase 2).
// Se connecte au relais de la Phase 0 (tools/spike-relay, ws://localhost:8080), décode le H.264
// avec WebCodecs (WebView2) et dessine chaque image sur les <canvas> abonnés.
// Si le relais n'est pas lancé, l'interface reste en simulation.
// En Phase 2, ce module sera remplacé par le cœur Rust (même rôle : fournir des images + un état).

export type Facing = "back" | "front";
const RELAY = "ws://localhost:8080/ws?role=viewer";

class LiveFeed {
  relay = $state<"off" | "connecting" | "on">("off");
  phone = $state(false); // un iPhone envoie des images
  width = $state(0);
  height = $state(0);
  codec = $state("");
  latency = $state(0);
  fps = $state(0);
  bitrate = $state(0);
  facing = $state<Facing>("back");
  zoom = $state(1); // zoom demandé (0,5 → 3)
  digital = $state(1); // part du zoom à faire en recadrage côté PC (si l'iPhone n'a pas de zoom natif)
  native = $state(false);
  qmode = $state<"equilibre" | "max">("equilibre");
  device = $state("");
  raw = $state("");
  receiving = $state(false); // images reçues dans les 2 dernières secondes

  #ws: WebSocket | null = null;
  #decoder: VideoDecoder | null = null;
  #waitingKey = true;
  #canvases = new Map<HTMLCanvasElement, number>(); // canvas → échelle (fond flou : petite image)
  #pending = new Map<number, number>();
  #frames = 0; #bytes = 0; #lats: number[] = []; #lastFrame = 0;
  #started = false;

  get live() { return this.relay === "on" && this.phone && this.receiving; }
  get portrait() { return this.height > this.width; }

  start() {
    if (this.#started || typeof window === "undefined" || !("VideoDecoder" in window)) return;
    this.#started = true;
    (window as unknown as { __liveFeed: LiveFeed }).__liveFeed = this; // diagnostic
    this.#connect();
    setInterval(() => {
      this.fps = this.#frames; this.bitrate = +(this.#bytes * 8 / 1e6).toFixed(1);
      const s = [...this.#lats].sort((a, b) => a - b);
      if (s.length) this.latency = Math.round(s[Math.floor(s.length / 2)]);
      this.#frames = 0; this.#bytes = 0; this.#lats = [];
      this.receiving = performance.now() - this.#lastFrame < 2000;
    }, 1000);
  }

  /** Abonne un canvas aux images. `scale` < 1 : image réduite (ex. fond flou), beaucoup moins coûteuse. */
  attach(c: HTMLCanvasElement, scale = 1) {
    const resume = this.#canvases.size === 0;
    this.#canvases.set(c, scale);
    if (resume) { this.#waitingKey = true; this.requestKeyframe(); }
    return () => { this.#canvases.delete(c); };
  }
  requestKeyframe() { this.#send({ t: "keyframe" }); }
  setZoom(z: number) { this.#send({ t: "zoom", v: z }); }
  setFacing(f: Facing) { this.#send({ t: "facing", v: f }); }
  setQuality(q: "equilibre" | "max") { this.#send({ t: "quality", v: q }); }

  #send(m: object) { if (this.#ws?.readyState === 1) this.#ws.send(JSON.stringify(m)); }
  send(m: object) { this.#send(m); }
  #listeners = new Set<(m: any) => void>();
  #packetListeners = new Set<(p: { key: boolean; cap: number; data: Uint8Array }) => void>();
  /** Paquets H.264 bruts reçus (Annex B), pour l'enregistrement sans ré-encodage. */
  onPacket(fn: (p: { key: boolean; cap: number; data: Uint8Array }) => void) { this.#packetListeners.add(fn); return () => this.#packetListeners.delete(fn); }
  /** Messages texte venant de l'iPhone (ex. rec-started, rec-progress, rec-done). */
  on(fn: (m: any) => void) { this.#listeners.add(fn); return () => this.#listeners.delete(fn); }

  #connect() {
    this.relay = "connecting";
    const ws = new WebSocket(RELAY);
    ws.binaryType = "arraybuffer";
    this.#ws = ws;
    ws.onopen = () => { this.relay = "on"; };
    ws.onclose = () => { this.relay = "off"; this.phone = false; setTimeout(() => this.#connect(), 2000); };
    ws.onmessage = (e) => (typeof e.data === "string" ? this.#onText(e.data) : this.#onPacket(e.data));
  }

  #onText(text: string) {
    const m = JSON.parse(text);
    for (const fn of this.#listeners) fn(m);
    if (m.t === "phone") { this.phone = m.connected; if (!m.connected) this.receiving = false; }
    if (m.t === "config") {
      this.phone = true;
      this.codec = m.codec; this.width = m.width; this.height = m.height;
      this.facing = m.facing === "front" ? "front" : "back";
      this.zoom = m.zoom ?? 1; this.digital = m.digital ?? 1; this.native = !!m.native; if (m.qmode) this.qmode = m.qmode; this.device = m.device ?? ""; this.raw = `${m.raw ?? ""} · zoom ${m.zmin ?? "?"}–${m.zmax ?? "?"} · caméras : ${m.cams ?? "?"}`;
      this.#makeDecoder();
    }
  }

  #makeDecoder() {
    try { this.#decoder?.close(); } catch {}
    this.#decoder = new VideoDecoder({
      output: (frame) => {
        const cap = this.#pending.get(frame.timestamp); this.#pending.delete(frame.timestamp);
        for (const [c, k] of this.#canvases) {
          const w = Math.max(2, Math.round(frame.displayWidth * k)), h = Math.max(2, Math.round(frame.displayHeight * k));
          if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
          c.getContext("2d")?.drawImage(frame, 0, 0, w, h);
        }
        frame.close();
        if (cap) this.#lats.push(Date.now() - cap);
      },
      error: () => { this.#waitingKey = true; setTimeout(() => this.#makeDecoder(), 0); },
    });
    this.#decoder.configure({ codec: this.codec, optimizeForLatency: true, hardwareAcceleration: "prefer-hardware" });
    this.#waitingKey = true;
    this.requestKeyframe();
  }

  #onPacket(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    const key = dv.getUint8(1) === 1, cap = dv.getFloat64(2), ts = dv.getFloat64(10);
    this.#bytes += buf.byteLength;
    // « connecté » dès qu'un paquet arrive (indépendant du décodage)
    this.#frames++; this.#lastFrame = performance.now();
    if (!this.receiving) this.receiving = true;
    if (this.#packetListeners.size) { const data = new Uint8Array(buf, 18); for (const fn of this.#packetListeners) fn({ key, cap, data }); }
    if (!this.#decoder || this.#decoder.state !== "configured") return;
    // personne n'affiche la caméra : on ne décode pas (gros gain CPU / GPU) ; reprise sur la prochaine image clé
    if (this.#canvases.size === 0) { this.#waitingKey = true; return; }
    if (this.#waitingKey && !key) return;
    this.#waitingKey = false;
    this.#pending.set(ts, cap);
    if (this.#pending.size > 90) this.#pending.delete(this.#pending.keys().next().value!);
    this.#decoder.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: ts, data: new Uint8Array(buf, 18) }));
  }
}

export const liveFeed = new LiveFeed();
