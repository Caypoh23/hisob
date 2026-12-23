"""python3 -m unittest discover tests   (no network: the cabinet is imitated)"""
import json, os, stat, sys, tempfile, threading, time, unittest
from urllib import parse as urlparse
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from autobid import Autobid, CabinetError, SignedOut, decide, site_client

T = 1_800_000_000
ROWS = [{"bid": 5.0, "share": 20.0}, {"bid": 9.0, "share": 50.0}, {"bid": 12.0, "share": 60.0}, {"bid": 20.0, "share": 90.0}]
LOGIN = {"login": "+998 90 123-45-67", "password": "p&w=1"}
CLIENT = "Y2xpZW50OnNlY3JldA=="


def ad(**k):
    return {"id": 1, "pid": 10, "status": "ACTIVE", "bid": 10.0, "min": 3.0, "max": 40.0, "version": 1, "title": "Т", **k}


def go(a=None, top=30, days=30, share=50, rows=ROWS, **k):
    return decide(a or ad(), {"max": top, "days": days}, rows, share, T, **k)


class Fake:
    """The cabinet: two products in one shop."""
    def __init__(self):
        self.ads = {1: self.mk(1, 10, 10.0), 2: self.mk(2, 20, 15.0)}
        self.valid, self.renew, self.puts, self.camp, self.fail, self.lie, self.bad, self.hook = "A", "R", [], [], None, False, False, None

        self.pages, self.logins, self.throttle, self.shops, self.no_hint = [], [], False, [5], False

    def mk(self, i, pid, bid):
        return {"id": i, "productId": pid, "shopId": 5, "ownerSellerId": 7, "status": "ACTIVE", "commissionPercentage": bid, "minCpoCommission": 3, "maxCpoCommission": 40, "version": 1, "productDetails": {"title": {"ru": f"Товар {pid}"}}}

    def __call__(self, url, method, headers, body, timeout):
        status, d = self.answer(urlparse.urlsplit(url), method, headers, body)
        return status, "application/json", d.encode() if isinstance(d, str) else json.dumps(d).encode(), {}

    def answer(self, u, method, headers, body):
        p = u.path
        if u.netloc == "seller.uzum.uz":  # the sign-in page and its scripts
            self.pages.append(p)
            return 200, {"/seller/signin": '<script src="/_nuxt/entry-aa.js">', "/_nuxt/entry-aa.js": 'a=["./chunk-bb.js","./chunk-cc.js"];`Bearer ${t}`', "/_nuxt/chunk-cc.js": f'const kt="{CLIENT}",A=t?`Bearer ${{t}}`:`Basic ${{kt}}`;'}.get(p, "")
        if p.endswith("/oauth/token"):
            if headers["Authorization"] != "Basic " + CLIENT:
                return 401, {"error": "invalid_client"}
            q = dict(urlparse.parse_qsl(body.decode()))
            if q["grant_type"] == "password":
                self.logins.append(q["username"])
                if self.throttle: return 400, {"errors": [{"code": "account-throttling-002"}]}
                if q["password"] != LOGIN["password"]: return 400, {"errors": [{"code": "bad-request-001"}]}
                return 200, {"access_token": self.valid, "refresh_token": self.renew}
            if q["refresh_token"] != self.renew:
                return 400, {"error": "invalid_grant"}
            self.valid, self.renew = self.valid + "x", self.renew + "x"
            return 200, {"access_token": self.valid, "refresh_token": self.renew}
        if headers["Authorization"] != "Bearer " + self.valid:
            return 401, {}
        if p.endswith("/seller/shop/"):
            return 200, [{"id": i} for i in self.shops]
        if p.endswith("/advertisements/search"):
            return 200, {"payload": {"x": 1} if self.bad else {"advertisements": list(self.ads.values())}}
        if "/leaderboard/product/" in p:
            if self.hook: self.hook()
            if self.no_hint: return 400, {}
            return 200, {"payload": {"entries": [{"cpoCommission": r["bid"], "trafficPercent": r["share"]} for r in ROWS]}}
        if method == "PUT":
            b, a = json.loads(body), self.ads[int(p.rsplit("/", 1)[1])]
            self.puts.append((a["id"], b))
            if self.fail: return self.fail, {}
            if b["version"] != a["version"]: return 409, {}
            if not self.lie: a.update({k: v for k, v in b.items() if k != "version"}, version=a["version"] + 1)
            return 200, {"payload": {k: a[k] for k in ("id", "commissionPercentage", "status", "version")}}
        if u.netloc.startswith("analytics"):
            q = json.loads(body)["query"]
            return 200, {"data": [{**{m: "5" for m in q["measures"]}, q["dimensions"][0]: v} for v in q["filters"][0]["values"]]}
        if p.endswith("/ad-campaign"):
            q = dict(urlparse.parse_qsl(u.query))
            if q.get("statusGroup") != "ALL" or len(q.get("from", "")) != 10 or len(q.get("to", "")) != 10: return 400, {"errors": [{"message": "Bad request"}]}
            return 200, {"payload": [{"id": 77, "title": "К", "status": {"pause": "PAUSED"}.get((self.camp or [""])[-1], "ACTIVE")}]}
        if "/ad-campaign/77/" in p:
            self.camp.append(p.rsplit("/", 1)[1])
            return 200, {"payload": {}}
        return 404, {}


