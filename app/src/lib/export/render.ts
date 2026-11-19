// Export MP4 final (PRD F7) : recompose chaque image de la prise (scènes, transitions, fond, bulle,
// inversion, zooms, LUT) puis encode en H.264 avec l'encodeur matériel du PC (WebCodecs → Quick Sync),
// avec le son du micro (normalisé), dans un MP4 écrit au fil de l'eau à côté de la prise.
import { Muxer, StreamTarget } from "mp4-muxer";
import { computeFrame, defaultSettings, overlayRect, BACKGROUNDS, type Format, type LayoutSettings, type Rect } from "$lib/layouts";
import type { Take } from "$lib/sim/library.svelte";
import type { Lut } from "$lib/lut/lut.svelte";
import { LutProcessor } from "$lib/lut/processor";
import { log } from "$lib/log.svelte";

const API = "http://localhost:8080/api";
export const OUTPUT: Record<Format, { w: number; h: number; tag: string }> = {
  "16:9": { w: 1920, h: 1080, tag: "16x9" },
  "9:16": { w: 1080, h: 1920, tag: "9x16" },
  "1:1": { w: 1080, h: 1080, tag: "1x1" },
};

export interface ExportOptions { format: Format; fps: 30 | 60; quality: "standard" | "haute"; normalize: boolean; lut: Lut | null; lutIntensity: number }
export interface ExportResult { file: string; take: string; bytes: number }

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpRect = (a: Rect, b: Rect, k: number): Rect => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k), visible: a.visible || b.visible });

