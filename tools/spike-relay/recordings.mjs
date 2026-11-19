// Stockage des prises du Studio (pont temporaire avant le cœur Rust, Phase 5).
//
//   POST   /api/upload?take=ID&file=NOM&seq=N   ajoute un morceau à un fichier de la prise (envoi en continu)
//   POST   /api/take?take=ID                     écrit take.json (métadonnées, timeline, synchro)
//   GET    /api/takes                            liste des prises
//   GET    /api/file?take=ID&file=NOM            lit un fichier (avec Range, pour la lecture vidéo)
//   DELETE /api/take?take=ID                     déplace la prise dans recordings/_corbeille
//
// Chaque prise est un dossier : recordings/<ID>/{camera.mp4, ecran.webm, micro.webm, take.json}
import fs from "node:fs";
import path from "node:path";

const SAFE = /^[A-Za-z0-9._-]{1,80}$/;

export function createRecordings(root) {
  const dir = path.resolve(process.env.CONNECTOR_RECORDINGS || path.join(root, "recordings"));
  fs.mkdirSync(dir, { recursive: true });
  const expected = new Map(); // fichier -> prochain numéro de morceau attendu

  const json = (res, code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(obj));
  };
  const takePath = (id, file) => {
    if (!SAFE.test(id) || (file && !SAFE.test(file))) return null;
    return file ? path.join(dir, id, file) : path.join(dir, id);
  };

  function readTakes() {
    const out = [];
    for (const id of fs.readdirSync(dir)) {
      if (id.startsWith("_")) continue;
      const meta = path.join(dir, id, "take.json");
      if (!fs.existsSync(meta)) continue;
      try {
        const take = JSON.parse(fs.readFileSync(meta, "utf8"));
        take.files = fs.readdirSync(path.join(dir, id)).filter((f) => f !== "take.json")
          .map((f) => ({ name: f, size: fs.statSync(path.join(dir, id, f)).size }));
        out.push(take);
      } catch {}
    }
    return out.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  }

  function serveFile(req, res, file) {
    if (!file || !fs.existsSync(file)) return json(res, 404, { error: "introuvable" });
    const size = fs.statSync(file).size;
    const type = file.endsWith(".mp4") ? "video/mp4" : file.endsWith(".webm") ? "video/webm" : "application/octet-stream";
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    if (range) {
      const start = range[1] ? +range[1] : 0, end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
      res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
    fs.createReadStream(file).pipe(res);
  }

  /** Retourne true si la requête a été traitée. */
  return function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/")) return false;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return true; }
    const id = url.searchParams.get("take") ?? "", name = url.searchParams.get("file") ?? "";

    if (url.pathname === "/api/upload" && req.method === "POST") {
      const file = takePath(id, name);
      if (!file) { json(res, 400, { error: "nom invalide" }); return true; }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const seq = +(url.searchParams.get("seq") ?? 0);
      if (seq === 0) fs.writeFileSync(file, Buffer.alloc(0)); // nouveau fichier
      const exp = expected.get(file) ?? 0;
      if (seq !== exp && seq !== 0) { json(res, 409, { error: "morceau hors d'ordre", expected: exp }); req.resume(); return true; }
      const out = fs.createWriteStream(file, { flags: "a" });
      req.pipe(out);
      out.on("finish", () => { expected.set(file, seq + 1); json(res, 200, { ok: true, size: fs.statSync(file).size }); });
      out.on("error", (e) => json(res, 500, { error: e.message }));
      return true;
    }
    if (url.pathname === "/api/take" && req.method === "POST") {
      const file = takePath(id, "take.json");
      if (!file) { json(res, 400, { error: "nom invalide" }); return true; }
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        try {
          const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, JSON.stringify({ ...prev, ...JSON.parse(body), id }, null, 2));
          json(res, 200, { ok: true });
        } catch (e) { json(res, 400, { error: e.message }); }
      });
      return true;
    }
    if (url.pathname === "/api/takes" && req.method === "GET") { json(res, 200, { dir, takes: readTakes() }); return true; }
    if (url.pathname === "/api/file" && req.method === "GET") { serveFile(req, res, takePath(id, name)); return true; }
    if (url.pathname === "/api/take" && req.method === "DELETE") {
      const p = takePath(id);
      if (!p || !fs.existsSync(p)) { json(res, 404, { error: "introuvable" }); return true; }
      const bin = path.join(dir, "_corbeille");
      fs.mkdirSync(bin, { recursive: true });
      fs.renameSync(p, path.join(bin, `${id}-${Date.now()}`));
      json(res, 200, { ok: true });
      return true;
    }
    json(res, 404, { error: "inconnu" });
    return true;
  };
}
