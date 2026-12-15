// Enregistrement de l'écran et du micro du PC en MP4 via WebCodecs (revue n°7).
//
// Pourquoi : MediaRecorder de WebView2 ne sait pas faire de MP4 → il produisait un WebM VP9 sans durée
// ni index. Dans l'éditeur, chaque déplacement de la tête de lecture obligeait alors à relire le fichier
// depuis le début (montage lent). Ici :
//  - l'écran est encodé en H.264 par la puce graphique (Intel Quick Sync), une image clé par seconde ;
//  - le micro est encodé en AAC (Opus si AAC indisponible) ;
//  - chaque piste est un MP4 fragmenté avec index (mfra), écrit au fil de l'eau → prêt dès l'arrêt,
//    et la recherche dans la vidéo est instantanée.
import { Muxer, StreamTarget } from "mp4-muxer";
import { log } from "$lib/log.svelte";

type Sink = (data: Uint8Array, position: number) => void;
// MediaStreamTrackProcessor : disponible dans Chromium / WebView2, absent des types DOM standard.
declare const MediaStreamTrackProcessor: { new (o: { track: MediaStreamTrack; maxBufferSize?: number }): { readable: ReadableStream<VideoFrame | AudioData> } };

export const webcodecsRecording = () =>
  typeof window !== "undefined" && "VideoEncoder" in window && "AudioEncoder" in window && "MediaStreamTrackProcessor" in window;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Ajoute une image / un bloc audio encodé au MP4 en vérifiant la durée et l'horodatage.
 *  0.2.2 : depuis une mise à jour de WebView2, la capture d'écran donne des durées invalides
 *  (négatives ou absentes) ; mp4-muxer refusait alors TOUTES les images → fichier écran vide. */
const lastTs = new WeakMap<object, number>();
function addSafe(mux: Muxer<StreamTarget>, kind: "video" | "audio", chunk: EncodedVideoChunk | EncodedAudioChunk, meta?: EncodedVideoChunkMetadata | EncodedAudioChunkMetadata) {
  const data = new Uint8Array(chunk.byteLength);
  chunk.copyTo(data);
  const fallback = kind === "video" ? 33_333 : 21_333;
  let dur = chunk.duration ?? fallback;
  if (!Number.isFinite(dur) || dur <= 0 || dur > 1_000_000) dur = fallback;
  const key = mux as object, prev = lastTs.get(key) ?? -Infinity;
  let ts = Number.isFinite(chunk.timestamp) ? chunk.timestamp : prev + dur;
  if (ts <= prev) ts = prev + 1; // horodatages strictement croissants
  lastTs.set(key, ts);
  if (kind === "video") mux.addVideoChunkRaw(data, chunk.type, ts, dur, meta as EncodedVideoChunkMetadata | undefined);
  else mux.addAudioChunkRaw(data, chunk.type, ts, dur, meta as EncodedAudioChunkMetadata | undefined);
}

/** Choisit une configuration H.264 que le PC sait encoder (matériel d'abord). */
async function videoConfig(w: number, h: number, bitrate: number): Promise<VideoEncoderConfig | null> {
  const level = w * h > 1920 * 1088 ? "640033" : "640028"; // High 5.1 au-delà du 1080p, sinon High 4.0
  const base = { width: w, height: h, bitrate, framerate: 30, bitrateMode: "variable" as const, latencyMode: "quality" as const, avc: { format: "avc" as const } };
  for (const codec of [`avc1.${level}`, "avc1.4d0033", "avc1.42e033"])
    for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
      const c: VideoEncoderConfig = { ...base, codec, hardwareAcceleration };
      try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch {}
    }
  return null;
}

/** Piste vidéo (écran) : H.264, image clé chaque seconde, MP4 fragmenté.
 *  Si l'encodeur matériel tombe en panne (vu le 08/12 : fichier écran vide, seule la voix enregistrée),
 *  il est relancé automatiquement, puis remplacé par l'encodeur logiciel. Une image clé suit chaque relance. */
export class ScreenTrackWriter {
  startedAt = 0;
  frames = 0;   // images envoyées à l'encodeur
  chunks = 0;   // images réellement encodées (écrites dans le fichier)
  dropped = 0;
  restarts = 0;
  muxErrors = 0;
  failed = false;
  width = 0;
  height = 0;
  codec = "";
  #cfg: VideoEncoderConfig | null = null;
  #enc: VideoEncoder | null = null;
  #mux: Muxer<StreamTarget> | null = null;
  #reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  #done: Promise<void> = Promise.resolve();
  #track: MediaStreamTrack | null = null;
  #lastKey = -1e12;
  #t0 = -1;
  #forceKey = false;
  #watch: ReturnType<typeof setInterval> | null = null;
  #lastChunks = 0;
  #stuckSince = 0;
  #healthySince = 0;
  #encIn = 0;  // images entrées / sorties de l'encodeur actuel (remis à zéro à chaque relance)
  #encOut = 0;
  onProblem: ((msg: string) => void) | null = null;

