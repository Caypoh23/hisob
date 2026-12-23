"""Who may ask the market of the local server: its own page and the Hisob extension, nobody else."""
import base64, hashlib, http.client, json, os, sys, threading, unittest
from http.server import ThreadingHTTPServer
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server


class Fake:
    def handle(self, path, d):
        return 200, {"path": path, "d": d}


class RouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old = server.MARKET, server.PORT
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.H)
        server.MARKET, server.PORT = Fake(), cls.srv.server_port
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown(); cls.srv.server_close(); server.MARKET, server.PORT = cls.old

    def ask(self, method, path, body=None, **h):
        c = http.client.HTTPConnection("127.0.0.1", server.PORT, timeout=5)
        c.request(method, path, json.dumps(body) if body is not None else None, {"X-Hisob": "1", "Content-Type": "application/json", **h})
        r = c.getresponse(); out = r.status, json.loads(r.read() or b"{}"); c.close()
        return out

    def test_allowed(self):
        self.assertEqual(self.ask("GET", "/market/cat?id=5")[1], {"path": "/market/cat", "d": {"id": "5"}})
        for origin in (f"http://localhost:{server.PORT}", server.EXTENSION):
            self.assertEqual(self.ask("POST", "/market/look", {"id": 5}, Origin=origin)[0], 200)

    def test_refused(self):
        for origin in ("https://uzum.uz", "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "null"):
            self.assertEqual(self.ask("POST", "/market/look", {"id": 5}, Origin=origin)[0], 403)
        self.assertEqual(self.ask("GET", "/market", **{"X-Hisob": "0"})[0], 403)
        self.assertEqual(self.ask("GET", "/market/press")[0], 400)
        self.assertEqual(self.ask("POST", "/market/press", [1])[0], 400)

    def test_extension_address(self):
        with open(os.path.join(server.ROOT, "extension", "manifest.json"), encoding="utf-8") as f:
            key = base64.b64decode(json.load(f)["key"])
        name = "".join(chr(97 + int(c, 16)) for c in hashlib.sha256(key).hexdigest()[:32])
        self.assertEqual(server.EXTENSION, "chrome-extension://" + name)


if __name__ == "__main__":
    unittest.main()