function video(src: string) {
  const v = document.createElement("video");
  v.crossOrigin = "anonymous"; v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = src;
  return new Promise<HTMLVideoElement>((res, rej) => { v.onloadeddata = () => res(v); v.onerror = () => rej(new Error(`lecture impossible : ${src}`)); });
}
function image(src: string) {
  // crossOrigin : sinon l'image « salit » le canvas et l'encodage vidéo est refusé
  return new Promise<HTMLImageElement | null>((res) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}
const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((r) => { if (Math.abs(v.currentTime - t) < 0.02) return r(); v.onseeked = () => r(); v.currentTime = Math.max(0, t); });

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
function drawFit(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, x: number, y: number, w: number, h: number, mode: "cover" | "contain") {
  const k = mode === "cover" ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  const dw = sw * k, dh = sh * k;
  ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

export async function exportTake(take: Take, o: ExportOptions, onProgress: (p: number, eta: number) => void, signal: AbortSignal): Promise<ExportResult> {
  const { w: W, h: H, tag } = OUTPUT[o.format];
  const file = `export-${tag}${o.fps === 60 ? "-60" : ""}.mp4`;
  const t0 = take.trimStart, t1 = take.trimEnd, dur = Math.max(0.1, t1 - t0);
  log("info", `Export ${take.id} → ${file} (${W}×${H}, ${o.fps} i/s, ${o.quality})`);

  // --- sources ---
  const cam = take.media?.camera ? await video(take.media.camera) : null;
  const scr = take.media?.screen ? await video(take.media.screen) : null;
  const off = take.offsets ?? { camera: 0, screen: 0, mic: 0 };
  const lut = o.lut ? new LutProcessor(o.lut, o.lutIntensity) : null;
  const bgCache = new Map<string, HTMLImageElement | null>();
  const logoImg = take.overlay?.src ? await image(take.overlay.src) : null;

  // --- encodeurs ---
  const level = o.fps === 60 ? "2a" : "28";
  const vcfg: VideoEncoderConfig = { codec: `avc1.6400${level}`, width: W, height: H, bitrate: (o.quality === "haute" ? 16e6 : 8e6) * (o.fps === 60 ? 1.6 : 1), framerate: o.fps, hardwareAcceleration: "prefer-hardware", avc: { format: "avc" } };
  if (!(await VideoEncoder.isConfigSupported(vcfg)).supported) { vcfg.hardwareAcceleration = "no-preference"; }

  // son : micro du PC (décodé entièrement puis réencodé)
  let audio: AudioBuffer | null = null;
  if (take.media?.mic) {
    try {
      const buf = await (await fetch(take.media.mic)).arrayBuffer();
      audio = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(buf);
    } catch (e) { log("warn", `Son illisible, export sans son : ${(e as Error).message}`); }
  }
  let acodec: "aac" | "opus" | null = null;
  const acfg = { sampleRate: 48000, numberOfChannels: 1, bitrate: 192_000 };
  if (audio) {
    if ((await AudioEncoder.isConfigSupported({ ...acfg, codec: "mp4a.40.2" })).supported) acodec = "aac";
    else if ((await AudioEncoder.isConfigSupported({ ...acfg, codec: "opus" })).supported) acodec = "opus";
  }

  // --- écriture : MP4 fragmenté envoyé au serveur au fil de l'eau ---
  const queue: Blob[] = [];
  let seq = 0, bytes = 0, written = 0, sending: Promise<void> = Promise.resolve();
  const flush = () => {
    sending = sending.then(async () => {
      while (queue.length) {
        const b = queue.shift()!;
        const r = await fetch(`${API}/upload?take=${encodeURIComponent(take.id)}&file=${file}&seq=${seq}`, { method: "POST", body: b });
        if (!r.ok) throw new Error(`écriture du fichier : ${r.status}`);
        seq++; bytes += b.size;
      }
    });
  };
  const muxer = new Muxer({
    target: new StreamTarget({
      onData: (d, pos) => {
        if (pos !== written) log("warn", `export : écriture non séquentielle (${pos} ≠ ${written})`);
        written = pos + d.length;
        queue.push(new Blob([d.slice()]));
        if (queue.length >= 8) flush();
      },
      chunked: true, chunkSize: 4 * 1024 * 1024,
    }),
    video: { codec: "avc", width: W, height: H, frameRate: o.fps },
    ...(acodec ? { audio: { codec: acodec, sampleRate: 48000, numberOfChannels: 1 } } : {}),
    fastStart: "fragmented",
    firstTimestampBehavior: "offset",
  });
  let encErr: Error | null = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (encErr = e) });
  venc.configure(vcfg);

  // --- son : découpe, normalisation, encodage ---
  if (audio && acodec) {
    const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (encErr = e) });
    aenc.configure({ ...acfg, codec: acodec === "aac" ? "mp4a.40.2" : "opus" });
    const sr = audio.sampleRate, src = audio.getChannelData(0);
    const n = Math.round(dur * 48000);
    const pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) { // rééchantillonnage simple vers 48 kHz + décalage de la piste
      const st = (t0 + i / 48000 - off.mic) * sr;
      pcm[i] = st >= 0 && st < src.length - 1 ? src[Math.floor(st)] : 0;
    }
    if (o.normalize) { // ≈ −14 LUFS : RMS visé −16 dBFS, crête plafonnée à −1 dBFS
      let s = 0; for (const v of pcm) s += v * v;
      const rms = Math.sqrt(s / Math.max(1, n));
      let pk = 0; for (const v of pcm) pk = Math.max(pk, Math.abs(v));
      const g = Math.min(Math.pow(10, -16 / 20) / Math.max(rms, 1e-5), Math.pow(10, -1 / 20) / Math.max(pk, 1e-5), 20);
      for (let i = 0; i < n; i++) pcm[i] = Math.max(-1, Math.min(1, pcm[i] * g));
    }
    for (let i = 0; i < n; i += 1024) {
      const frames = Math.min(1024, n - i);
      const data = new AudioData({ format: "f32-planar", sampleRate: 48000, numberOfFrames: frames, numberOfChannels: 1, timestamp: Math.round((i / 48000) * 1e6), data: pcm.subarray(i, i + frames) });
      aenc.encode(data); data.close();
    }
    await aenc.flush(); aenc.close();
  }

  // --- image par image : lecture synchronisée des pistes, composition, encodage ---
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  ctx.imageSmoothingQuality = "high";
  const total = Math.round(dur * o.fps);
  const step = 1 / o.fps;
  const started = performance.now();

  // lecture en temps réel (bien plus rapide que de chercher chaque image)
  const startAt = async (v: HTMLVideoElement | null, o2: number) => { if (v) { await seek(v, Math.max(0, t0 - o2)); } };
  await Promise.all([startAt(cam, off.camera), startAt(scr, off.screen)]);
  cam?.play().catch(() => {}); scr?.play().catch(() => {});
  const clock0 = performance.now();

  for (let i = 0; i < total; i++) {
    if (signal.aborted) throw new DOMException("Export annulé", "AbortError");
    if (encErr) throw encErr;
    const t = t0 + i * step;
    // rester calé sur l'horloge réelle de lecture
    const ahead = (t - t0) * 1000 - (performance.now() - clock0);
    if (ahead > 2) await new Promise((r) => setTimeout(r, ahead));
    for (const [v, o2] of [[cam, off.camera], [scr, off.screen]] as const) {
      if (!v) continue;
      const want = t - o2;
      if (want < 0 || want > v.duration) { if (!v.paused) v.pause(); continue; }
      if (v.paused && want >= 0) { v.currentTime = want; v.play().catch(() => {}); }
      else if (Math.abs(v.currentTime - want) > 0.25) v.currentTime = want; // dérive : on recale
    }
    drawFrame(t);
    const vf = new VideoFrame(canvas, { timestamp: Math.round(i * step * 1e6), duration: Math.round(step * 1e6) });
    while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 2));
    venc.encode(vf, { keyFrame: i % (o.fps * 2) === 0 });
    vf.close();
    if (i % 10 === 0) {
      const p = (i + 1) / total;
      onProgress(p, ((performance.now() - started) / 1000) * (1 / Math.max(p, 1e-3) - 1));
    }
  }
  cam?.pause(); scr?.pause();
  await venc.flush(); venc.close();
  muxer.finalize();
  flush(); await sending;
  onProgress(1, 0);
  log("info", `Export terminé : ${file} (${Math.round(bytes / 1e6)} Mo)`);
  return { file, take: take.id, bytes };

  // ------------------------------------------------------------------------------------------
  function frameAt(t: number) {
    const segs = take.segments;
    const idx = Math.max(0, segs.findIndex((s) => t >= s.start && t < s.end));
    const seg = segs[idx] ?? segs[segs.length - 1];
    const set: LayoutSettings = { ...defaultSettings, ...(seg.settings ?? {}) };
    let f = computeFrame(seg.layout, o.format, set);
    // transition animée (0,45 s) depuis la scène précédente
    const prev = segs[idx - 1];
    const k = ease((t - seg.start) / 0.45);
    if (prev && k < 1) {
      const pf = computeFrame(prev.layout, o.format, { ...defaultSettings, ...(prev.settings ?? {}) });
      f = { screen: lerpRect(pf.screen, f.screen, k), cam: lerpRect(pf.cam, f.cam, k), camRound: k > 0.5 ? f.camRound : pf.camRound };
    }
    return { f, set, layout: seg.layout };
  }

  function zoomAt(t: number) {
    for (const z of take.zooms) {
      if (t < z.start - 0.01 || t > z.end + 0.45) continue;
      const kin = ease((t - z.start) / 0.45), kout = t > z.end ? 1 - ease((t - z.end) / 0.45) : 1;
      return { s: 1 + (z.factor - 1) * Math.min(kin, kout), x: z.x, y: z.y };
    }
    return null;
  }

  function drawFrame(t: number) {
    const { f, set, layout } = frameAt(t);
    const scale = W / 960; // les réglages (arrondi, contour) sont pensés pour un aperçu ~960 px
    // fond
    if (set.background === "image" && set.bgImage) {
      let img = bgCache.get(set.bgImage);
      if (img === undefined) { bgCache.set(set.bgImage, null); image(set.bgImage).then((i) => bgCache.set(set.bgImage!, i)); img = null; }
      if (img) drawFit(ctx, img, img.naturalWidth, img.naturalHeight, 0, 0, W, H, "cover"); else { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }
    } else if (set.background === "degrade") {
      const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#0052FF"); g.addColorStop(0.55, "#0A1A4F"); g.addColorStop(1, "#000000");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    } else { ctx.fillStyle = BACKGROUNDS[set.background]?.css ?? "#000"; ctx.fillRect(0, 0, W, H); }
    const r = set.radius * 0.6 * scale;
    const fstyle = set.frameStyle ?? (set.shadow ? "ombre" : "plat");
    const shadowOn = fstyle !== "plat";
    // relief façon Apple : liseré clair + léger dégradé sur le haut du cadre
    const sheen = (path: () => void, x: number, y: number, h: number) => {
      if (fstyle !== "relief") return;
      ctx.save(); path(); ctx.clip();
      const g = ctx.createLinearGradient(0, y, 0, y + h * 0.42); g.addColorStop(0, "rgba(255,255,255,0.10)"); g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g; ctx.fillRect(x - 2, y - 2, W, h + 4);
      ctx.restore();
      ctx.save(); path(); ctx.lineWidth = 1.5 * scale; ctx.strokeStyle = "rgba(255,255,255,0.16)"; ctx.stroke(); ctx.restore();
    };
    // écran
    if (f.screen.visible && f.screen.w > 0.01) {
      const x = f.screen.x * W, y = f.screen.y * H, w = f.screen.w * W, h = f.screen.h * H;
      ctx.save();
      if (shadowOn) { ctx.shadowColor = fstyle === "relief" ? "rgba(0,0,0,.45)" : "rgba(0,0,0,.4)"; ctx.shadowBlur = (fstyle === "relief" ? 40 : 28) * scale; ctx.shadowOffsetY = (fstyle === "relief" ? 16 : 10) * scale; roundRect(ctx, x, y, w, h, r); ctx.fillStyle = "#000"; ctx.fill(); ctx.shadowColor = "transparent"; }
      roundRect(ctx, x, y, w, h, r); ctx.clip();
      ctx.fillStyle = "#000"; ctx.fillRect(x, y, w, h);
      if (scr && scr.videoWidth) {
        const z = zoomAt(t);
        if (z) { ctx.translate(x + z.x * w, y + z.y * h); ctx.scale(z.s, z.s); ctx.translate(-(x + z.x * w), -(y + z.y * h)); }
        drawFit(ctx, scr, scr.videoWidth, scr.videoHeight, x, y, w, h, "contain");
      }
      ctx.restore();
      sheen(() => roundRect(ctx, x, y, w, h, r), x, y, h);
    }
    // caméra
    if (f.cam.visible && f.cam.w > 0.01 && cam && cam.videoWidth) {
      const x = f.cam.x * W, y = f.cam.y * H, w = f.cam.w * W, h = f.cam.h * H;
      const shape = () => { if (f.camRound) { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); } else roundRect(ctx, x, y, w, h, r); };
      ctx.save();
      if (shadowOn) { ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = (fstyle === "relief" ? 36 : 24) * scale; ctx.shadowOffsetY = (fstyle === "relief" ? 14 : 10) * scale; shape(); ctx.fillStyle = "#111"; ctx.fill(); ctx.shadowColor = "transparent"; }
      shape(); ctx.clip();
      const src = lut ? lut.process(cam) : cam;
      drawFit(ctx, src, cam.videoWidth, cam.videoHeight, x, y, w, h, "cover");
      ctx.restore();
      sheen(shape, x, y, h);
      if (set.border && layout === "bulle") { ctx.save(); shape(); ctx.lineWidth = 3 * scale; ctx.strokeStyle = "#fff"; ctx.stroke(); ctx.restore(); }
    }
    // logo
    if (logoImg && take.overlay) {
      const lr = overlayRect(take.overlay, W / H, logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight));
      ctx.save(); ctx.globalAlpha = take.overlay.opacity;
      ctx.drawImage(logoImg, lr.x * W, lr.y * H, lr.w * W, (lr.w * W * logoImg.naturalHeight) / Math.max(1, logoImg.naturalWidth));
      ctx.restore();
    }
  }
}
