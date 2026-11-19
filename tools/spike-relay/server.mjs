// Preuve B — relais local iPhone -> PC.
// - HTTPS :8443 sert la page iPhone (phone/) sur "/" et la page de mesure sur "/viewer"
// - "/ca.crt" sert le certificat de l'autorité locale (à installer sur l'iPhone)
// - WebSocket "/ws?role=phone|viewer" : relaie les paquets vidéo du téléphone vers les viewers,
//   et les messages de contrôle texte dans les deux sens. Répond aux "ping" pour la synchro d'horloge.
import https from "node:https";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createRecordings } from "./recordings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const PORT = Number(process.env.RELAY_HTTPS_PORT || 8443);   // iPhone (réseau local, HTTPS)
const LOCAL_PORT = Number(process.env.RELAY_LOCAL_PORT || 8080); // PC (localhost, HTTP)
const certs = path.join(root, "certs");

const server = https.createServer({
  key: fs.readFileSync(path.join(certs, "server.key")),
  cert: fs.readFileSync(path.join(certs, "server.crt")),
});

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json" };

function send(res, file, type) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("introuvable"); }
    res.writeHead(200, { "Content-Type": type || TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(buf);
  });
}

// Accès local en HTTP (localhost = contexte sécurisé, pas besoin de faire confiance au certificat sur le PC)
const localServer = http.createServer();

// ---- Installation du certificat sur l'iPhone, en HTTP simple (pas d'avertissement Safari) ----
const SETUP_PORT = Number(process.env.RELAY_SETUP_PORT || 8081);
function mobileconfig() {
  const der64 = fs.readFileSync(path.join(certs, "ca.crt"), "utf8").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>PayloadContent</key><array><dict>
    <key>PayloadCertificateFileName</key><string>connector-local-ca.cer</string>
    <key>PayloadContent</key><data>${der64}</data>
    <key>PayloadDescription</key><string>Autorité locale de Connector : permet à l'iPhone de se connecter au PC en HTTPS.</string>
    <key>PayloadDisplayName</key><string>Connector Local CA</string>
    <key>PayloadIdentifier</key><string>app.connector.local.ca.cert</string>
    <key>PayloadType</key><string>com.apple.security.root</string>
    <key>PayloadUUID</key><string>5E2B9C1A-7F3D-4B8E-A6C2-1D9F0E7B3A54</string>
    <key>PayloadVersion</key><integer>1</integer>
  </dict></array>
  <key>PayloadDisplayName</key><string>Connector</string>
  <key>PayloadDescription</key><string>Connector par Ridwane Ladany — certificat pour relier cet iPhone à Connector sur ton PC.</string>
  <key>PayloadIdentifier</key><string>app.connector.local.ca</string>
  <key>PayloadOrganization</key><string>Ridwane Ladany</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>8A41D6E2-3C9B-4F75-B0E8-6D2A1C4F9B37</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict></plist>`;
}
const setupServer = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/connector.mobileconfig") {
    res.writeHead(200, { "Content-Type": "application/x-apple-aspen-config", "Content-Disposition": 'attachment; filename="connector.mobileconfig"', "Cache-Control": "no-store" });
    return res.end(mobileconfig());
  }
  if (url.pathname === "/logo.svg") return send(res, path.join(root, "assets/brand/logo.svg"));
  if (url.pathname !== "/") { res.writeHead(404); return res.end(); }
  const host = (req.headers.host || "").split(":")[0];
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connector — Installation</title>
<style>body{margin:0;background:#000;color:#FCFCFD;font:16px/1.5 -apple-system,system-ui,sans-serif;padding:28px 20px}h1{font-size:24px;letter-spacing:-.02em;margin:14px 0 18px}
img{width:52px;height:52px;border-radius:23%;box-shadow:0 0 0 1px #3A3A42}.s{display:flex;gap:12px;margin:0 0 16px}.s b{flex:none;width:26px;height:26px;border-radius:50%;background:rgba(0,82,255,.2);color:#5C8DFF;display:grid;place-items:center;font-size:13px}
a.btn{display:block;text-align:center;background:#0052FF;color:#fff;text-decoration:none;font-weight:600;font-size:17px;padding:15px;border-radius:14px;margin:8px 0 26px}a.sec{background:#1C1C1F}.m{color:#A8A8B3;font-size:14px}</style></head>
<body><img src="/logo.svg" alt=""><h1>Relier ton iPhone à Connector</h1>
<div class="s"><b>1</b><div>Touche le bouton ci-dessous, puis <b style="all:unset;font-weight:600">Autoriser</b>.</div></div>
<a class="btn" href="/connector.mobileconfig">Télécharger le profil Connector</a>
<div class="s"><b>2</b><div>Ouvre <b style="all:unset;font-weight:600">Réglages</b> → en haut « Profil téléchargé » (ou Général → VPN et gestion de l'appareil) → <b style="all:unset;font-weight:600">Installer</b> → code de l'iPhone → Installer.</div></div>
<div class="s"><b>3</b><div>Réglages → Général → Informations → tout en bas <b style="all:unset;font-weight:600">Réglages des certificats</b> → active « Connector Local CA ».</div></div>
<div class="s"><b>4</b><div>Reviens ici et ouvre la caméra :</div></div>
<a class="btn sec" href="https://${host}:${PORT}/">Ouvrir Connector en HTTPS</a>
<p class="m">Le profil ne contient qu'un certificat. Tu peux le supprimer quand tu veux depuis Réglages → Général → VPN et gestion de l'appareil.</p></body></html>`);
});