class Rules(unittest.TestCase):
    def test_cheapest_bid_for_the_share(self):
        self.assertEqual(go()[:2], ("bid", 9.0)); self.assertEqual(go(ad(bid=9.0))[0], "hold")

    def test_ceiling_first(self):
        self.assertEqual(go(ad(bid=25.0), top=12, share=95)[:2], ("bid", 12))
        self.assertEqual(go(ad(bid=9.0), top=15, share=80)[:2], ("bid", 12.0)); self.assertEqual(go(ad(bid=4.0), top=4)[0], "hold")

    def test_up_step_by_step(self):
        self.assertEqual(go(ad(bid=9.0), share=90)[:2], ("bid", 12.0)); self.assertEqual(go(ad(bid=12.0), share=90)[:2], ("bid", 15.0))
        last = {"t": T - 3600, "seen": T, "kind": "bid", "to": 9.0}
        self.assertEqual(go(ad(bid=9.0), share=90, last=last)[0], "hold"); self.assertEqual(go(ad(bid=9.0), share=90, stage="save")[0], "hold")

    def test_pause_and_resume(self):
        self.assertEqual(go(top=2)[0], "pause"); self.assertEqual(go(days=3)[0], "pause")
        off, by = ad(status="PAUSED"), lambda w, **k: {"t": T, "seen": T, "kind": "pause", "to": None, "why": w, **k}
        self.assertEqual([go(off)[0], go(off, last=by("hand"))[0], go(off, days=10, last=by("stock"))[0], go(off, top=3, last=by("loss"))[0]], ["hold"] * 4)
        self.assertEqual([go(off, last=by("stock"))[0], go(off, last=by("loss"))[0]], ["resume"] * 2)
        self.assertEqual(go(days=3, last=by("stock", seen=T - 60))[0], "hold"); self.assertEqual(go(days=3, last=by("stock", seen=T - 90000))[0], "pause")

    def test_hands_off_unknown_and_stale(self):
        last = {"t": T - 90000, "seen": T - 60, "kind": "bid", "to": 9.0}
        self.assertIn("вручную", go(ad(bid=11.0), last=last)[2]); self.assertEqual(go(ad(bid=35.0), last=last)[:2], ("bid", 30))
        self.assertEqual([go(top=None)[0], go(rows=[])[0], go(top=2, fresh=False)[0]], ["hold"] * 3)


    def lim(self, a=None, top=30, days=30, goal="profit", even=30, last=None, **k):
        return decide(a or ad(), {"max": top, "days": days, "goal": goal, "even": even}, ROWS, 50, T, last, **k)

    def test_goals(self):
        # share × (30 − bid): 500, 1050, 1080, 900 → 12%; the 9% rung gives nearly the same and is not worth a change
        self.assertEqual(self.lim(ad(bid=20.0))[:2], ("bid", 12.0)); self.assertEqual(self.lim(ad(bid=9.0))[0], "hold")
        self.assertEqual(self.lim(ad(bid=12.0), goal="sales")[:2], ("bid", 15.0)); self.assertEqual(self.lim(ad(bid=25.0), goal="clear")[:2], ("bid", 20.0))
        self.assertEqual(self.lim(ad(bid=20.0), goal="clear", days=3)[0], "hold"); self.assertEqual(self.lim(goal="clear", days=0)[0], "pause")
        self.assertLessEqual(self.lim(ad(bid=9.0), goal="sales", top=11)[1] or 0, 11)

    def test_hours(self):
        self.assertEqual(self.lim(ad(bid=12.0), hour="-")[:2], ("bid", 9.0)); self.assertEqual(self.lim(ad(bid=19.0), hour="+")[:2], ("bid", 20.0))
        low = {"t": T - 3600, "seen": T, "kind": "bid", "to": 9.0, "why": "x", "lvl": "-", "high": 20.0}
        self.assertEqual(self.lim(ad(bid=9.0), goal="sales", last=low)[:2], ("bid", 20.0)); self.assertEqual(self.lim(ad(bid=9.0), goal="sales", last={**low, "lvl": ""})[0], "hold")

    def test_month_limit(self):
        self.assertEqual(self.lim(ad(bid=12.0), stage="save")[:2], ("bid", 9.0)); self.assertEqual(self.lim(stage="stop")[0], "pause"); self.assertEqual(self.lim(top=None, stage="stop")[0], "pause")
        by = {"t": T, "seen": T, "kind": "pause", "to": None, "why": "limit"}; off = ad(status="PAUSED")
        self.assertEqual([self.lim(off, last=by, stage="stop")[0], self.lim(off, last=by)[0], self.lim(off, last=by, days=3)[0], self.lim(off, last=by, fresh=False)[0]], ["hold", "resume", "hold", "hold"])


