// Page iPhone de Connector : caméra -> WebCodecs H.264 (Annex B) -> WebSocket vers le PC.
// Paquet binaire : [u8 type=1][u8 flags(1=clé)][f64 captureServeurMs][f64 timestampUs][données H.264]
//
// Règles :
// - L'image suit l'orientation réelle du téléphone : si les dimensions des images changent
//   (téléphone tourné), l'encodeur est reconfiguré → jamais d'image écrasée ou déformée.
// - Zoom continu 0,5× → 3× : zoom natif de l'iPhone quand Safari le permet (caméra « Dual Wide »),
//   sinon changement d'objectif + recadrage numérique fait côté PC (signalé dans la config).
// - L'aperçu sur l'iPhone est en miroir pour la caméra avant (comme l'appli Appareil photo) ;
//   le flux envoyé, lui, n'est jamais en miroir.

const $ = (id) => document.getElementById(id);
const video = $("v"), st = $("st"), statsEl = $("stats"), errEl = $("err"), go = $("go"), zoomOut = $("zoomval");

let ws, stream, encoder, running = false, clockOffset = 0, bestRtt = Infinity, failures = 0;
let forceKey = true, frameCount = 0, sentBytes = 0, dropped = 0, lastStats = performance.now(), wakeLock = null;
let facing = "back", res = 1080, zoom = 1;
// Le mode « max » en direct a été testé puis écarté (latence trop forte) : la qualité maximale passe
// par l'enregistrement « master » sur l'iPhone (Studio). Le direct reste en mode équilibré.
let qmode = "equilibre";
try { localStorage.removeItem("connector.qmode"); } catch {}
let device = { label: "", native: false, min: 1, max: 1, base: 1, multi: false };
let camList = ""; // base : facteur réel quand zoom matériel = 1 (0,5 pour Dual Wide)
let encConfig = null, reconfiguring = false;

function setStatus(text, cls) { st.textContent = text; st.className = "status " + (cls || ""); }
function showError(msg) { errEl.textContent = msg; }

// ---------- réseau ----------
function connect() {
  ws = new WebSocket(`wss://${location.host}/ws?role=phone`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => { failures = 0; showError(""); setStatus(running ? "En direct" : "Connecté", running ? "live" : "ok"); syncClock(); if (running) sendConfig(); };
  ws.onclose = () => {
    if (disconnected) return;
    failures++;
    setStatus(failures > 3 ? "PC introuvable" : "Reconnexion…");
    if (failures === 4) showError("Connector ne répond pas. Vérifie que l'iPhone est sur le même Wi-Fi que le PC et que Connector est ouvert.");
    setTimeout(connect, Math.min(5000, 1000 * failures));
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.t === "pong") {
      const now = performance.now(), rtt = now - msg.c;
      if (rtt < bestRtt + 2) { bestRtt = Math.min(bestRtt, rtt); clockOffset = msg.s - (msg.c + rtt / 2); }
    } else if (msg.t === "keyframe") forceKey = true;
    else if (msg.t === "zoom") setZoom(+msg.v);
    else if (msg.t === "facing") setFacing(msg.v);
    else if (msg.t === "quality") setQuality(msg.v);
    else if (msg.t === "audio-monitor") msg.on ? startMicMonitor() : stopMicMonitor();
    else if (msg.t === "audio-rec") startMicRec(msg.take);
    else if (msg.t === "audio-stop") stopMicRec(msg.take);
    else if (msg.t === "rec-start") setBoost(true);   // le PC enregistre le flux : on monte le débit pendant la prise
    else if (msg.t === "rec-stop") setBoost(false);
    else if (msg.t === "lens") { // compatibilité : wide / ultra / front
      if (msg.v === "front") setFacing("front"); else { if (facing !== "back") setFacing("back"); setZoom(msg.v === "ultra" ? 0.5 : 1); }
    }
  };
}
let syncTimer = null;
function syncClock() {
  let n = 0;
  const tick = () => { if (ws.readyState !== 1) return; ws.send(JSON.stringify({ t: "ping", c: performance.now() })); if (++n < 20) setTimeout(tick, 100); };
  tick();
  clearInterval(syncTimer);
  clearInterval(syncTimer);
  syncTimer = setInterval(() => { if (ws.readyState === 1 && running) { bestRtt += 5; ws.send(JSON.stringify({ t: "ping", c: performance.now() })); } }, 2000);
}
const serverTime = (perfMs) => perfMs + clockOffset;

