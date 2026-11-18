// Preuve B — côté iPhone : caméra -> WebCodecs H.264 (Annex B) -> WebSocket.
// Paquet binaire : [u8 type=1][u8 flags(1=clé)][f64 captureServeurMs][f64 timestampUs][données H.264]

const $ = (id) => document.getElementById(id);
const video = $("v"), st = $("st"), statsEl = $("stats"), errEl = $("err"), go = $("go");

let ws, stream, encoder, running = false, clockOffset = 0, bestRtt = Infinity;
let forceKey = true, frameCount = 0, sentBytes = 0, dropped = 0, lastStats = performance.now(), wakeLock = null;
let lens = "wide", res = 1080;

function setStatus(text, cls) { st.textContent = text; st.className = "status " + (cls || ""); }
function showError(msg) { errEl.textContent = msg; }

// ---------- réseau ----------
function connect() {
  ws = new WebSocket(`wss://${location.host}/ws?role=phone`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => { setStatus(running ? "En direct" : "Connecté", running ? "live" : "ok"); syncClock(); if (running) sendConfig(); };
  ws.onclose = () => { setStatus("Reconnexion…"); setTimeout(connect, 1000); };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.t === "pong") {
      const now = performance.now(), rtt = now - msg.c;
      if (rtt < bestRtt + 2) { bestRtt = Math.min(bestRtt, rtt); clockOffset = msg.s - (msg.c + rtt / 2); }
    } else if (msg.t === "keyframe") forceKey = true;
    else if (msg.t === "lens") { lens = msg.v; if (running) restart(); }
  };
}
function syncClock() {
  let n = 0;
  const tick = () => { if (ws.readyState !== 1) return; ws.send(JSON.stringify({ t: "ping", c: performance.now() })); if (++n < 20) setTimeout(tick, 100); };
  tick();
  setInterval(() => { if (ws.readyState === 1) { bestRtt += 5; ws.send(JSON.stringify({ t: "ping", c: performance.now() })); } }, 2000);
}
const serverTime = (perfMs) => perfMs + clockOffset;

// ---------- caméra ----------
async function pickDevice() {
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  if (lens === "front") return devs.find((d) => /front|avant/i.test(d.label))?.deviceId;
  const back = devs.filter((d) => /back|arrière|arriere/i.test(d.label));
  if (lens === "ultra") return back.find((d) => /ultra/i.test(d.label))?.deviceId;
  return back.find((d) => !/ultra|tele|télé|dual|triple/i.test(d.label))?.deviceId;
}
async function openCamera() {
  const h = res, w = res === 1080 ? 1920 : 1280;
  // premier appel : déclenche l'autorisation pour obtenir les libellés
  if (!stream) stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  const id = await pickDevice();
  stream.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...(id ? { deviceId: { exact: id } } : { facingMode: lens === "front" ? "user" : "environment" }), width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 30, max: 30 } },
  });
  video.srcObject = stream;
  await video.play();
  return stream.getVideoTracks()[0].getSettings();
}

// ---------- encodeur ----------
let encConfig;
async function makeEncoder(width, height) {
  const base = { width, height, bitrate: height >= 1080 ? 8_000_000 : 4_000_000, framerate: 30, latencyMode: "realtime", hardwareAcceleration: "prefer-hardware", avc: { format: "annexb" } };
  for (const codec of ["avc1.640028", "avc1.4D0028", "avc1.42E028"]) {
    const cfg = { ...base, codec };
    const sup = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
    if (sup.supported) { encConfig = cfg; break; }
  }
  if (!encConfig) throw new Error("Aucune configuration H.264 supportée par cet appareil.");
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
    error: (e) => showError("Encodeur : " + e.message),
  });
  encoder.configure(encConfig);
  sendConfig();
}
function sendConfig() {
  if (ws?.readyState === 1 && encConfig) ws.send(JSON.stringify({ t: "config", codec: encConfig.codec, width: encConfig.width, height: encConfig.height, ua: navigator.userAgent }));
  forceKey = true;
}

// ---------- boucle d'images ----------
const captureTimes = new Map();
function encodeFrame(frame, capturePerfMs) {
  const tooBusy = encoder.encodeQueueSize > 2 || (ws?.bufferedAmount ?? 0) > 1_500_000;
  if (tooBusy || ws?.readyState !== 1) { dropped++; forceKey = true; frame.close(); return; }
  captureTimes.set(frame.timestamp, serverTime(capturePerfMs));
  const key = forceKey || frameCount % 60 === 0;
  encoder.encode(frame, { keyFrame: key });
  forceKey = false; frameCount++;
  frame.close();
}
function startLoop() {
  const track = stream.getVideoTracks()[0];
  if ("MediaStreamTrackProcessor" in window) {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    (async () => { while (running) { const { value, done } = await reader.read(); if (done) break; encodeFrame(value, performance.now()); } })();
  } else {
    const onFrame = (now, meta) => {
      if (!running) return;
      const ts = Math.round((meta.mediaTime ?? now / 1000) * 1e6);
      const cap = meta.captureTime ?? meta.presentationTime ?? now;
      try { encodeFrame(new VideoFrame(video, { timestamp: ts }), cap); } catch (e) { showError(e.message); }
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  }
}

// ---------- démarrage / arrêt ----------
async function start() {
  showError("");
  if (!("VideoEncoder" in window)) return showError("WebCodecs indisponible dans ce navigateur.");
  try {
    const s = await openCamera();
    await makeEncoder(s.width, s.height);
    running = true; frameCount = 0;
    startLoop();
    setStatus("En direct", "live");
    go.textContent = "Arrêter"; go.classList.add("stop");
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  } catch (e) { showError(e.message || String(e)); }
}
function stop() {
  running = false;
  encoder?.close(); encoder = null; encConfig = null;
  stream?.getTracks().forEach((t) => t.stop()); stream = null;
  wakeLock?.release?.(); wakeLock = null;
  setStatus("Connecté", "ok"); go.textContent = "Démarrer la caméra"; go.classList.remove("stop");
}
async function restart() { stop(); await start(); }

go.onclick = () => (running ? stop() : start());
for (const [id, set] of [["lens", (v) => (lens = v)], ["res", (v) => (res = +v)]]) {
  $(id).querySelectorAll("button").forEach((b) => (b.onclick = () => {
    $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    set(b.dataset.v); if (running) restart();
  }));
}
// double-tap sur la vidéo : écran noir pour économiser la batterie
video.ondblclick = () => ($("blackout").style.display = "flex");
$("blackout").onclick = () => ($("blackout").style.display = "none");
document.addEventListener("visibilitychange", async () => { if (document.visibilityState === "visible" && running) { try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {} } });

setInterval(() => {
  const now = performance.now(), dt = (now - lastStats) / 1000;
  const fps = frameCount / Math.max(dt, 0.001);
  statsEl.textContent = running
    ? `${encConfig?.codec} ${encConfig?.width}×${encConfig?.height}\n${fps.toFixed(0)} i/s · ${(sentBytes * 8 / dt / 1e6).toFixed(1)} Mb/s · file ${encoder?.encodeQueueSize ?? 0} · perdues ${dropped}\nhorloge ±${(bestRtt / 2).toFixed(1)} ms`
    : "";
  frameCount = 0; sentBytes = 0; lastStats = now;
}, 1000);

connect();
