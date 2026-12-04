#!/usr/bin/env python3
"""Hisob local server: serves the cabinet and proxies Uzum Seller API + Claude Haiku.

Run:  python3 server.py      then open http://localhost:8787
Needs a .env file next to it with ANTHROPIC_API_KEY=... (only for the assistant).
Uses only the Python standard library.
"""
import hashlib, json, os, re, ssl, sys, time, threading, webbrowser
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
# Only the Uzum Seller API calls the cabinet uses are passed on.
ROUTES = [("GET", r"/v1/shops"), ("GET", r"/v1/product/shop/\d+"), ("POST", r"/v1/product/\d+/sendPriceData"), ("GET", r"/v2/fbs/orders"),
          ("POST", r"/v1/fbs/order/\d+/confirm"), ("GET", r"/v1/finance/orders"), ("GET", r"/v1/finance/expenses")]
AI_PER_10_MIN = 30
HITS = {}
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8"}
VALID_TOKENS = {}  # token -> time it was checked with Uzum
LOCK = threading.Lock()


def fetch(url, method="GET", headers=None, body=None, timeout=60):
    req = urlreq.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urlreq.urlopen(req, timeout=timeout, context=SSL) as r:
            return r.status, r.headers.get("Content-Type", "application/json"), r.read(), r.headers
    except urlerr.HTTPError as e:
        return e.code, e.headers.get("Content-Type", "application/json"), e.read(), e.headers
    except Exception as e:
        return 502, "application/json", json.dumps({"error": {"message": f"upstream: {e}"}}).encode(), {}


def lean_finance(raw):
    """Finance rows carry a dozen sizes of the product photo; one small photo is enough for Hisob."""
    try:
        d = json.loads(raw)
    except ValueError:
        return raw
    p = d.get("payload") if isinstance(d, dict) else None
    items = (p or {}).get("orderItems") if isinstance(p, dict) else (d.get("orderItems") if isinstance(d, dict) else None)
    for it in items if isinstance(items, list) else []:
        if isinstance(it, dict) and it.get("productImage"):
            ph = (it.pop("productImage") or {}).get("photo") or {}
            v = ph.get("80") or ph.get("120") or ph.get("240") or next(iter(ph.values()), None) or {}
            it["_img"] = v.get("high") or v.get("low") or "" if isinstance(v, dict) else ""
    return json.dumps(d, ensure_ascii=False).encode()


def token_ok(token, h):
    """The assistant is only for people with a working Uzum key."""
    if not token or len(token) > 512:
        return False
    with LOCK:
        t = VALID_TOKENS.get(h)
    if t and time.time() - t < 600:
        return True
    status, _, _, _ = fetch(UZUM + "/v1/shops", headers={"Authorization": token, "Accept": "application/json"}, timeout=20)
    if status == 200:
        with LOCK:
            VALID_TOKENS[h] = time.time()
        return True
    return False


def rate_ok(h):
    now = time.time()
    with LOCK:
        recent = [t for t in HITS.get(h, []) if now - t < 600]
        if len(recent) >= AI_PER_10_MIN:
            HITS[h] = recent
            return False
        HITS[h] = recent + [now]
        return True


def clean_messages(raw):
    if not isinstance(raw, list):
        return None
    out, total = [], 0
    for m in raw[-20:]:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant") or not isinstance(m.get("content"), str):
            return None
        c = m["content"][:40000]
        if not c.strip():
            continue
        total += len(c)
        out.append({"role": m["role"], "content": c})
    while out and out[0]["role"] != "user":
        out.pop(0)
    if not out or out[-1]["role"] != "user" or total > 90000:
        return None
    return out


class H(BaseHTTPRequestHandler):
    server_version = "Hisob"

    def log_message(self, fmt, *args):
        sys.stderr.write("  %s %s\n" % (self.command, self.path.split("?")[0]))  # never logs tokens

    def send(self, status, ctype, body, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(min(n, 200000)) if n else None

    def do_GET(self):
        self.route()

    def do_POST(self):
        self.route()

    def route(self):
        # Only answer pages opened as localhost: a foreign site re-pointed at 127.0.0.1 gets nothing.
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("localhost", "127.0.0.1"):
            return self.send(403, "text/plain; charset=utf-8", b"Forbidden")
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
        up = self.path[len("/uzum"):]
        if not any(m == self.command and re.fullmatch(r, up.split("?")[0]) for m, r in ROUTES):
            return self.send(404, "application/json", json.dumps({"error": {"message": "Этот запрос к Uzum Hisob не пересылает"}}).encode())
        url = UZUM + up
        headers = {"Authorization": self.headers.get("Authorization", ""), "Accept": "application/json"}
        data = self.body()
        if data is not None:
            headers["Content-Type"] = "application/json"
        status, ctype, out, h = fetch(url, self.command, headers, data)
        if status == 200 and up.split("?")[0] == "/v1/finance/orders":
            out = lean_finance(out)
        # Uzum's rate-limit headers go back to the page, so the cabinet can pace itself.
        extra = {k: h.get(k) for k in ("Retry-After", "X-RateLimit-Remaining", "X-RateLimit-Replenish-Rate", "X-RateLimit-Burst-Capacity",
                                       "X-RateLimit-Requested-Tokens", "X-RateLimit-Limit-Per-Day", "X-RateLimit-Remaining-Per-Day") if h and h.get(k) is not None}
        self.send(status, ctype, out, extra)

    def ai(self):
        if not KEY:
            return self.send(500, "application/json", json.dumps({"error": {"message": "Нет ANTHROPIC_API_KEY в файле .env"}}).encode())
        token = self.headers.get("Authorization", "")
        h = hashlib.sha256(token.encode()).hexdigest()
        if not token_ok(token, h):
            return self.send(401, "application/json", json.dumps({"error": {"message": "Нужен рабочий ключ Uzum"}}).encode())
        if not rate_ok(h):
            return self.send(429, "application/json", json.dumps({"error": {"message": "Слишком много вопросов подряд — подождите несколько минут"}}).encode())
        try:
            b = json.loads(self.body() or b"{}")
            max_tokens = max(1, min(int(b.get("max_tokens") or 1024), 1500))
        except Exception:
            return self.send(400, "application/json", b'{"error":{"message":"bad json"}}')
        messages = clean_messages(b.get("messages"))
        if not messages:
            return self.send(400, "application/json", json.dumps({"error": {"message": "Неверный формат сообщений"}}).encode())
        payload = {"model": MODEL, "max_tokens": max_tokens, "messages": messages}
        if isinstance(b.get("system"), str) and b["system"].strip():
            payload["system"] = b["system"][:8000]
        status, ctype, out, _ = fetch(ANTHROPIC, "POST", {"x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"}, json.dumps(payload).encode(), timeout=120)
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