// ---------- caméra ----------
async function listCams() {
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
}
/** Choisit l'appareil : à l'arrière, la caméra « Dual Wide » / « Triple » permet un zoom continu 0,5× → … */
async function pickDevice(wantUltra) {
  const cams = await listCams();
  if (facing === "front") return { cam: cams.find((d) => /front|avant/i.test(d.label)), base: 1 };
  const back = cams.filter((d) => /back|arrière|arriere/i.test(d.label));
  const multi = back.find((d) => /dual wide|triple|double/i.test(d.label));
  if (multi) return { cam: multi, base: 0.5, multi: true };
  const ultra = back.find((d) => /ultra/i.test(d.label) && !/double|dual|triple/i.test(d.label));
  const wide = back.find((d) => !/ultra|tele|télé|dual|triple|double/i.test(d.label));
  return wantUltra && ultra ? { cam: ultra, base: 0.5 } : { cam: wide ?? back[0], base: 1 };
}

async function openCamera() {
  // Qualité max : capture 4K, réduite à la sortie → image plus nette (sur-échantillonnage)
  const long = qmode === "max" ? 3840 : res === 1080 ? 1920 : 1280, short = qmode === "max" ? 2160 : res;
  if (!stream) stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing === "front" ? "user" : "environment" }, audio: false });
  const pick = await pickDevice(zoom < 1);
  stream.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      ...(pick.cam ? { deviceId: { exact: pick.cam.deviceId } } : { facingMode: facing === "front" ? "user" : "environment" }),
      // pas de contrainte d'orientation : Safari livre l'image dans le sens réel du téléphone
      width: { ideal: long }, height: { ideal: short }, frameRate: { ideal: 30, max: 30 },
    },
  });
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities?.() ?? {};
  const zmin = caps.zoom?.min ?? 1;
  // La caméra « double/triple » de Safari exprime son zoom en facteurs utilisateur (0,5 → 10) : pas de conversion.
  device = { label: track.label, native: !!caps.zoom, min: zmin, max: caps.zoom?.max ?? 1, base: zmin < 1 ? 1 : pick.base, multi: !!pick.multi };
  camList = (await listCams()).map((d) => d.label).join(" | ");
  video.srcObject = stream;
  video.classList.toggle("mirror", facing === "front");
  await video.play();
  await applyZoom();
  return track.getSettings();
}

/** Zoom : natif si possible, sinon le reste est fait par recadrage côté PC (champ `digital` de la config). */
let digital = 1;
async function applyZoom() {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  if (device.native) {
    const hw = Math.min(device.max, Math.max(device.min, zoom / device.base));
    try { await track.applyConstraints({ advanced: [{ zoom: hw }] }); } catch {}
    digital = Math.max(1, zoom / (hw * device.base));
  } else {
    digital = Math.max(1, zoom / device.base);
  }
  zoomOut.textContent = `${zoom.toFixed(1).replace(".", ",").replace(",0", "")}×`;
  document.querySelectorAll("#zooms button").forEach((b) => b.classList.toggle("on", Math.abs(+b.dataset.v - zoom) < 0.05));
  $("zoomslider").value = zoom;
  sendConfig(false);
}
async function setZoom(z) {
  const prev = zoom;
  zoom = Math.min(3, Math.max(facing === "front" ? 1 : 0.5, z));
  // passer sous / au-dessus de 1× change d'objectif, sauf si la caméra « double / triple » couvre tout
  if (running && facing === "back" && !device.multi && (prev < 1) !== (zoom < 1)) return restart();
  await applyZoom();
}
async function setQuality(q) {
  if (q !== "max" && q !== "equilibre" || q === qmode) return;
  qmode = q; localStorage.setItem("connector.qmode", q);
  document.querySelectorAll("#qmode button").forEach((b) => b.classList.toggle("on", b.dataset.v === qmode));
  if (running) await restart();
}
async function setFacing(f) {
  if (f === facing) return;
  facing = f;
  if (f === "front" && zoom < 1) zoom = 1;
  document.querySelectorAll("#facing button").forEach((b) => b.classList.toggle("on", b.dataset.v === facing));
  if (running) await restart();
}

