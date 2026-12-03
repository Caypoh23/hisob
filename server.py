#!/usr/bin/env python3
"""Hisob local server: serves the cabinet and proxies Uzum Seller API + Claude Haiku.

Run:  python3 server.py      then open http://localhost:8787
Needs a .env file next to it with ANTHROPIC_API_KEY=... (only for the assistant).
Uses only the Python standard library.
"""
import json, os, ssl, sys, time, threading, webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib import request as urlreq, error as urlerr

ROOT = os.path.dirname(os.path.abspath(__file__))
UZUM = "https://api-seller.uzum.uz/api/seller-openapi"
ANTHROPIC = "https://api.anthropic.com/v1/messages"


def load_env():
    env = {}
    p = os.path.join(ROOT, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    return {**env, **{k: v for k, v in os.environ.items() if k in ("ANTHROPIC_API_KEY", "AI_MODEL", "PORT")}}


ENV = load_env()
PORT = int(ENV.get("PORT", 8787))
MODEL = ENV.get("AI_MODEL", "claude-haiku-5-5")
KEY = ENV.get("ANTHROPIC_API_KEY", "")

try:
    import certifi  # present in Anaconda and most installs
    SSL = ssl.create_default_context(cafile=certifi.where())
except Exception:
    SSL = ssl.create_default_context()

STATIC = {"/": "index.html", "/index.html": "index.html", "/styles.css": "styles.css", "/config.js": "config.js"}
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8"}
VALID_TOKENS = {}  # token -> time it was checked with Uzum
LOCK = threading.Lock()


def fetch(url, method="GET", headers=None, body=None, timeout=60):
    req = urlreq.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urlreq.urlopen(req, timeout=timeout, context=SSL) as r:
            return r.status, r.headers.get("Content-Type", "application/json"), r.read()
    except urlerr.HTTPError as e:
        return e.code, e.headers.get("Content-Type", "application/json"), e.read()
    except Exception as e:
        return 502, "application/json", json.dumps({"error": f"upstream: {e}"}).encode()


def token_ok(token):
    """The assistant is only for people with a working Uzum key."""
    if not token:
        return False
    with LOCK:
        t = VALID_TOKENS.get(token)
    if t and time.time() - t < 600:
        return True
    status, _, _ = fetch(UZUM + "/v1/shops", headers={"Authorization": token, "Accept": "application/json"}, timeout=20)
    if status == 200:
        with LOCK:
            VALID_TOKENS[token] = time.time()
        return True
    return False


class H(BaseHTTPRequestHandler):
    server_version = "Hisob"

    def log_message(self, fmt, *args):
        sys.stderr.write("  %s %s\n" % (self.command, self.path.split("?")[0]))  # never logs tokens

    def send(self, status, ctype, body):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else None

    def do_GET(self):
        self.route()

    def do_POST(self):
        self.route()

    def route(self):
        path = self.path.split("?")[0]
        if path.startswith("/uzum/"):
            return self.uzum()
        if path == "/ai" and self.command == "POST":
            return self.ai()
        if self.command == "GET":
            rel = STATIC.get(path) or (path[1:] if path.startswith("/js/") and path.endswith(".js") and ".." not in path else None)
            if rel:
                f = os.path.join(ROOT, rel)
                if os.path.isfile(f):
                    return self.send(200, TYPES.get(os.path.splitext(f)[1], "application/octet-stream"), open(f, "rb").read())
        self.send(404, "text/plain; charset=utf-8", b"Not found")

    def uzum(self):
        url = UZUM + self.path[len("/uzum"):]
        headers = {"Authorization": self.headers.get("Authorization", ""), "Accept": "application/json"}
        data = self.body()
        if data is not None:
            headers["Content-Type"] = "application/json"
        status, ctype, out = fetch(url, self.command, headers, data)
        self.send(status, ctype, out)

    def ai(self):
        if not KEY:
            return self.send(500, "application/json", json.dumps({"error": {"message": "Нет ANTHROPIC_API_KEY в файле .env"}}).encode())
        if not token_ok(self.headers.get("Authorization", "")):
            return self.send(401, "application/json", json.dumps({"error": {"message": "Нужен рабочий ключ Uzum"}}).encode())
        try:
            b = json.loads(self.body() or b"{}")
        except Exception:
            return self.send(400, "application/json", b'{"error":"bad json"}')
        payload = {"model": MODEL, "max_tokens": min(int(b.get("max_tokens") or 1024), 1500), "messages": b.get("messages") or []}
        if b.get("system"):
            payload["system"] = str(b["system"])[:20000]
        status, ctype, out = fetch(ANTHROPIC, "POST", {"x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"}, json.dumps(payload).encode(), timeout=120)
        self.send(status, ctype, out)


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    url = f"http://localhost:{PORT}"
    print(f"\n  Hisob запущен: {url}\n  Помощник: {'включён, модель ' + MODEL if KEY else 'выключен — добавьте ANTHROPIC_API_KEY в .env'}\n  Остановить: Ctrl+C\n")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