const recordings = createRecordings(root);

const onRequest = (req, res) => {
  const url = new URL(req.url, "https://x");
  if (recordings(req, res, url)) return;
  if (url.pathname === "/ca.crt") return send(res, path.join(certs, "ca.crt"), "application/x-x509-ca-cert");
  if (url.pathname === "/viewer") return send(res, path.join(here, "viewer.html"));
  if (url.pathname === "/logo.svg") return send(res, path.join(root, "assets/brand/logo.svg"));
  const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const file = path.resolve(root, "phone", rel);
  if (!file.startsWith(path.resolve(root, "phone"))) { res.writeHead(403); return res.end(); }
  send(res, file);
};
server.on("request", onRequest);
localServer.on("request", onRequest);

const wss = new WebSocketServer({ noServer: true });
for (const s of [server, localServer]) {
  s.on("upgrade", (req, socket, head) => {
    if (new URL(req.url, "https://x").pathname !== "/ws") return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
}
const viewers = new Set();
let phone = null;
let lastConfig = null;

function toViewers(data, isBinary) {
  for (const v of viewers) if (v.readyState === 1 && v.bufferedAmount < 4e6) v.send(data, { binary: isBinary });
}

wss.on("connection", (ws, req) => {
  const role = new URL(req.url, "https://x").searchParams.get("role");
  if (role === "viewer") {
    viewers.add(ws);
    if (lastConfig) ws.send(lastConfig);
    if (phone?.readyState === 1) phone.send(JSON.stringify({ t: "keyframe" }));
    ws.on("message", (data, isBinary) => {
      if (isBinary) return;
      const msg = JSON.parse(data.toString());
      if (msg.t === "ping") return ws.send(JSON.stringify({ t: "pong", c: msg.c, s: Date.now() }));
      if (phone?.readyState === 1) phone.send(data.toString()); // contrôle -> téléphone
    });
    ws.on("close", () => viewers.delete(ws));
    console.log(`viewer connecté (${viewers.size})`);
    return;
  }
  // téléphone
  if (phone) phone.close();
  phone = ws;
  console.log(`iPhone connecté depuis ${req.socket.remoteAddress}`);
  toViewers(JSON.stringify({ t: "phone", connected: true }), false);
  ws.on("message", (data, isBinary) => {
    if (isBinary) return toViewers(data, true);
    const text = data.toString();
    const msg = JSON.parse(text);
    if (msg.t === "ping") return ws.send(JSON.stringify({ t: "pong", c: msg.c, s: Date.now() }));
    if (msg.t === "config") lastConfig = text;
    toViewers(text, false);
  });
  ws.on("close", () => {
    if (phone === ws) phone = null;
    console.log("iPhone déconnecté");
    toViewers(JSON.stringify({ t: "phone", connected: false }), false);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  console.log(`Relais prêt sur le port ${PORT}`);
  for (const ip of ips) console.log(`  iPhone : https://${ip}:${PORT}/      certificat : https://${ip}:${PORT}/ca.crt`);
});
localServer.listen(LOCAL_PORT, "127.0.0.1", () => console.log(`  PC (mesure) : http://localhost:${LOCAL_PORT}/viewer`));
setupServer.listen(SETUP_PORT, "0.0.0.0", () => console.log(`  Installation du certificat sur l'iPhone : http://<IP du PC>:${SETUP_PORT}/`));