// ---------- encodeur ----------
// Safari dépasse la consigne d'environ ×1,8 : 6 Mb/s demandés ≈ 10–11 Mb/s réels en 1080p.
// `quality` (0,35 → 1) baisse automatiquement quand le Wi-Fi sature, puis remonte.
let quality = 1, dropsThisSecond = 0, calmSeconds = 0;
let boost = 1;
function setBoost(on) {
  const b = on ? 1.6 : 1;
  if (b === boost) return;
  boost = b;
  if (running && encConfig) configureFor(encConfig.width, encConfig.height);
}
function bitrateFor(w, h) {
  const px = w * h;
  const base = px >= 1920 * 1080 ? (qmode === "max" ? 14_000_000 : 9_000_000) : px >= 1280 * 720 ? 5_000_000 : 2_500_000;
  return Math.round(base * quality * boost);
}
setInterval(() => {
  if (!running || !encConfig) return;
  if (dropsThisSecond > 2 && quality > 0.36) { quality = Math.max(0.35, quality * 0.75); calmSeconds = 0; configureFor(encConfig.width, encConfig.height); }
  else if (dropsThisSecond === 0 && ++calmSeconds >= 6 && quality < 1) { quality = Math.min(1, quality * 1.12); calmSeconds = 0; configureFor(encConfig.width, encConfig.height); }
  dropsThisSecond = 0;
}, 1000);

async function pickConfig(width, height) {
  const base = { width, height, bitrate: bitrateFor(width, height), bitrateMode: "variable", framerate: 30, latencyMode: qmode === "max" || boost > 1 ? "quality" : "realtime", hardwareAcceleration: "prefer-hardware", avc: { format: "annexb" } };
  for (const codec of ["avc1.640028", "avc1.4D0028", "avc1.42E028"]) {
    const cfg = { ...base, codec };
    const sup = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
    if (sup.supported) return cfg;
  }
  throw new Error("Aucune configuration H.264 supportée par cet appareil.");
}

function makeEncoder() {
  encoder = new VideoEncoder({
    output: (chunk) => {
      if (ws?.readyState !== 1) return;
      const head = 18, buf = new ArrayBuffer(head + chunk.byteLength), dv = new DataView(buf);
      dv.setUint8(0, 1); dv.setUint8(1, chunk.type === "key" ? 1 : 0);
      dv.setFloat64(2, captureTimes.get(chunk.timestamp) ?? 0); dv.setFloat64(10, chunk.timestamp);
      captureTimes.delete(chunk.timestamp);
      chunk.copyTo(new Uint8Array(buf, head));
      ws.send(buf); sentBytes += buf.byteLength;
    },
    error: (e) => { showError("Encodeur : " + e.message); encConfig = null; },
  });
}

/** (Re)configure l'encodeur aux dimensions réelles des images reçues. */
async function configureFor(w, h) {
  reconfiguring = true;
  try {
    const cfg = await pickConfig(w, h);
    if (!encoder || encoder.state === "closed") makeEncoder();
    encoder.configure(cfg);
    encConfig = cfg;
    sendConfig();
  } finally { reconfiguring = false; }
}

function sendConfig(key = true) {
  if (ws?.readyState === 1 && encConfig) ws.send(JSON.stringify({
    t: "config", codec: encConfig.codec, width: encConfig.width, height: encConfig.height,
    facing, zoom, digital, native: device.native, quality, qmode, device: device.label, raw: rawInfo + " · " + uprightMode, cams: camList, zmin: device.min, zmax: device.max, ua: navigator.userAgent,
  }));
  if (key) forceKey = true;
}

// ---------- boucle d'images ----------
const captureTimes = new Map();
let rotCanvas = null;
/** Si l'image porte une rotation / un retournement (métadonnées WebCodecs), on l'applique aux pixels :
 *  l'encodeur H.264 ignore ces métadonnées, sinon l'image arriverait couchée ou en miroir sur le PC. */
