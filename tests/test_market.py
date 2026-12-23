"""python3 -m unittest discover tests   (no network: the storefront is imitated)"""
import json, os, sys, tempfile, time, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from market import CLICKS, DAY, HOUR, Market, Slow, buyers, day, went

T0 = 1_800_000_000 - 1_800_000_000 % DAY  # 05:00 in Tashkent


class Head(dict):
    def get_all(self, k):
        return [self[k]] if k in self else []


class Store:
    """The storefront: a small tree, goods that sell a known number a day, live counters."""
    def __init__(self):
        self.t, self.asked, self.status, self.tokens, self.deny = T0, [], 200, 0, 0
        self.cats = {1: ("Все категории", None), 10: ("Электроника", 1), 11: ("Чехлы", 10), 12: ("Кабели", 10), 20: ("Обувь", 1)}
        self.shops = {100: "Альфа", 200: "Бета"}
        self.goods = {}
        for i in range(260):
            cat = (11, 12, 20)[i % 3]
            self.goods[1000 + i] = {"cat": cat, "shop": 100 if i % 2 else 200, "price": 10000 + 1000 * (i % 7), "rate": max(0, 40 - i // 3) , "stock": 100000}

    def clock(self): return self.t
    def sleep(self, s): self.t += s
    def sold(self, g): return int(g["rate"] * (self.t - T0) / DAY)

    def card(self, pid, shop_in_sku=True):
        g = self.goods[pid]
        left = g["stock"] - self.sold(g)
        sh = {"id": g["shop"], "title": self.shops[g["shop"]], "url": f"https://uzum.uz/shop/s{g['shop']}", "ordersQuantity": 5000 + sum(self.sold(x) for x in self.goods.values() if x["shop"] == g["shop"])}
        skus = [{"id": pid * 10, "availableAmount": left - left // 2}, {"id": pid * 10 + 1, "availableAmount": left // 2}]
        if shop_in_sku:
            for s in skus: s["product"] = {"shop": sh}
        c = {"productId": pid, "id": pid, "title": f"Чехол номер {pid}", "feedbackQuantity": 10, "rating": 4.5, "minSellPrice": g["price"], "minFullPrice": g["price"] * 2, "photos": [{"key": "k"}], "skuList": skus, "category": {"id": g["cat"]}}
        return c if shop_in_sku else {**c, "shop": sh, "ordersQuantity": 1000}

    def under(self, pid, cat):
        c = self.goods[pid]["cat"]
        while c:
            if c == cat: return True
            c = self.cats[c][1]
        return False

    def __call__(self, url, method, headers, body, timeout):
        self.t += .2
        if "id.uzum.uz" in url:
            self.tokens += 1
            return 200, "", b"{}", Head({"Set-Cookie": f"access_token=guest{self.tokens}; Path=/"})
        if self.status != 200: return self.status, "", b"{}", {}
        if self.deny:
            self.deny -= 1
            return 401, "", b"{}", {}
        assert headers["Authorization"].startswith("Bearer guest")
        d = json.loads(body); v = d["variables"]; self.asked.append((d["operationName"], v))
        if d["operationName"] == "P":
            g = self.goods.get(v["id"])
            if not g: return 200, "", b'{"errors":[{"message":"not found"}],"data":null}', {}
            n = g["rate"] * 7
            return 200, "", json.dumps({"data": {"productPage": {"actions": [{"text": f"{n:,}".replace(",", "\u00a0") + " человек купили на этой неделе" if n else "В корзине у 5 человек"}], "product": self.card(v["id"], False)}}}).encode(), {}
        if d["operationName"] == "H":
            return 200, "", json.dumps({"data": {"getSuggestions": {"blocks": [{"__typename": "TextSuggestionsBlock", "values": ["чехол на айфон"]}, {"__typename": "CategorySuggestionsBlock"}]}}}).encode(), {}
        q = v["q"]
        ids = [i for i, g in self.goods.items() if ("categoryId" not in q or self.under(i, int(q["categoryId"]))) and ("shopId" not in q or g["shop"] == int(q["shopId"]))]
        ids.sort(key=lambda i: -self.goods[i]["rate"])
        o, n = q["pagination"]["offset"], q["pagination"]["limit"]
        m = {"total": len(ids), "items": [{"adMarker": {"marker": ""} if q.get("text") and k == 1 else None, "catalogCard": self.card(i)} for k, i in enumerate(ids[o:o + n])]}
        if "categoryTree" in d["query"]:
            m["categoryTree"] = [] if q.get("getPromotionItems") is False else [{"category": {"id": i, "title_ru": t, "parent": p and {"id": p}}, "total": sum(self.under(x, i) for x in self.goods)} for i, (t, p) in self.cats.items()]
        return 200, "", json.dumps({"data": {"makeSearch": m}}).encode(), {}


class MarketTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.s = Store()
        self.m = Market(self.dir.name, self.s, self.s.clock, .7, self.s.sleep); self.m.few = 3
        self.m.put("on", True)

    def tearDown(self):
        self.m.db.close(); self.dir.cleanup()

    def truth(self, cat=1):
        return sum(g["rate"] * 7 * g["price"] for i, g in self.s.goods.items() if self.s.under(i, cat))

    def wait(self):
        for _ in range(500):
            if not self.m.job: return
            time.sleep(.01)
        self.fail("the update did not end")

    def test_text_of_the_counter(self):
        self.assertEqual(buyers([{"text": "1\u00a0899 человек купили на этой неделе"}]), 1899)
        self.assertEqual(buyers([{"text": "1 человек купил на этой неделе"}]), 1)
        self.assertEqual(buyers([{}, {"text": "В корзине у 40 человек"}]), 0)
        self.assertEqual(buyers(None), 0)

    def test_sales_from_the_stock(self):
        self.assertEqual(went({"1": 10, "2": 5}, {"1": 7, "2": 5}), 3)
        self.assertEqual(went({"1": 10, "2": 5}, {"1": 60, "2": 3}), 2)      # one variant was restocked
        self.assertEqual(went({"1": 10}, {}), 10)                             # a variant sold out and is gone
        self.assertEqual(went({"1": 500}, {"1": 0}), 0)                       # taken from the warehouse
        self.assertEqual(went({"1": 500}, {"1": 0}, 400), 500)                # sells this fast indeed
        self.assertEqual(went({"1": 400}, {"1": 220}, 1), 0)

    def test_first_visit_is_close_and_the_second_exact(self):
        # one first visit asks few counters by chance: a single guess is rough, but it leans to neither side
        got = []
        for i in range(30):
            with tempfile.TemporaryDirectory() as d:
                s = Store(); m = Market(d, s, s.clock, .7, s.sleep); m.few = 3; m.put("on", True); m.tick()
                got.append(m.cats(1)["me"]["r"] / self.truth()); m.db.close()
        self.assertAlmostEqual(sum(got) / len(got), 1, delta=.2)
        self.m.tick()
        a = self.m.cats(1)
        self.assertEqual(self.m.problem, "")
        self.assertEqual({r["title"] for r in a["rows"]}, {"Электроника", "Обувь"})
        self.assertAlmostEqual(sum(r["r"] for r in a["rows"]), a["me"]["r"], delta=3)
        for _ in range(4):
            self.s.t += DAY; self.m.tick()
        for cat in (1, 10, 11, 20):
            self.assertAlmostEqual(self.m.cats(cat)["me"]["r"] / self.truth(cat), 1, delta=.05, msg=cat)
        st = self.m.state()
        self.assertEqual((st["goods"], st["known"]), (260, 260))
        real = sum(g["rate"] * 7 for g in self.s.goods.values())
        self.assertAlmostEqual(st["check"]["orders"] / real, 1, delta=.05)
        self.assertAlmostEqual(self.m.shop_week(100) / sum(g["rate"] * 7 for g in self.s.goods.values() if g["shop"] == 100), 1, delta=.05)

    def test_visits_once_a_day_and_goes_on_after_a_stop(self):
        self.m.tick(); n = len(self.s.asked)
        self.m.tick(); self.assertEqual(len(self.s.asked), n)
        self.s.t += 4 * HOUR; self.m.tick(); self.assertGreater(len(self.s.asked), n)   # the second visit of the first day
        n = len(self.s.asked); self.s.t += 4 * HOUR; self.m.tick(); self.assertEqual(len(self.s.asked), n)
        self.s.t += DAY; self.s.status = 429; self.m.tick()
        self.assertIn("через час", self.m.problem); self.assertEqual(len(self.s.asked), n)
        self.s.status = 200; self.m.tick(); self.assertEqual(len(self.s.asked), n)        # waits for the hour
        self.s.t += HOUR + 1; self.m.tick(); self.assertGreater(len(self.s.asked), n); self.assertEqual(self.m.problem, "")

    def test_off_asks_nothing(self):
        self.m.put("on", False); self.m.tick()
        self.assertEqual(self.s.asked, []); self.assertEqual(self.s.tokens, 0)

    def test_pace_and_guest(self):
        self.s.deny = 1; start = self.s.t; self.m.tree()
        self.assertEqual(self.s.tokens, 2)                       # an expired pass is renewed once
        for _ in range(5): self.m.search(categoryId="11")
        self.assertGreaterEqual(self.s.t - start, 5 * .7)

    def test_three_updates_a_day(self):
        self.m.tick()
        for n in range(CLICKS):
            self.assertEqual(self.m.handle("/market/press", {"kind": "cat", "id": 11})[0], 200); self.wait(); self.assertEqual(self.m.problem, "")
            self.assertEqual(self.m.state()["left"], CLICKS - 1 - n)
        code, out = self.m.handle("/market/press", {"kind": "cat", "id": 11})
        self.assertEqual(code, 400); self.assertIn("использованы", out["error"])
        self.s.t += DAY; self.assertEqual(self.m.state()["left"], CLICKS)

    def test_failed_update_is_given_back(self):
        self.m.tick(); self.s.status = 500
        self.m.press("cat", 11); self.wait()
        self.assertEqual(self.m.state()["left"], CLICKS); self.assertIn("500", self.m.problem)

    def test_update_brings_current_figures(self):
        self.m.tick(); self.s.goods[1000]["rate"] = 400; self.s.goods[1000]["price"] = 77000; self.s.t += 2 * HOUR
        self.m.press("cat", 11); self.wait()
        p = self.m.product(1000)["product"]
        self.assertEqual((p["price"], p["w"], p["src"]), (77000, 2800, "week"))

    def test_follow_and_history(self):
        self.m.tick()
        self.m.follow({"link": "https://uzum.uz/ru/product/chehol-iphone-15-1000?skuId=5"}); self.wait()
        self.m.follow({"link": "https://uzum.uz/ru/shop/s100"}); self.wait()
        w = self.m.watch(); self.assertEqual([g["pid"] for g in w["goods"]], [1000]); self.assertEqual([s["id"] for s in w["shops"]], [100])
        self.s.goods[1000]["price"] = 5000; self.s.t += DAY; self.m.tick()
        self.assertEqual(self.m.product(1000)["days"][-1]["price"], 5000)
        self.m.follow({"kind": "product", "id": 1000, "off": True}); self.assertEqual(self.m.watch()["goods"], [])
        for bad in ("https://uzum.uz/", "привет", "https://uzum.uz/ru/category/x-10020"):
            self.assertEqual(self.m.handle("/market/follow", {"link": bad})[0], 400)

    def test_phrases(self):
        self.m.phrase({"text": "  Чехол  "}); self.wait(); self.assertEqual(self.m.problem, "")
        q = self.m.queries([1000, 1003, 5])["queries"][0]
        self.assertEqual((q["text"], q["total"], q["ads"], q["near"]), ("чехол", 260, 3 - 2, ["чехол на айфон"]))
        self.assertEqual([m[0] for m in q["mine"]], [1000, 1003]); self.assertEqual(q["mine"][0][1], 1)
        self.assertEqual(q["words"][0][0], "чехол" if q["words"][0][0] == "чехол" else "номер")
        self.m.phrase({"text": "чехол", "off": True}); self.assertEqual(self.m.queries([])["queries"], [])

    def test_own_goods_show_how_exact_it_is(self):
        self.assertEqual(self.m.handle("/market/own", {"ids": [1000, 1001, 5]})[0], 200)
        self.m.tick()
        own = self.m.own()["goods"]
        self.assertEqual({g["pid"]: g["w"] for g in own}, {1000: 280, 1001: 280})

    def test_extension(self):
        code, r = self.m.handle("/market/look", {"id": 1000}); n = len(self.s.asked)
        self.assertEqual((code, r["product"]["u"], r["product"]["src"], r["watch"]), (200, 280, "week", False)); self.assertGreaterEqual(r["product"]["sorders"], 5000)
        self.m.handle("/market/look", {"id": 1000}); self.assertEqual(len(self.s.asked), n)   # asked within the hour
        self.assertEqual([g["pid"] for g in self.m.handle("/market/goods", {"ids": [1000, 7]})[1]["goods"]], [1000])
        self.assertEqual(self.m.handle("/market/look", {"id": 7})[0], 502)

    def test_answers(self):
        self.m.tick()
        c = self.m.cat(11)
        self.assertEqual([p[1] for p in c["path"]], ["Все категории", "Электроника", "Чехлы"])
        self.assertEqual(sum(s["goods"] for s in c["prices"]), c["me"]["goods"])
        self.assertAlmostEqual(sum(s["r"] for s in c["shops"]), c["me"]["r"], delta=5)
        self.assertTrue(all(a["r"] >= b["r"] for a, b in zip(c["goods"], c["goods"][1:])))
        self.assertEqual(self.m.find("номер 1000")["goods"][0]["pid"], 1000)
        self.assertEqual(len(self.m.find("ЧЕХОЛ")["goods"]), 260)
        self.assertEqual([r["title"] for r in self.m.niches("чехл")["rows"]], ["Чехлы"]); self.assertEqual(len(self.m.niches()["rows"]), 3)
        self.assertEqual(len(self.m.shops("аль")["shops"]), 1)
        self.assertEqual(len(self.m.shops()["shops"]), 2)
        for path, d in (("/market/cat", {"id": 999}), ("/market/cat", {}), ("/market/product", {"id": "x"}), ("/market/press", {"kind": "drop", "id": 1})):
            self.assertEqual(self.m.handle(path, d)[0], 400, path)
        self.assertEqual(self.m.handle("/market/no", {})[0], 404)


if __name__ == "__main__":
    unittest.main()
