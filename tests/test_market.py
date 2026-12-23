"""python3 -m unittest discover tests   (made-up pages in the shape that extension/read.js and page.js hand over)"""
import os, random, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from market import DAY, FRESH, HOUR, LIVE, WEEK, Market

T0 = 1_800_000_000
TREE = [[1, None, "Все категории", 900], [10, 1, "Электроника", 600], [11, 10, "Чехлы", 400], [12, 10, "Кабели", 200], [20, 1, "Обувь", 300]]


def card(i, **k):
    return {"id": i, "title": f"Чехол номер {i}", "price": 10000, "full": 20000, "reviews": 30, "rating": 4.5, "photo": "abcdef123", **k}


def page(i, week, cat=11, **k):
    return {"kind": "product", **card(i), "cat": cat, "path": [[1, "Все категории"], [10, "Электроника"], [cat, "Чехлы"]], "orders": 500, "week": week, "skus": {"1": 40, "2": 20}, "shop": {"id": 7, "title": "Альфа", "url": "alfa"}, **k}


class MarketTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.t = T0
        self.m = Market(self.dir.name, lambda: self.t)

    def tearDown(self):
        if self.m.db: self.m.db.close()
        self.dir.cleanup()

    def ok(self, path, d=None):
        code, out = self.m.handle(path, d or {}); self.assertEqual(code, 200, out); return out

    def take(self, d): return self.ok("/market/take", d)
    def tree(self): self.take({"kind": "tree", "cats": TREE})

    def test_empty(self):
        s = self.ok("/market"); self.assertEqual((s["goods"], s["last"], s["tree"]), (0, None, False))
        self.assertIsNone(self.ok("/market/cats")["me"])

    def test_opened_product(self):
        out = self.take(page(1000, 64))                          # before any category page: the way to it is enough
        self.assertEqual((out["product"]["u"], out["product"]["r"], out["product"]["stock"], out["watch"]), (64, 640000, 60, False))
        c = self.ok("/market/cat", {"id": 11})
        self.assertEqual((c["me"]["r"], c["me"]["known"], c["me"]["opened"]), (640000, 1, 1)); self.assertEqual([p[1] for p in c["path"]], ["Все категории", "Электроника", "Чехлы"])
        self.assertEqual(self.ok("/market/cats")["me"]["r"], 640000)
        self.assertEqual(self.ok("/market/goods", {"ids": [1000, 5]})["goods"][0]["u"], 64)

    def test_nobody_bought_is_not_unknown(self):
        self.take(page(1, 0)); self.take(page(2, None))
        g = {x["pid"]: x["src"] for x in self.ok("/market/find")["goods"]}
        self.assertEqual(g, {1: "week", 2: ""})
        self.take(page(1, 9)); self.take(page(1, None))            # a page without the counter does not wipe it
        self.assertEqual(self.ok("/market/product", {"id": 1})["product"]["u"], 9)

    def test_seen_goods_are_counted_by_opened_ones_alike(self):
        self.tree()
        out = self.take({"kind": "list", "cat": 11, "goods": [card(i) for i in range(1, 21)] + [card(i, reviews=5000) for i in range(21, 25)]})
        self.assertEqual((out["saved"], out["seen"], out["total"], out["tree"]), (24, 24, 400, False))
        self.assertEqual(self.ok("/market/cat", {"id": 11})["me"]["r"], 0)     # nothing was opened: no figure is made up
        for i, w in ((1, 10), (2, 20), (3, 30)): self.take(page(i, w))
        c = self.ok("/market/cat", {"id": 11})
        self.assertEqual(c["me"]["u"], 20 * 20)                    # goods with 5000 reviews have nobody like them
        self.assertAlmostEqual(c["me"]["known"], 60 / 400, places=5); self.assertEqual((c["me"]["goods"], c["me"]["opened"]), (24, 3))
        self.assertEqual(c["todo"][0]["reviews"], 5000); self.assertNotIn(1, [g["pid"] for g in c["todo"]])
        self.assertEqual([s["r"] for s in c["shops"]], [600000]); self.assertEqual(sum(p["goods"] for p in c["prices"]), 20)

    def test_estimate_leans_to_neither_side(self):
        got = []
        for seed in range(30):
            rnd = random.Random(seed); self.tearDown(); self.setUp(); self.tree()
            true = {i: rnd.randint(0, 80) for i in range(1, 201)}
            self.take({"kind": "list", "cat": 11, "goods": [card(i) for i in true]})
            for i in rnd.sample(list(true), 25): self.take(page(i, true[i]))
            got.append(self.ok("/market/cats", {"id": 11})["me"]["u"] / sum(true.values()))
        self.assertAlmostEqual(sum(got) / len(got), 1, delta=.05); self.assertTrue(all(.6 < x < 1.4 for x in got), got)

    def test_wide_page_keeps_the_closer_category(self):
        self.tree(); self.take(page(1, 5)); self.take({"kind": "list", "cat": 10, "goods": [card(1), card(2)]})
        self.assertEqual({g["pid"]: g["cat"] for g in self.ok("/market/find")["goods"]}, {1: 11, 2: 10})
        self.take({"kind": "list", "cat": 12, "goods": [card(2)]}); self.assertEqual(self.ok("/market/product", {"id": 2})["product"]["cat"], 12)

    def test_list_does_not_wipe_what_the_page_told(self):
        self.take(page(1, 5)); self.t += HOUR; self.take({"kind": "list", "cat": 11, "goods": [card(1, price=9000, photo="")]})
        p = self.ok("/market/product", {"id": 1})["product"]
        self.assertEqual((p["price"], p["stock"], p["w"], p["shop"], p["photo"], p["r"]), (9000, 60, 5, 7, "abcdef123", 45000))

    def test_old_figures_leave(self):
        self.take(page(1, 5)); self.t += FRESH + HOUR
        self.take({"kind": "list", "cat": 11, "goods": [card(1)]}); self.assertEqual(self.ok("/market/product", {"id": 1})["product"]["src"], "")
        self.t += LIVE + HOUR; self.take(page(2, 1)); self.assertEqual([g["pid"] for g in self.ok("/market/find")["goods"]], [2])

    def test_shop_orders_of_a_week(self):
        shop = lambda n: self.take({"kind": "shop", "id": 7, "title": "Альфа", "url": "alfa", "orders": n})["week"]
        self.assertIsNone(shop(1000)); self.t += 2 * DAY; self.assertEqual(shop(1020), 70)
        self.t += WEEK; self.assertEqual(shop(1720), 700)
        self.assertEqual(self.ok("/market/shop", {"id": 7})["shop"]["week"], 700)
        self.take({"kind": "list", "shop": 7, "cat": None, "goods": [card(3)]}); self.assertEqual(self.ok("/market/shop", {"id": 7})["goods"][0]["pid"], 3)

    def test_phrases_and_places(self):
        find = lambda ids: self.take({"kind": "list", "query": " Чехол  ", "total": 18933, "goods": [card(i, place=n + 1) for n, i in enumerate(ids)]})
        find([5, 6, 7]); self.t += DAY; find([6, 5, 7])
        q = self.ok("/market/queries", {"own": [5]})["queries"][0]
        self.assertEqual((q["text"], q["total"], q["mine"], q["known"]), ("чехол", 18933, [[5, 2, 1]], 0))
        self.assertEqual(self.ok("/market/product", {"id": 5})["places"][0]["place"], 2)
        self.ok("/market/phrase", {"text": "чехол", "off": True}); self.ok("/market/phrase", {"text": "Кабель"})
        self.assertEqual([x["text"] for x in self.ok("/market/queries")["queries"]], ["кабель"])

    def test_follow(self):
        self.ok("/market/follow", {"link": "https://uzum.uz/ru/product/chehol-iphone-15-1000?skuId=5"})
        self.assertEqual(self.ok("/market/watch")["waiting"], [{"id": 1000}])
        self.take(page(1000, 3)); self.t += DAY; self.take(page(1000, 4, price=8000, skus={"1": 0}))
        w = self.ok("/market/watch"); self.assertEqual((w["waiting"], [d["price"] for d in w["goods"][0]["days"]], w["goods"][0]["days"][-1]["stock"]), ([], [10000, 8000], 0))
        self.ok("/market/follow", {"link": "https://uzum.uz/ru/shop/alfa"}); self.assertEqual(self.ok("/market/watch")["shops"][0]["id"], 7)
        for bad in ("https://uzum.uz/", "https://uzum.uz/ru/category/x-10020", "https://uzum.uz/ru/shop/unknown"):
            self.assertEqual(self.m.handle("/market/follow", {"link": bad})[0], 400)

    def test_tree_replaces_and_niches(self):
        self.take(page(1, 5)); self.tree()
        self.assertEqual([r["title"] for r in self.ok("/market/niches")["rows"]], ["Чехлы", "Обувь", "Кабели"])
        self.assertEqual(len(self.ok("/market/niches", {"text": "ОБУ"})["rows"]), 1)
        self.t += DAY + 1; self.assertTrue(self.take({"kind": "list", "cat": 11, "goods": [card(2)]})["tree"])

    def test_strange_pages_change_nothing(self):
        self.take(page(1, 5)); was = self.ok("/market/find")
        for d in ({}, {"kind": "drop"}, {"kind": "list", "goods": []}, {"kind": "list", "goods": [1]}, {"kind": "list", "goods": [{"id": "x"}]}, {"kind": "list", "goods": [card(1)] * 501}, {"kind": "product", **card(3)},
                  page(4, 1, skus=[]), page(5, 1, price=None), page(6, 1, price=-5), {"kind": "tree", "cats": [[1, None, "Все", 1]]}, {"kind": "tree", "cats": "x"}, {"kind": "shop", "id": 1}):
            self.assertEqual(self.m.handle("/market/take", d)[0], 400, d)
        self.assertEqual(self.ok("/market/find"), was)
        for path, d in (("/market/cat", {"id": 999}), ("/market/cat", {}), ("/market/product", {"id": "x"})): self.assertEqual(self.m.handle(path, d)[0], 400)
        self.assertEqual(self.m.handle("/market/press", {})[0], 404)


if __name__ == "__main__":
    unittest.main()