let rawInfo = "";
function normalize(frame) {
  const rot = ((frame.rotation ?? 0) % 360 + 360) % 360, flip = !!frame.flip;
  rawInfo = `brut ${frame.codedWidth}×${frame.codedHeight} aff ${frame.displayWidth}×${frame.displayHeight} rot ${frame.rotation ?? "-"} flip ${frame.flip ?? "-"}`;
  if (!rot && !flip) return frame;
  const sw = frame.displayWidth, sh = frame.displayHeight;
  const w = rot === 90 || rot === 270 ? sh : sw, h = rot === 90 || rot === 270 ? sw : sh;
  rotCanvas ??= new OffscreenCanvas(w, h);
  if (rotCanvas.width !== w || rotCanvas.height !== h) { rotCanvas.width = w; rotCanvas.height = h; }
  const ctx = rotCanvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rot * Math.PI) / 180);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(frame, -sw / 2, -sh / 2, sw, sh);
  const out = new VideoFrame(rotCanvas, { timestamp: frame.timestamp });
  frame.close();
  return out;
}
function encodeFrame(raw, capturePerfMs) {
  const frame = normalize(raw);
  const w = frame.displayWidth, h = frame.displayHeight;
  // téléphone tourné (ou première image) : on reconfigure, sans jamais étirer l'image
  if (!encConfig || encConfig.width !== w || encConfig.height !== h) {
    frame.close();
    if (!reconfiguring) configureFor(w, h);
    return;
  }
  // file d'attente réseau bornée : ~120 ms en aperçu (latence minimale) ; pendant une prise, ~1 s, car une
  // image perdue = une saccade dans la vidéo enregistrée (revue 0.2.1 : 17 % d'images perdues avant).
  // En prise, l'encodeur passe aussi en mode « quality » : en « realtime » il saute lui-même des images.
  const recording = boost > 1;
  const maxBacklog = Math.max(recording ? 600_000 : 120_000, (encConfig.bitrate / 8) * 1.8 * (recording ? 1 : 0.12));
  const tooBusy = encoder.encodeQueueSize > (recording ? 5 : 2) || (ws?.bufferedAmount ?? 0) > maxBacklog;
  // image jetée AVANT l'encodeur : le flux reste décodable, inutile de forcer une image clé
  // (l'ancienne image clé forcée gonflait le débit et provoquait d'autres pertes en cascade)
  if (tooBusy || ws?.readyState !== 1) { dropped++; dropsThisSecond++; if (ws?.readyState !== 1) forceKey = true; frame.close(); return; }
  captureTimes.set(frame.timestamp, serverTime(capturePerfMs));
  // pendant une prise : une image clé par seconde (montage plus fluide), sinon toutes les 2 s
  const key = forceKey || frameCount % (boost > 1 ? 30 : 60) === 0;
  encoder.encode(frame, { keyFrame: key });
  forceKey = false; frameCount++;
  frame.close();
}
/** Orientation physique du téléphone (degrés, sens horaire depuis le portrait), lue sur l'accéléromètre :
 *  fonctionne même avec le verrouillage de rotation activé, comme l'appli Appareil photo. */
let deviceAngle = null, lastG = "";
function onMotion(e) {
  const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
  const ax = Math.abs(g.x), ay = Math.abs(g.y);
  if (Math.max(ax, ay) < 5.5) return; // téléphone presque à plat : on garde la dernière orientation
  const a = ay > ax ? (g.y < 0 ? 0 : 180) : (g.x > 0 ? 270 : 90); // axe x : sens inverse sur iOS (vérifié en test réel)
  lastG = `g ${g.x.toFixed(1)}/${g.y.toFixed(1)}`;
  if (Math.max(ax, ay) - Math.min(ax, ay) > 2.5 || deviceAngle === null) deviceAngle = a; // hystérésis
}
async function enableMotion() {
  try {
    if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
      if ((await DeviceMotionEvent.requestPermission()) !== "granted") return;
    }
    window.addEventListener("devicemotion", onMotion);
  } catch {}
}
/** Orientation de l'interface (degrés, sens horaire) */
function uiAngle() {
  const wo = typeof window.orientation === "number" ? window.orientation : -(screen.orientation?.angle ?? 0);
  return ((360 - wo) % 360 + 360) % 360;
}

/** Safari (iOS) : `new VideoFrame(video)` donne l'image dans le sens du capteur (paysage) sans métadonnée,
 *  alors que `drawImage(video)` la dessine dans le sens de l'interface. On dessine donc la vidéo sur un
 *  canvas, puis on ajoute la rotation entre l'interface et l'orientation physique (verrouillage de rotation). */