  static async create(track: MediaStreamTrack, onData: Sink, bitrate = 14_000_000) {
    const s = track.getSettings();
    const w = even(s.width ?? 1920), h = even(s.height ?? 1080);
    const cfg = await videoConfig(w, h, bitrate);
    if (!cfg) return null;
    const me = new ScreenTrackWriter();
    me.width = w; me.height = h; me.codec = cfg.codec; me.#cfg = cfg;
    me.#mux = new Muxer({
      target: new StreamTarget({ onData }),
      video: { codec: "avc", width: w, height: h, frameRate: 30 },
      fastStart: "fragmented", minFragmentDuration: 1, firstTimestampBehavior: "offset",
    });
    me.#makeEncoder(cfg);
    log("info", `Piste ecran : H.264 ${cfg.codec} ${w}×${h}, ${bitrate / 1e6} Mb/s, ${cfg.hardwareAcceleration === "prefer-hardware" ? "encodeur matériel" : "encodeur logiciel"}`);
    me.#track = track.clone(); // copie de la piste : l'aperçu du Studio n'est jamais touché
    const proc = new MediaStreamTrackProcessor({ track: me.#track, maxBufferSize: 4 });
    me.#reader = proc.readable.getReader() as ReadableStreamDefaultReader<VideoFrame>;
    me.#done = me.#loop();
    // surveillance : des images entrent mais rien ne sort pendant 3 s → encodeur bloqué
    // 0.3.0 : un écran immobile n'envoie AUCUNE image (Windows ne capture que les changements) : ce n'est
    // pas une panne. Bloqué = des images sont entrées dans l'encodeur, mais aucune n'est sortie depuis 3 s.
    me.#watch = setInterval(() => {
      if (me.failed || !me.#enc) return;
      const waiting = me.#encIn - me.#encOut; // images envoyées à l'encodeur actuel, pas encore ressorties
      if (me.chunks !== me.#lastChunks || waiting < 5) {
        if (me.chunks !== me.#lastChunks) me.#healthySince ||= Date.now();
        if (me.#healthySince && Date.now() - me.#healthySince > 60_000) me.restarts = 0; // de nouveau sain
        me.#lastChunks = me.chunks; me.#stuckSince = 0; return;
      }
      me.#stuckSince ||= Date.now();
      me.#healthySince = 0;
      if (Date.now() - me.#stuckSince > 3000) { me.#stuckSince = 0; me.#recover(`${waiting} image(s) bloquée(s) dans l'encodeur depuis 3 s`); }
    }, 1000);
    return me;
  }

  #makeEncoder(cfg: VideoEncoderConfig) {
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        if (enc !== this.#enc || !this.#mux) return;
        this.#encOut++;
        try { addSafe(this.#mux, "video", chunk, meta); this.chunks++; }
        catch (e) { if (++this.muxErrors === 1 || this.muxErrors % 300 === 0) log("error", `MP4 écran (${this.muxErrors}) : ${(e as Error).message}`); }
      },
      error: (e) => { if (enc === this.#enc) this.#recover(e.message); },
    });
    enc.configure(cfg);
    this.#enc = enc;
    this.#encIn = 0; this.#encOut = 0;
    this.#forceKey = true;
  }

  /** Relance l'encodeur (même réglage une fois, puis logiciel). */
  #recover(why: string) {
    try { this.#enc?.close(); } catch {}
    this.#enc = null;
    if (this.restarts >= 3 || !this.#cfg) {
      this.failed = true;
      log("error", `Encodeur écran en panne (${why}) : la suite de l'écran n'est pas enregistrée`);
      this.onProblem?.("L'écran n'est plus enregistré (encodeur en panne). Arrête et relance la prise.");
      return;
    }
    this.restarts++;
    const cfg: VideoEncoderConfig = this.restarts === 1 ? this.#cfg : { ...this.#cfg, hardwareAcceleration: "prefer-software" };
    log("warn", `Encodeur écran relancé (${why}) → ${cfg.hardwareAcceleration === "prefer-software" ? "encodeur logiciel" : "même encodeur"}`);
    try { this.#makeEncoder(cfg); }
    catch (e) { this.#recover((e as Error).message); }
  }

  async #loop() {
    const r = this.#reader!;
    for (;;) {
      let res: ReadableStreamReadResult<VideoFrame>;
      try { res = await r.read(); } catch { break; }
      if (res.done || !res.value) break;
      const f = res.value;
      if (this.failed) { f.close(); continue; }
      const enc = this.#enc;
      if (!enc || enc.state !== "configured") { this.dropped++; f.close(); continue; } // relance en cours
      // PC trop chargé : on saute l'image plutôt que d'accumuler du retard (jamais de lag)
      if (enc.encodeQueueSize > 15) { this.dropped++; f.close(); continue; }
      if (this.#t0 < 0) { this.#t0 = f.timestamp; this.startedAt = Date.now(); }
      // une image clé par seconde → recherche rapide au montage ; et toujours après une relance
      const key = this.#forceKey || f.timestamp - this.#lastKey >= 1_000_000;
      if (key) { this.#lastKey = f.timestamp; this.#forceKey = false; }
      try { enc.encode(f, { keyFrame: key }); this.frames++; this.#encIn++; } catch (e) { log("error", `Écran : ${(e as Error).message}`); }
      f.close();
    }
  }

  async finish() {
    if (this.#watch) clearInterval(this.#watch);
    try { await this.#reader?.cancel(); } catch {}
    this.#track?.stop();
    await this.#done;
    try { await this.#enc?.flush(); } catch {}
    try { this.#enc?.close(); } catch {}
    this.#enc = null;
    try { this.#mux?.finalize(); } catch (e) { log("error", `MP4 écran : ${(e as Error).message}`); }
    this.#mux = null;
    if (this.dropped) log("warn", `Écran : ${this.dropped} image(s) sautée(s) (PC chargé)`);
    log(this.chunks ? "info" : "error", `Écran : ${this.chunks} image(s) enregistrée(s)${this.restarts ? `, ${this.restarts} relance(s) de l'encodeur` : ""}`);
  }
}

/** Piste audio (micro du PC) : AAC 192 kb/s (Opus sinon), MP4 fragmenté. */
export class MicTrackWriter {
  startedAt = 0;
  codec = "";
  #muxErrors = 0;
  #enc: AudioEncoder | null = null;
  #mux: Muxer<StreamTarget> | null = null;
  #reader: ReadableStreamDefaultReader<AudioData> | null = null;
  #done: Promise<void> = Promise.resolve();
  #track: MediaStreamTrack | null = null;

  static async create(track: MediaStreamTrack, onData: Sink) {
    const s = track.getSettings();
    const sampleRate = s.sampleRate ?? 48000, numberOfChannels = Math.min(2, s.channelCount ?? 1);
    let cfg: AudioEncoderConfig | null = null, kind: "aac" | "opus" = "aac";
    for (const [codec, k] of [["mp4a.40.2", "aac"], ["opus", "opus"]] as const) {
      const c = { codec, sampleRate, numberOfChannels, bitrate: 192_000 };
      try { if ((await AudioEncoder.isConfigSupported(c)).supported) { cfg = c; kind = k; break; } } catch {}
    }
    if (!cfg) return null;
    const me = new MicTrackWriter();
    me.codec = cfg.codec;
    me.#mux = new Muxer({
      target: new StreamTarget({ onData }),
      audio: { codec: kind, sampleRate, numberOfChannels },
      fastStart: "fragmented", minFragmentDuration: 1, firstTimestampBehavior: "offset",
    });
    me.#enc = new AudioEncoder({
      output: (chunk, meta) => {
        if (!me.#mux) return;
        try { addSafe(me.#mux, "audio", chunk, meta); }
        catch (e) { if (++me.#muxErrors === 1) log("error", `MP4 micro : ${(e as Error).message}`); }
      },
      error: (e) => log("error", `Encodeur micro : ${e.message}`),
    });
    me.#enc.configure(cfg);
    log("info", `Piste micro : ${kind.toUpperCase()} ${sampleRate} Hz, ${numberOfChannels} canal(aux)`);
    me.#track = track.clone();
    const proc = new MediaStreamTrackProcessor({ track: me.#track });
    me.#reader = proc.readable.getReader() as ReadableStreamDefaultReader<AudioData>;
    me.#done = me.#loop();
    return me;
  }

  async #loop() {
    const r = this.#reader!;
    for (;;) {
      let res: ReadableStreamReadResult<AudioData>;
      try { res = await r.read(); } catch { break; }
      if (res.done || !res.value) break;
      const a = res.value;
      if (!this.startedAt) this.startedAt = Date.now();
      try { if (this.#enc?.state === "configured") this.#enc.encode(a); } catch {}
      a.close();
    }
  }

  async finish() {
    try { await this.#reader?.cancel(); } catch {}
    this.#track?.stop();
    await this.#done;
    try { await this.#enc?.flush(); } catch {}
    try { this.#enc?.close(); } catch {}
    this.#enc = null;
    try { this.#mux?.finalize(); } catch (e) { log("error", `MP4 micro : ${(e as Error).message}`); }
    this.#mux = null;
  }
}