class Work(unittest.TestCase):
    def env(self, mode="on", top=30, days=30, signed=True):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        f, now = Fake(), [T]; a = Autobid(d.name, f, lambda: now[0], gap=0); self.dir = d.name
        if signed: self.assertEqual(a.handle("/ads/signin", LOGIN)[0], 200)
        a.configure({"mode": mode, "limits": [{"pid": p, "max": top, "days": days} for p in (10, 20)]})
        return f, a, now

    def test_sign_in(self):
        f, a, _ = self.env("off", signed=False); self.assertFalse(a.state()["signed"])
        self.assertEqual(a.handle("/ads/signin", {"login": " ", "password": ""})[0], 400); self.assertFalse(f.logins)
        st, s = a.handle("/ads/signin", {**LOGIN, "password": "no"}); self.assertEqual(st, 502); self.assertIn("неверный", s["error"]); self.assertFalse(a.state()["signed"])
        n = len(f.pages); a.handle("/ads/signin", {**LOGIN, "password": "no"}); self.assertEqual(len(f.pages), n)
        f.throttle = True; self.assertIn("подождать", a.handle("/ads/signin", LOGIN)[1]["error"]); f.throttle = False
        st, s = a.handle("/ads/signin", LOGIN); self.assertEqual((st, s["signed"], f.logins[-1]), (200, True, "+998901234567"))
        kept = json.dumps([a.box.data, a.cab.box.data])
        self.assertNotIn(LOGIN["password"], kept + json.dumps(s)); self.assertNotIn(CLIENT, json.dumps(s)); self.assertNotIn(f.renew, s.values())
        f.valid = "A2"; self.assertEqual(len(a.fetch()), 2)  # an ended access token is renewed by itself
        self.assertEqual(stat.S_IMODE(os.stat(os.path.join(self.dir, "cabinet.json")).st_mode), 0o600)
        f.valid = "other"; f.renew = "gone"
        with self.assertRaises(SignedOut): a.fetch()
        a.handle("/ads/signout", {}); self.assertFalse(a.state()["signed"])

    def budget(self, a, spent, limit=1000, tail=0, rate=0, month=None, **k):
        a.configure({"limits": [{"pid": p, "max": 30, "days": 30, "goal": "sales"} for p in (10, 20)], "budget": {"limit": limit, "spent": spent, "tail": tail, "rate": rate, "month": month or time.strftime("%Y-%m", time.gmtime(a.clock() + 18000))}, **k})

    def test_limit_stops_and_comes_back(self):
        f, a, now = self.env("trial"); self.budget(a, 990, tail=20); a.tick()
        self.assertEqual((f.puts, f.camp, {x["act"] for x in a.state()["ads"]}, a.top[0]["plan"]), ([], [], {"pause"}, "pause"))
        a.configure({"mode": "on"}); a.tick()
        self.assertEqual((a.stage(), [p[1]["status"] for p in f.puts], f.camp), ("stop", ["PAUSED"] * 2, ["pause"])); self.assertTrue(a.top[0]["held"])
        self.budget(a, 700); self.assertEqual(a.stage(), "stop")  # it does not switch back and forth within the month
        a.tick(); self.assertEqual(len(f.puts), 2)
        self.budget(a, 700, limit=5000); a.tick(); self.assertEqual((a.stage(), [p[1]["status"] for p in f.puts[2:]], f.camp), ("", ["ACTIVE"] * 2, ["pause", "resume"]))
        self.budget(a, 5000, limit=5000); a.tick(); self.assertEqual(a.stage(), "stop"); now[0] += 40 * 86400
        self.assertEqual(a.stage(), ""); n = len(f.puts); a.tick(); self.assertEqual((len(f.puts), len(f.camp)), (n, 3))  # old data: nothing is changed
        self.budget(a, 0, limit=5000); a.tick(); self.assertEqual((len(f.puts), len(f.camp)), (n + 2, 4))

    def test_other_shops_are_left_alone(self):
        f, a, _ = self.env(); f.shops = [5, 6, 8]; f.ads[3] = {**f.mk(3, 30, 25.0), "shopId": 6}
        self.budget(a, 2000, shops=[5]); a.tick(); s = a.state()
        self.assertEqual(([x["pid"] for x in s["ads"]], s["others"], f.ads[3]["status"], f.camp), ([10, 20], {"shops": 2, "ads": 1}, "ACTIVE", []))
        self.assertEqual({i for i, _ in f.puts}, {1, 2}); self.assertEqual(len(s["top"]), 1)

    def test_no_hint_keeps_only_the_ceiling(self):
        f, a, _ = self.env(top=12); f.no_hint = True; a.once()
        self.assertEqual(f.puts, [(2, {"commissionPercentage": 12.0, "version": 1})]); self.assertIn("не ответил", a.state()["ads"][0]["why"])

    def test_limit_stage(self):
        f, a, now = self.env("off")
        for spent, tail, rate, want in ((100, 0, 0, ""), (850, 0, 0, ""), (850, 0, 500, "save"), (850, 160, 0, "stop"), (1000, 0, 0, "stop")):
            self.budget(a, spent, tail=tail, rate=rate); self.assertEqual(a.stage(), want, (spent, tail, rate))
        self.budget(a, 2000, month="2001-01"); self.assertEqual(a.stage(), "")
        self.budget(a, 900, rate=100); now[0] += 86400 * 1.5; self.assertEqual(a.stage(), "stop")  # the page is closed, the money goes on
        for bad in ({"hours": "123"}, {"budget": {"limit": 0}}, {"limits": [{"pid": 1, "max": 5, "goal": "x"}]}):
            self.assertEqual(a.handle("/ads/config", {"limits": [], **bad})[0], 400)

    def test_hours_and_market(self):
        f, a, now = self.env(); at = time.gmtime(T + 18000); i = at.tm_wday * 24 + at.tm_hour; plan = ["0"] * 168; plan[i] = "-"
        self.budget(a, 0, hours="".join(plan)); self.assertEqual(a.hour(), "-"); a.once(); self.assertEqual([p[1]["commissionPercentage"] for p in f.puts], [9.0, 9.0])
        now[0] += 3600; self.assertEqual(a.hour(), ""); a.once(); self.assertEqual([p[1]["commissionPercentage"] for p in f.puts[2:]], [12.0, 12.0])  # back at once
        self.assertIsNone(a.state()["ads"][0]["was"]); now[0] += 3 * 86400; a.once(); self.assertEqual(a.state()["ads"][0]["was"]["rows"], ROWS)

    def test_site_client(self):
        f = Fake(); self.assertEqual(site_client(f), CLIENT); self.assertEqual(len(f.pages), len(set(f.pages)))
        self.assertIsNone(site_client(lambda *a: (403, "", b"no", {})))

    def test_off_and_trial_never_write(self):
        f, a, _ = self.env("off"); a.tick(); self.assertFalse(f.puts); self.assertIsNone(a.checked)
        f, a, _ = self.env("trial"); self.assertEqual(len(a.once()), 2); self.assertEqual(a.once(), []); self.assertFalse(f.puts)

    def test_on_writes_once_and_verifies(self):
        f, a, _ = self.env(); a.once(); a.once()
        self.assertEqual(f.puts, [(1, {"commissionPercentage": 9.0, "version": 1}), (2, {"commissionPercentage": 9.0, "version": 1})])
        f, a, _ = self.env(); f.lie = True; self.assertEqual(a.once(), []); self.assertIn("не подтвердил", a.state()["ads"][0]["why"])

    def test_restock(self):
        f, a, now = self.env(days=2); a.once(); self.assertEqual(f.ads[1]["status"], "PAUSED")
        a.configure({"limits": [{"pid": 10, "max": 30, "days": 60}]}); now[0] += 3600; a.once()
        self.assertEqual((f.ads[1]["status"], f.ads[2]["status"]), ("ACTIVE", "PAUSED"))

    def test_errors_stop_the_pass(self):
        f, a, _ = self.env(); f.ads[3], f.ads[4], f.fail = f.mk(3, 10, 14.0), f.mk(4, 20, 14.0), 400
        with self.assertRaises(CabinetError): a.once()
        self.assertEqual(len(f.puts), 3)
        f, a, _ = self.env(); f.bad = True; a.tick(); self.assertIn("незнакомом", a.problem); self.assertFalse(f.puts)

    def test_skip_and_bad_settings(self):
        f, a, _ = self.env(); a.configure({"skip": [10]}); a.once(); self.assertEqual([i for i, _ in f.puts], [2])
        for bad in ({"mode": "x"}, {"share": 0}, {"limits": [{"pid": 1, "max": 500}]}): self.assertEqual(a.handle("/ads/config", bad)[0], 400)

    def test_stop_in_the_middle(self):
        f, a, _ = self.env(); f.hook = lambda: a.configure({"mode": "off"}); a.once(); self.assertFalse(f.puts)

    def test_press_goes_before_a_pass(self):
        f, a, _ = self.env(); t = []
        def press():
            f.hook = None; t.append(threading.Thread(target=a.apply, args=(20, "pause"))); t[0].start()
            while not a.waiting: pass
        f.hook = press; a.once(); t[0].join(5)
        self.assertEqual(f.puts, [(2, {"status": "PAUSED", "version": 1})]); self.assertTrue(a.wake.is_set())

    def test_buttons_stats_and_revert(self):
        f, a, _ = self.env(); a.once(); a.stats(); s = a.state()
        self.assertEqual((s["ads"][0]["stat"]["impressions"], s["top"][0]["spend"], s["topError"], s["changed"]), (5, 5, "", 2))
        self.assertEqual(a.handle("/ads/bid", {"pid": 10, "kind": "bid", "bid": 1})[0], 502); self.assertEqual(a.handle("/ads/bid", {"pid": 99, "kind": "pause"})[0], 502)
        self.assertEqual(a.handle("/ads/bid", {"pid": 10, "kind": "pause"})[0], 200); a.once(); self.assertEqual(f.ads[1]["status"], "PAUSED")
        self.assertEqual(a.handle("/ads/campaign", {"id": 77, "kind": "pause"})[0], 200); self.assertEqual(f.camp, ["pause"])
        self.assertEqual(a.handle("/ads/revert", {})[0], 200); self.assertEqual((a.mode, a.state()["changed"]), ("off", 0))
        self.assertEqual([(x["commissionPercentage"], x["status"]) for x in f.ads.values()], [(10, "ACTIVE"), (15, "ACTIVE")])


if __name__ == "__main__":
    unittest.main()