let upCanvas = null, upCtx = null, uprightMode = "";
function uprightFrame(ts) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const extra = ((deviceAngle ?? uiAngle()) - uiAngle() + 360) % 360;
  // Caméra arrière, constaté en test réel (Google Doc filmé) : Safari la dessine en miroir gauche/droite.
  // On corrige à la source, avant la rotation → juste en portrait comme en paysage.
  const mirrorX = facing === "back";
  const swap = extra === 90 || extra === 270;
  const rw = swap ? vh : vw, rh = swap ? vw : vh; // dimensions une fois tournée
  // sortie : côté long limité à 1920 (ou 1280 en 720p) — la capture 4K est réduite ici
  const maxLong = res === 1080 ? 1920 : 1280;
  const k = Math.min(1, maxLong / Math.max(rw, rh));
  const W = Math.round((rw * k) / 2) * 2, H = Math.round((rh * k) / 2) * 2;
  if (!upCanvas) { upCanvas = document.createElement("canvas"); upCtx = upCanvas.getContext("2d", { alpha: false, desynchronized: true }); }
  if (upCanvas.width !== W || upCanvas.height !== H) { upCanvas.width = W; upCanvas.height = H; }
  upCtx.imageSmoothingEnabled = true; upCtx.imageSmoothingQuality = "high";
  upCtx.setTransform(1, 0, 0, 1, 0, 0);
  upCtx.translate(W / 2, H / 2);
  upCtx.rotate((extra * Math.PI) / 180);
  if (mirrorX) upCtx.scale(-1, 1);
  const dw = vw * k, dh = vh * k;
  upCtx.drawImage(video, -dw / 2, -dh / 2, dw, dh);
  uprightMode = `capture ${vw}×${vh} → ${W}×${H} · tél ${deviceAngle ?? "?"}° · +${extra}°${mirrorX ? " · miroirX" : ""} · ${qmode} · ${lastG}`;
  return new VideoFrame(upCanvas, { timestamp: ts });
}
let loopId = 0;
function startLoop() {
  const id = ++loopId;
  const track = stream.getVideoTracks()[0];
  if ("MediaStreamTrackProcessor" in window) {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    (async () => { while (running && id === loopId) { const { value, done } = await reader.read(); if (done) break; encodeFrame(value, performance.now()); } })();
  } else {
    const onFrame = (now, meta) => {
      if (!running || id !== loopId) return;
      const ts = Math.round((meta.mediaTime ?? now / 1000) * 1e6);
      const cap = meta.captureTime ?? meta.presentationTime ?? now;
      try { encodeFrame(uprightFrame(ts), cap); } catch (e) { showError(e.message); }
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  }
}



// ---------- micro de l'iPhone (Studio) ----------
// Niveau envoyé au PC 10 fois par seconde ; pendant une prise, le son est enregistré ici (AAC)
// et envoyé au PC par petits morceaux (≈ 16 Ko/s, négligeable).
let mic = null; // { stream, ctx, analyser, timer, rec, take, seq, queue, sending }
async function openMic() {
  if (mic) return mic;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  mic = { stream, ctx, analyser, timer: null, rec: null, take: null, seq: 0, queue: [], sending: false };
  const buf = new Float32Array(analyser.fftSize);
  mic.timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let s = 0; for (const v of buf) s += v * v;
    const db = 20 * Math.log10(Math.max(Math.sqrt(s / buf.length), 1e-6));
    wsSend({ t: "alevel", v: Math.min(1, Math.max(0, (db + 60) / 60)) });
  }, 100);
  return mic;
}
async function startMicMonitor() { try { await openMic(); } catch (e) { wsSend({ t: "audio-error", error: e.message || String(e) }); } }
function stopMicMonitor() { if (mic && !mic.rec) closeMic(); }
function closeMic() {
  if (!mic) return;
  clearInterval(mic.timer);
  try { if (mic.rec && mic.rec.state !== "inactive") mic.rec.stop(); } catch {}
  mic.stream.getTracks().forEach((t) => t.stop());
  mic.ctx.close().catch(() => {});
  mic = null;
}
async function startMicRec(take) {
  try {
    const m = await openMic();
    const mime = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus"].find((x) => window.MediaRecorder?.isTypeSupported?.(x)) || "";
    m.take = take; m.seq = 0; m.queue = [];
    m.file = mime.includes("webm") ? "micro.webm" : "micro.mp4";
    m.rec = new MediaRecorder(m.stream, { mimeType: mime, audioBitsPerSecond: 160_000 });
    m.rec.ondataavailable = (e) => { if (e.data?.size) { m.queue.push(e.data); pumpMic(m); } };
    m.rec.onstart = () => wsSend({ t: "audio-started", take, startedAt: serverTime(performance.now()), file: m.file, mime });
    m.rec.onstop = () => { m.stopped = true; pumpMic(m); };
    m.rec.start(1000);
  } catch (e) { wsSend({ t: "audio-error", take, error: e.message || String(e) }); }
}
function stopMicRec(take) { if (mic?.rec && mic.take === take) { try { mic.rec.stop(); } catch {} } }
async function pumpMic(m) {
  if (m.sending) return;
  m.sending = true;
  while (m.queue.length) {
    try {
      const r = await fetch(`/api/upload?take=${encodeURIComponent(m.take)}&file=${m.file}&seq=${m.seq}`, { method: "POST", body: m.queue[0] });
      if (!r.ok) throw new Error(r.status);
      m.queue.shift(); m.seq++;
    } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  m.sending = false;
  if (m.stopped && !m.queue.length) { wsSend({ t: "audio-done", take: m.take, file: m.file }); m.rec = null; m.stopped = false; }
}

// ---------- master du Studio (PRD F4.16) ----------
// Pendant une prise, l'iPhone enregistre lui-même l'image (déjà redressée) en haute qualité, sans contrainte
// de temps réel, et l'envoie au PC par morceaux d'une seconde. Le flux en direct ne sert qu'à l'aperçu.
let master = null; // { take, rec, queue, seq, sent, uploading, done, audio }
function masterMime() {
  for (const m of ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4"])
    if (window.MediaRecorder?.isTypeSupported?.(m)) return m;
  return "";
}
async function startMaster(msg) {
  if (master || !running || !upCanvas) return wsSend({ t: "rec-error", take: msg.take, error: running ? "image pas prête" : "caméra arrêtée" });
  try {
    const stream = upCanvas.captureStream(30);
    let audio = null;
    if (msg.audio) {
      audio = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      audio.getAudioTracks().forEach((t) => stream.addTrack(t));
    }
    const mimeType = masterMime();
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 30_000_000, audioBitsPerSecond: 192_000 });
    master = { take: msg.take, rec, queue: [], seq: 0, sent: 0, uploading: false, done: false, audio };
    rec.ondataavailable = (e) => { if (e.data?.size) { master.queue.push(e.data); pumpUpload(); } };
    rec.onstart = () => wsSend({ t: "rec-started", take: msg.take, startedAt: serverTime(performance.now()), mimeType, width: upCanvas.width, height: upCanvas.height });
    rec.onstop = () => { master.done = true; pumpUpload(); };
    rec.start(1000);
    setStatus("● Enregistrement", "live");
  } catch (e) {
    master = null;
    wsSend({ t: "rec-error", take: msg.take, error: e.message || String(e) });
  }
}
function stopMaster(take) {
  if (!master || master.take !== take) return;
  try { master.rec.stop(); } catch {}
  master.audio?.getTracks().forEach((t) => t.stop());
}
async function pumpUpload() {
  const m = master;
  if (!m || m.uploading) return;
  m.uploading = true;
  while (m.queue.length) {
    const blob = m.queue[0];
    try {
      const r = await fetch(`/api/upload?take=${encodeURIComponent(m.take)}&file=camera.mp4&seq=${m.seq}`, { method: "POST", body: blob });
      if (!r.ok) throw new Error(r.status);
      m.queue.shift(); m.seq++; m.sent += blob.size;
    } catch { await new Promise((r) => setTimeout(r, 1000)); } // réseau saturé : on réessaie
    wsSend({ t: "rec-progress", take: m.take, sent: m.sent, pending: m.queue.reduce((a, b) => a + b.size, 0) });
  }
  m.uploading = false;
  if (m.done && !m.queue.length) {
    wsSend({ t: "rec-done", take: m.take, bytes: m.sent, chunks: m.seq });
    master = null;
    setStatus(running ? "En direct" : "Connecté", running ? "live" : "ok");
  }
}
function wsSend(o) { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); }

