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

/** Piste vidéo (écran) : H.264, image clé chaque seconde, MP4 fragmenté. */
export class ScreenTrackWriter {
  startedAt = 0;
  frames = 0;
  dropped = 0;
  width = 0;
  height = 0;
  codec = "";
  #enc: VideoEncoder | null = null;
  #mux: Muxer<StreamTarget> | null = null;
  #reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  #done: Promise<void> = Promise.resolve();
  #track: MediaStreamTrack | null = null;
  #lastKey = -1e12;
  #t0 = -1;

  static async create(track: MediaStreamTrack, onData: Sink, bitrate = 14_000_000) {
    const s = track.getSettings();
    const w = even(s.width ?? 1920), h = even(s.height ?? 1080);
    const cfg = await videoConfig(w, h, bitrate);
    if (!cfg) return null;
    const me = new ScreenTrackWriter();
    me.width = w; me.height = h; me.codec = cfg.codec;
    me.#mux = new Muxer({
      target: new StreamTarget({ onData }),
      video: { codec: "avc", width: w, height: h, frameRate: 30 },
      fastStart: "fragmented", minFragmentDuration: 1, firstTimestampBehavior: "offset",
    });
    me.#enc = new VideoEncoder({
      output: (chunk, meta) => me.#mux?.addVideoChunk(chunk, meta),
      error: (e) => log("error", `Encodeur écran : ${e.message}`),
    });
    me.#enc.configure(cfg);
    log("info", `Piste ecran : H.264 ${cfg.codec} ${w}×${h}, ${bitrate / 1e6} Mb/s, ${cfg.hardwareAcceleration === "prefer-hardware" ? "encodeur matériel" : "encodeur logiciel"}`);
    me.#track = track.clone(); // copie de la piste : l'aperçu du Studio n'est jamais touché
    const proc = new MediaStreamTrackProcessor({ track: me.#track, maxBufferSize: 4 });
    me.#reader = proc.readable.getReader() as ReadableStreamDefaultReader<VideoFrame>;
    me.#done = me.#loop();
    return me;
  }

  async #loop() {
    const r = this.#reader!;
    for (;;) {
      let res: ReadableStreamReadResult<VideoFrame>;
      try { res = await r.read(); } catch { break; }
      if (res.done || !res.value) break;
      const f = res.value;
      const enc = this.#enc;
      if (!enc || enc.state !== "configured") { f.close(); break; }
      // PC trop chargé : on saute l'image plutôt que d'accumuler du retard (jamais de lag)
      if (enc.encodeQueueSize > 15) { this.dropped++; f.close(); continue; }
      if (this.#t0 < 0) { this.#t0 = f.timestamp; this.startedAt = Date.now(); }
      const key = f.timestamp - this.#lastKey >= 1_000_000; // une image clé par seconde → recherche rapide au montage
      if (key) this.#lastKey = f.timestamp;
      try { enc.encode(f, { keyFrame: key }); this.frames++; } catch (e) { log("error", `Écran : ${(e as Error).message}`); }
      f.close();
    }
  }

  async finish() {
    try { await this.#reader?.cancel(); } catch {}
    this.#track?.stop();
    await this.#done;
    try { await this.#enc?.flush(); } catch {}
    try { this.#enc?.close(); } catch {}
    this.#enc = null;
    try { this.#mux?.finalize(); } catch (e) { log("error", `MP4 écran : ${(e as Error).message}`); }
    this.#mux = null;
    if (this.dropped) log("warn", `Écran : ${this.dropped} image(s) sautée(s) (PC chargé)`);
  }
}

/** Piste audio (micro du PC) : AAC 192 kb/s (Opus sinon), MP4 fragmenté. */
export class MicTrackWriter {
  startedAt = 0;
  codec = "";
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
      output: (chunk, meta) => me.#mux?.addAudioChunk(chunk, meta),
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
