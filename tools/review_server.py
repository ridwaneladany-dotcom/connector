"""Petit serveur local pour les pages de revue du projet.

- Sert docs/ en statique sur http://127.0.0.1:4780  (ex. /analyse/, /brand/)
- GET  /api/feedback/<page> -> renvoie docs/<page>/retours.json s'il existe
- POST /api/feedback/<page> -> enregistre les réponses du formulaire dans docs/<page>/retours.json
"""
import json
import re
import sys
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4780
API = re.compile(r"^/api/feedback/([a-z0-9-]+)$")


def feedback_file(page):
    folder = DOCS / page
    return folder / "retours.json" if folder.is_dir() else None


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DOCS), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        m = API.match(self.path)
        if m:
            f = feedback_file(m.group(1))
            if f and f.exists():
                return self._json(200, json.loads(f.read_text(encoding="utf-8")))
            return self._json(404, {"error": "aucune réponse"})
        return super().do_GET()

    def do_POST(self):
        m = API.match(self.path)
        f = feedback_file(m.group(1)) if m else None
        if not f:
            return self._json(404, {"error": "page inconnue"})
        length = int(self.headers.get("Content-Length", 0))
        if length > 200_000:
            return self._json(413, {"error": "trop gros"})
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self._json(400, {"error": "JSON invalide"})
        record = {"enregistre_le": datetime.now(timezone.utc).isoformat(), "reponses": data}
        f.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
        return self._json(200, {"ok": True})


if __name__ == "__main__":
    print(f"Pages de revue servies sur http://127.0.0.1:{PORT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