// ---------- démarrage / arrêt ----------
async function start() {
  showError("");
  if (!("VideoEncoder" in window)) return showError("WebCodecs indisponible dans ce navigateur.");
  try {
    await openCamera();
    window.addEventListener("devicemotion", onMotion); // ré-armé après un changement de caméra
    makeEncoder(); encConfig = null; // configuré à la première image, avec ses vraies dimensions
    running = true; frameCount = 0;
    startLoop();
    setStatus("En direct", "live");
    go.textContent = "Arrêter"; go.classList.add("stop");
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  } catch (e) {
    if (e?.name === "NotAllowedError") showError("Accès à la caméra refusé. Ouvre Réglages → Safari → Caméra → Autoriser, puis recharge la page.");
    else if (e?.name === "NotReadableError") showError("La caméra est utilisée par une autre app. Ferme-la puis réessaie.");
    else showError(e.message || String(e));
  }
}
function killMaster() {
  if (!master) return;
  try { if (master.rec.state !== "inactive") master.rec.stop(); } catch {}
  master.audio?.getTracks().forEach((t) => t.stop());
  master.queue = []; master.done = true; master = null;
}
function stop() {
  killMaster();
  closeMic();
  boost = 1;
  window.removeEventListener("devicemotion", onMotion);
  running = false; loopId++;
  try { encoder?.close(); } catch {}
  encoder = null; encConfig = null;
  stream?.getTracks().forEach((t) => t.stop()); stream = null;
  wakeLock?.release?.(); wakeLock = null;
  setStatus("Connecté", "ok"); go.textContent = "Démarrer la caméra"; go.classList.remove("stop");
}
async function restart() { stop(); await start(); }

// ---------- interface ----------
go.onclick = () => { if (running) stop(); else { enableMotion(); start(); } };
document.querySelectorAll("#facing button").forEach((b) => (b.onclick = () => setFacing(b.dataset.v)));
document.querySelectorAll("#qmode button").forEach((b) => { b.classList.toggle("on", b.dataset.v === qmode); b.onclick = () => setQuality(b.dataset.v); });
document.querySelectorAll("#zooms button").forEach((b) => (b.onclick = () => setZoom(+b.dataset.v)));
$("zoomslider").oninput = (e) => setZoom(+e.target.value);
document.querySelectorAll("#res button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("#res button").forEach((x) => x.classList.toggle("on", x === b));
  res = +b.dataset.v; if (running) restart();
}));
// double-tap sur la vidéo : écran noir pour économiser la batterie
video.ondblclick = () => ($("blackout").style.display = "flex");
$("blackout").onclick = () => ($("blackout").style.display = "none");
document.addEventListener("visibilitychange", async () => { if (document.visibilityState === "visible" && running) { try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {} } });

setInterval(() => {
  const now = performance.now(), dt = (now - lastStats) / 1000;
  const fps = frameCount / Math.max(dt, 0.001);
  statsEl.textContent = running && encConfig
    ? `${encConfig.width}×${encConfig.height} · ${fps.toFixed(0)} i/s · ${(sentBytes * 8 / dt / 1e6).toFixed(1)} Mb/s · qualité ${Math.round(quality * 100)} %\n${device.label || "caméra"} · zoom ${device.native ? "natif" : "numérique"}${digital > 1.01 ? ` (recadrage ×${digital.toFixed(2)})` : ""} · perdues ${dropped}
${uprightMode}`
    : "";
  frameCount = 0; sentBytes = 0; lastStats = now;
}, 1000);

// ---------- mise en veille ----------
let disconnected = false;
function disconnectAll() {
  stop();
  disconnected = true;
  clearInterval(syncTimer);
  try { ws.onclose = null; ws.close(); } catch {}
  setStatus("Déconnecté", "");
  $("off").textContent = "Reconnecter";
}
$("off").onclick = () => {
  if (!disconnected) return disconnectAll();
  disconnected = false; failures = 0; $("off").textContent = "Déconnecter"; connect();
};
// Safari en arrière-plan ou iPhone verrouillé : on coupe tout (rien ne tourne en cachette)
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && running) stop(); });
window.addEventListener("pagehide", () => stop());

connect();
