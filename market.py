"""Аналитика рынка: what the seller sees on uzum.uz while looking through it, kept in a local database and counted.

Uzum lets people in and keeps programs out, so nothing here asks Uzum for anything. The Hisob extension for Chrome reads the
page the seller has opened and hands it over to take():
  list     — a page of a category, a search or a shop: names, prices, reviews, places, the tree of categories;
  product  — price, stock of every variant and «N человек купили на этой неделе», the storefront's own counter of the week;
  shop     — the exact number of all orders of a shop, two days of it give the orders between them.
A product that was seen in a list but not opened has no counter: inside its category it is counted by the average of the
opened goods with about as many reviews, and the page says how much of the money was counted this way.
Standard library only. An answer of an unknown shape is an error, nothing is guessed from it.
"""
import json, os, re, sqlite3, threading, time
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=5))
DAY, HOUR, WEEK = 86400, 3600, 7 * 86400
KEEP = 365              # days of history
LIVE = 30 * DAY         # goods not seen for longer are left out
FRESH = 14 * DAY        # a weekly counter older than this is not used any more
CROWDS = (0, 9, 49, 199, 999, 10 ** 9)  # numbers of reviews of goods that sell alike
ROOT = 1
MAX_WATCH, MAX_QUERIES, MAX_OWN, MAX_LIST = 100, 200, 60, 500

SCHEMA = """
create table if not exists cats(id integer primary key, parent integer, title text, total integer, leaf integer, path text);
create table if not exists prod(pid integer primary key, cat integer, title text, shop integer, price integer, full integer, rating real, reviews integer,
  photo text, stock integer, first real, ts real, w integer, wt real, orders integer, u real, src text, r real);
create index if not exists prod_cat on prod(cat, r desc);
create index if not exists prod_shop on prod(shop, r desc);
create index if not exists prod_r on prod(r desc);
create table if not exists shop(id integer primary key, title text, url text, orders integer, ts real, u real, r real, goods integer, sold integer);
create table if not exists shopday(shop integer, day text, orders integer, ts real, primary key(shop, day)) without rowid;
create table if not exists pday(pid integer, day text, price integer, stock integer, w integer, primary key(pid, day)) without rowid;
create table if not exists cnow(cat integer primary key, u real, r real, goods integer, sold integer, shops integer, top real, known real, opened integer);
create table if not exists watch(kind text, id integer, at real, primary key(kind, id)) without rowid;
create table if not exists query(text text primary key, at real, total integer, ts real) without rowid;
create table if not exists place(text text, day text, pid integer, place integer, primary key(text, day, pid)) without rowid;
create table if not exists meta(k text primary key, v text) without rowid;
"""


def day(t):
    return datetime.fromtimestamp(t, TZ).strftime("%Y-%m-%d")


def ints(v, top=10 ** 12):
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v < top else None


def text(v, n):
    return re.sub(r"\s+", " ", v).strip()[:n] if isinstance(v, str) else ""


class Market:
    def __init__(self, folder, clock=time.time):
        self.file, self.clock = os.path.join(folder, "rynok.db"), clock
        self.lock, self.db, self.dirty = threading.RLock(), None, False

    # ---------------- the database ----------------
    def open(self):
        if self.db is None:
            os.makedirs(os.path.dirname(self.file), exist_ok=True)
            self.db = sqlite3.connect(self.file, check_same_thread=False)
            self.db.row_factory = sqlite3.Row
            # sqlite does not fold Cyrillic
            self.db.create_function("low", 1, lambda v: (v or "").lower(), deterministic=True)
            self.db.executescript("pragma journal_mode=wal;" + SCHEMA)
            self.dirty = True
        return self.db

    def rows(self, sql, *a):
        with self.lock:
            return [dict(r) for r in self.open().execute(sql, a)]

    def one(self, sql, *a):
        r = self.rows(sql, *a)
        return r[0] if r else None

    def run_sql(self, sql, *a):
        with self.lock:
            self.open().execute(sql, a)
            self.db.commit()

    def get(self, k, default=None):
        r = self.one("select v from meta where k=?", k)
        return json.loads(r["v"]) if r else default

    def put(self, k, v):
        self.run_sql("insert or replace into meta values(?,?)", k, json.dumps(v))

    # ---------------- what the seller has opened ----------------
    def take(self, d):
        kind = d.get("kind")
        with self.lock:
            db = self.open()
            try:
                out = {"list": self._list, "product": self._product, "shop": self._shop_page, "tree": self._tree}[kind](db, d)
                n = db.execute("select v from meta where k='today'").fetchone()
                n = json.loads(n[0]) if n else {}
                today = day(self.clock())
                if n.get("day") != today:
                    n = {"day": today, "goods": 0, "opened": 0}
                    self._clean(db)
                n["goods"] += len(d["goods"]) if kind == "list" else 0
                n["opened"] += kind == "product"
                db.execute("insert or replace into meta values('today',?)", (json.dumps(n),))
                db.execute("insert or replace into meta values('last',?)", (json.dumps(self.clock()),))
                db.commit()
            except BaseException:
                db.rollback()
                raise
            self.dirty = True
        return out

    def _under(self, db, was, cat):
        """The closer category of the two: a page of «Электроника» must not take a product out of «Чехлы»."""
        if cat is None or was is None or was == cat:
            return was if cat is None else cat
        a, b = (db.execute("select path from cats where id=?", (x,)).fetchone() for x in (was, cat))
        return was if a and (not b or f"/{cat}/" in a[0]) else cat

    def _card(self, db, g, cat, ts):
        pid, price = ints(g.get("id")), ints(g.get("price"))
        if not pid or not price or not text(g.get("title"), 300):
            return None
        old = db.execute("select cat, price, ts from prod where pid=?", (pid,)).fetchone()
        rating = g.get("rating") if isinstance(g.get("rating"), (int, float)) and 0 <= g["rating"] <= 5 else None
        db.execute("""insert into prod(pid,cat,title,price,full,rating,reviews,photo,first,ts) values(?,?,?,?,?,?,?,?,?,?) on conflict(pid) do update set
          cat=excluded.cat,title=excluded.title,price=excluded.price,full=excluded.full,rating=coalesce(excluded.rating,rating),reviews=coalesce(excluded.reviews,reviews),photo=case when excluded.photo<>'' then excluded.photo else photo end,ts=excluded.ts""",
                   (pid, self._under(db, old["cat"] if old else None, cat), text(g["title"], 300), price, ints(g.get("full")), rating, ints(g.get("reviews")), self._photo(g.get("photo")), ts, ts))
        db.execute("insert into pday(pid,day,price) values(?,?,?) on conflict(pid,day) do update set price=excluded.price", (pid, day(ts), price))
        return pid

    @staticmethod
    def _photo(v):
        return v if isinstance(v, str) and re.fullmatch(r"[\w-]{5,60}", v) else ""

    def _list(self, db, d):
        goods = d.get("goods")
        if not isinstance(goods, list) or not goods or len(goods) > MAX_LIST or not all(isinstance(g, dict) for g in goods):
            raise ValueError("Hisob не понял эту страницу Uzum")
        ts, cat = self.clock(), ints(d.get("cat"))
        ids = [self._card(db, g, cat, ts) for g in goods]
        if not any(ids):
            raise ValueError("Hisob не понял эту страницу Uzum")
        shop, phrase = ints(d.get("shop")), text(d.get("query"), 100).lower()
        if shop:
            db.executemany("update prod set shop=? where pid=?", [(shop, i) for i in ids if i])
        if phrase and db.execute("select count(*) from query where text<>?", (phrase,)).fetchone()[0] < MAX_QUERIES:
            db.execute("insert into query values(?,?,?,?) on conflict(text) do update set total=coalesce(excluded.total,total),ts=excluded.ts", (phrase, ts, ints(d.get("total")), ts))
            for g, i in zip(goods, ids):
                if i and ints(g.get("place")):
                    db.execute("insert into place values(?,?,?,?) on conflict do update set place=min(place,excluded.place)", (phrase, day(ts), i, ints(g["place"])))
        row = db.execute("select total from cats where id=?", (cat,)).fetchone() if cat else None
        seen = db.execute("select count(*) from prod p join cats c on c.id=p.cat where c.path like (select path from cats where id=?)||'%' and p.ts>?", (cat, ts - LIVE)).fetchone()[0] if row else None
        t = db.execute("select v from meta where k='tree'").fetchone()
        return {"saved": sum(1 for i in ids if i), "seen": seen, "total": row and row[0], "tree": not t or ts - json.loads(t[0]) > DAY}

    def _product(self, db, d):
        ts, path, skus = self.clock(), d.get("path"), d.get("skus")
        cat = ints(d.get("cat"))
        if not isinstance(skus, dict) or len(skus) > 2000 or not cat:
            raise ValueError("Hisob не понял страницу товара")
        # categories on the way to the product, until the whole tree is seen
        if isinstance(path, list) and not db.execute("select 1 from cats where id=?", (cat,)).fetchone():
            way, up = "/", None
            for x in path[:15]:
                i, t = (ints(x[0]), text(x[1], 120)) if isinstance(x, list) and len(x) == 2 else (None, "")
                if i and t:
                    way += f"{i}/"
                    db.execute("insert or ignore into cats values(?,?,?,null,?,?)", (i, up, t, int(i == cat), way)); up = i
        pid = self._card(db, d, cat, ts)
        if not pid:
            raise ValueError("Hisob не понял страницу товара")
        stock, w, sh = sum(ints(v) or 0 for v in skus.values()), ints(d.get("week"), 10 ** 7), d.get("shop")
        db.execute("update prod set cat=?, stock=?, orders=coalesce(?,orders), w=coalesce(?,w), wt=case when ? is null then wt else ? end where pid=?", (cat, stock, ints(d.get("orders")), w, w, ts, pid))
        db.execute("update pday set stock=?, w=coalesce(?,w) where pid=? and day=?", (stock, w, pid, day(ts)))
        if isinstance(sh, dict) and ints(sh.get("id")):
            self._shop(db, sh, ts)
            db.execute("update prod set shop=? where pid=?", (int(sh["id"]), pid))
        r = db.execute("select p.pid, p.w u, p.w*p.price r, p.stock, p.price, s.orders sorders from prod p left join shop s on s.id=p.shop where pid=?", (pid,)).fetchone()
        return {"product": dict(r), "watch": bool(db.execute("select 1 from watch where kind='product' and id=?", (pid,)).fetchone())}

    def _shop(self, db, sh, ts):
        n, url = ints(sh.get("orders")), sh.get("url")
        url = url if isinstance(url, str) and re.fullmatch(r"[\w.-]{1,100}", url) else None
        db.execute("insert into shop(id,title,url,orders,ts) values(?,?,?,?,?) on conflict(id) do update set title=excluded.title,url=coalesce(excluded.url,url),orders=coalesce(excluded.orders,orders),ts=excluded.ts",
                   (int(sh["id"]), text(sh.get("title"), 200) or str(sh["id"]), url, n, ts))
        if n:
            # the first figure of the day stays: two days differ by the orders of exactly the time between them
            db.execute("insert or ignore into shopday values(?,?,?,?)", (int(sh["id"]), day(ts), n, ts))

    def _shop_page(self, db, d):
        if not ints(d.get("id")) or not text(d.get("title"), 200):
            raise ValueError("Hisob не понял страницу магазина")
        self._shop(db, d, self.clock())
        return {"week": self.shop_week(int(d["id"]))}

    def _tree(self, db, d):
        rows = {}
        for x in d.get("cats") if isinstance(d.get("cats"), list) else []:
            if isinstance(x, list) and len(x) == 4 and ints(x[0]) and text(x[2], 120):
                rows[int(x[0])] = (ints(x[1]), text(x[2], 120), ints(x[3]) or 0)
        if ROOT not in rows or len(rows) < 3 or len(rows) > 30000:
            raise ValueError("Hisob не понял список категорий")
        parents = {p for p, _, _ in rows.values()}

        def path(i, n=0):
            p = rows[i][0]
            return (path(p, n + 1) if p in rows and n < 15 else "/") + f"{i}/"
        db.execute("delete from cats")
        db.executemany("insert into cats values(?,?,?,?,?,?)", [(i, p, t, n, int(i not in parents), path(i)) for i, (p, t, n) in rows.items()])
        db.execute("insert or replace into meta values('tree',?)", (json.dumps(self.clock()),))
        return {"cats": len(rows)}

    def _clean(self, db):
        old = day(self.clock() - KEEP * DAY)
        for t in ("pday", "shopday", "place"):
            db.execute(f"delete from {t} where day<?", (old,))

    # ---------------- the count ----------------
    def recount(self):
        """Sales and money of every product, shop and category for a week, from what was seen."""
        now = self.clock()
        with self.lock:
            db = self.open()
            prods = db.execute("select pid,cat,shop,price,reviews,w,wt from prod where ts>?", (now - LIVE,)).fetchall()
            paths = {r[0]: [int(x) for x in r[1].strip("/").split("/")] for r in db.execute("select id,path from cats")}
            crowd = lambda n: next(i for i, x in enumerate(CROWDS) if (n or 0) <= x)
            mean = {}
            for pid, cat, _, _, reviews, w, wt in prods:
                if w is not None and now - wt < FRESH:
                    for key in [(c, crowd(reviews)) for c in paths.get(cat, [])[-3:]] + [(0, crowd(reviews))]:
                        m = mean.setdefault(key, [0, 0]); m[0] += w; m[1] += 1
            C, P, SH = {}, [], {}
            for pid, cat, shop, price, reviews, w, wt in prods:
                path, band = paths.get(cat, []), crowd(reviews)
                known = w is not None and now - wt < FRESH
                if known:
                    u, src = float(w), "week"
                else:
                    m = next((mean[k] for k in [(c, band) for c in reversed(path[-3:])] + [(0, band)] if k in mean and mean[k][1] >= 3), None)
                    u, src = (m[0] / m[1], "about") if m else (None, "")
                r = u * price if u is not None else None
                P.append((u, src, r and round(r), pid))
                for c in path:
                    x = C.setdefault(c, [0.0, 0.0, 0, 0, {}, 0.0, 0])
                    x[0] += u or 0; x[1] += r or 0; x[2] += 1
                    if known:
                        x[3] += w > 0; x[5] += r; x[6] += 1
                        x[4][shop] = x[4].get(shop, 0) + r
                if shop is not None:
                    s = SH.setdefault(shop, [0.0, 0.0, 0, 0]); s[2] += 1
                    if known:
                        s[0] += u; s[1] += r; s[3] += 1
            db.execute("update prod set u=null, src='', r=null where ts<=?", (now - LIVE,))
            db.executemany("update prod set u=?, src=?, r=? where pid=?", P)
            db.execute("update shop set u=null, r=null, goods=null, sold=null")
            db.executemany("update shop set u=?, r=?, goods=?, sold=? where id=?", [(s[0], round(s[1]), s[2], s[3], i) for i, s in SH.items()])
            db.execute("delete from cnow")
            db.executemany("insert into cnow values(?,?,?,?,?,?,?,?,?)", [(c, round(x[0], 1), round(x[1]), x[2], x[3], len(x[4]),
                           sum(sorted(x[4].values(), reverse=True)[:10]) / x[5] if x[5] else None, x[5] / x[1] if x[1] else None, x[6]) for c, x in C.items()])
            db.commit()
            self.dirty = False

    # ---------------- answers for the page ----------------
    def state(self):
        n = self.one("select count(*) goods, count(case when wt>? then 1 end) known from prod where ts>?", self.clock() - FRESH, self.clock() - LIVE)
        last, today = self.get("last"), self.get("today", {})
        return {**n, "last": last and int(last * 1000), "today": {k: today.get(k, 0) if today.get("day") == day(self.clock()) else 0 for k in ("goods", "opened")}, "tree": bool(self.get("tree"))}

    CAT = "select c.id, c.title, c.total, c.leaf, n.u, n.r, n.goods, n.sold, n.shops, n.top, n.known, n.opened from cats c left join cnow n on n.cat=c.id "

    def cats(self, parent):
        me = self.one(self.CAT + "where c.id=?", parent)
        if not me:
            return {"me": None, "rows": [], "path": []}
        path = [int(x) for x in self.one("select path from cats where id=?", parent)["path"].strip("/").split("/")]
        names = {r["id"]: r["title"] for r in self.rows(f"select id, title from cats where id in ({','.join('?' * len(path))})", *path)}
        return {"me": me, "rows": self.rows(self.CAT + "where c.parent=? and (c.total is null or c.total>0)", parent), "path": [[i, names.get(i, "")] for i in path], "all": (self.one("select r from cnow where cat=?", ROOT) or {}).get("r")}

    def niches(self, find=""):
        """Every last category of the market in one list, the ones with collected goods first."""
        rows = self.rows(self.CAT.replace("select ", "select u.title up, ", 1) + "left join cats u on u.id=c.parent where c.leaf=1 and (c.total is null or c.total>0) order by coalesce(n.r,-1) desc, coalesce(n.goods,0) desc, c.total desc")
        find = find.lower()
        return {"rows": [r for r in rows if find in r["title"].lower() or find in (r["up"] or "").lower()][:500]}

    GOODS = "p.pid, p.title, p.price, p.full, p.rating, p.reviews, p.photo, p.stock, p.orders, p.u, p.src, p.r, p.cat, p.ts, p.w, p.wt, c.title cname, p.shop, s.title sname"
    FROM = "from prod p left join shop s on s.id=p.shop left join cats c on c.id=p.cat"

    def cat(self, cid):
        """One category closer: goods, sellers, prices where the money is, and what to open next."""
        c = self.one("select path from cats where id=?", cid)
        if not c:
            raise ValueError("Такой категории нет")
        like, live = c["path"] + "%", self.clock() - LIVE
        goods = self.rows(f"select {self.GOODS} {self.FROM} where c.path like ? and p.ts>? order by p.src='week' desc, p.r desc limit 300", like, live)
        shops = self.rows("select p.shop id, s.title, s.orders, sum(p.r) r, sum(p.u) u, count(*) goods from prod p join shop s on s.id=p.shop join cats c on c.id=p.cat where c.path like ? and p.ts>? and p.src='week' group by p.shop order by r desc limit 100", like, live)
        prices = self.rows("select p.price, p.r, p.u, p.src from prod p join cats c on c.id=p.cat where c.path like ? and p.ts>? and p.r is not null order by p.price", like, live)
        # the goods whose counters would tell the most: many reviews mean many sales
        todo = self.rows(f"select {self.GOODS} {self.FROM} where c.path like ? and p.ts>? and p.src<>'week' order by p.reviews desc, p.r desc limit 12", like, live)
        return {**self.cats(cid), "goods": goods, "shops": shops, "prices": self.segments(prices), "todo": todo}

    @staticmethod
    def segments(rows, n=6):
        """Round price borders with about the same number of goods between them."""
        if len(rows) < n * 3:
            return []
        cuts = []
        for i in range(1, n):
            p = rows[len(rows) * i // n]["price"]
            step = 10 ** max(0, len(str(p)) - 2)
            p = round(p / step) * step
            if not cuts or p > cuts[-1]:
                cuts.append(p)
        out = []
        for lo, hi in zip([0, *cuts], [*cuts, None]):
            l = [r for r in rows if r["price"] >= lo and (hi is None or r["price"] < hi)]
            if l:
                out.append({"from": lo, "to": hi, "goods": len(l), "r": sum(r["r"] for r in l), "u": sum(r["u"] for r in l)})
        return out

    def find(self, find=""):
        cond, a = ["p.ts>?"], [self.clock() - LIVE]
        for w in re.findall(r"\w+", find)[:6]:
            cond.append("low(p.title) like ?"); a.append(f"%{w.lower()}%")
        return {"goods": self.rows(f"select {self.GOODS} {self.FROM} where {' and '.join(cond)} order by p.src='week' desc, p.r desc limit 300", *a)}

    def shops(self, find=""):
        rows = self.rows("select id, title, url, orders, u, r, goods, sold, ts from shop where low(title) like ? order by coalesce(r,0) desc, orders desc limit 300", f"%{find.lower()}%")
        return {"shops": [{**r, "week": self.shop_week(r["id"])} for r in rows]}

    def shop_week(self, sid):
        """Orders of a shop for a week by its exact counter; null until the shop was opened on two days."""
        l = self.rows("select orders, ts from shopday where shop=? and ts>? order by ts", sid, self.clock() - LIVE)
        if len(l) < 2 or l[-1]["ts"] - l[0]["ts"] < 20 * HOUR:
            return None
        a = next((x for x in reversed(l) if l[-1]["ts"] - x["ts"] >= WEEK - HOUR), l[0])
        return round((l[-1]["orders"] - a["orders"]) / (l[-1]["ts"] - a["ts"]) * WEEK) if l[-1]["orders"] >= a["orders"] else None

    def shop(self, sid):
        s = self.one("select * from shop where id=?", sid)
        if not s:
            raise ValueError("Этого магазина ещё нет в базе")
        return {"shop": {**s, "week": self.shop_week(sid)}, "goods": self.rows(f"select {self.GOODS} {self.FROM} where p.shop=? order by p.src='week' desc, p.r desc limit 300", sid),
                "days": self.rows("select day, orders from shopday where shop=? order by day desc limit 60", sid)[::-1], "watch": bool(self.one("select 1 from watch where kind='shop' and id=?", sid))}

    def product(self, pid):
        p = self.one(f"select {self.GOODS}, p.first {self.FROM} where p.pid=?", pid)
        if not p:
            raise ValueError("Этого товара ещё нет в базе")
        near = self.rows(f"select {self.GOODS} {self.FROM} where p.cat=? and p.pid<>? and p.src='week' order by p.r desc limit 10", p["cat"], pid)
        return {"product": p, "days": self.rows("select day, price, stock, w from pday where pid=? order by day desc limit 90", pid)[::-1], "near": near, "watch": bool(self.one("select 1 from watch where kind='product' and id=?", pid)),
                "places": self.rows("select text, place, day from place where pid=? and day>=? order by day desc", pid, day(self.clock() - LIVE))}

    def watch(self):
        goods = self.rows(f"select {self.GOODS} {self.FROM} join watch x on x.kind='product' and x.id=p.pid order by x.at desc")
        for g in goods:
            g["days"] = self.rows("select day, price, stock, w from pday where pid=? order by day desc limit 30", g["pid"])[::-1]
        shops = self.rows("select s.* from shop s join watch x on x.kind='shop' and x.id=s.id order by x.at desc")
        return {"goods": goods, "shops": [{**s, "week": self.shop_week(s["id"])} for s in shops], "waiting": self.rows("select id from watch x where kind='product' and not exists(select 1 from prod where pid=x.id)")}

    def some(self, ids):
        ids = [int(x) for x in ids][:100]
        return {"goods": self.rows(f"select pid, w u, w*price r, 'week' src, stock from prod where wt>? and pid in ({','.join('?' * len(ids))})", self.clock() - FRESH, *ids) if ids else []}

    def own(self):
        ids = self.get("own", [])
        return {"goods": self.rows(f"select {self.GOODS} {self.FROM} where p.wt is not null and p.pid in ({','.join('?' * len(ids))})", *ids) if ids else []}

    def follow(self, d):
        """A link to a product or a shop, or its number."""
        kind, ident = str(d.get("kind") or ""), d.get("id")
        link = str(d.get("link") or "").strip()
        if link:
            m = re.search(r"/product/[^/?#]*?(\d+)(?:[/?#]|$)", link)
            s = re.search(r"/shop/([\w.-]+)", link)
            if m:
                kind, ident = "product", int(m[1])
            elif s:
                r = self.one("select id from shop where url=?", s[1])
                if not r:
                    raise ValueError("Сначала откройте этот магазин в Chrome, потом добавьте его сюда")
                kind, ident = "shop", r["id"]
            else:
                raise ValueError("Вставьте ссылку на товар или магазин с uzum.uz")
        if kind not in ("product", "shop") or not ints(ident):
            raise ValueError("неверные данные")
        if d.get("off"):
            return self.run_sql("delete from watch where kind=? and id=?", kind, int(ident))
        if self.one("select count(*) n from watch")["n"] >= MAX_WATCH:
            raise ValueError(f"Можно следить за {MAX_WATCH} товарами и магазинами")
        self.run_sql("insert or ignore into watch values(?,?,?)", kind, int(ident), self.clock())

    def queries(self, own):
        """The phrases the seller has searched, the money of their first goods and the places of the seller's own."""
        own, out = {int(x) for x in own if ints(x)}, []
        for q in self.rows("select * from query order by coalesce(ts,at) desc"):
            days = [r["day"] for r in self.rows("select distinct day from place where text=? order by day desc limit 2", q["text"])]
            items = [(r["pid"], r["place"]) for r in self.rows("select pid, place from place where text=? and day=? order by place", q["text"], days[0])] if days else []
            head = [pid for pid, _ in items[:20]]
            g = self.rows(f"select pid, title, price, reviews, u, r, src from prod where pid in ({','.join('?' * len(head))})", *head) if head else []
            known = [r for r in g if r["src"] == "week"]
            was = {r["pid"]: r["place"] for r in self.rows("select pid, place from place where text=? and day=?", q["text"], days[1])} if len(days) > 1 else {}
            words = {}
            for r in g:
                for w in {w.lower() for w in re.findall(r"[^\W\d_]{4,}", r["title"] or "")}:
                    words[w] = words.get(w, 0) + 1
            mid = lambda k: sorted(r[k] or 0 for r in g)[len(g) // 2] if g else None
            out.append({"text": q["text"], "ts": q["ts"] and int(q["ts"] * 1000), "total": q["total"], "u": sum(r["u"] for r in known), "r": sum(r["r"] for r in known), "known": len(known), "head": len(head),
                        "reviews": mid("reviews"), "price": mid("price"), "mine": [[pid, n, was.get(pid)] for pid, n in items if pid in own], "deep": len(items),
                        "words": sorted(((w, n) for w, n in words.items() if n >= max(3, len(g) * .3)), key=lambda x: -x[1])[:15]})
        return {"queries": out}

    def phrase(self, d):
        t = text(d.get("text"), 100).lower()
        if len(t) < 2:
            raise ValueError("Напишите запрос")
        if d.get("off"):
            self.run_sql("delete from query where text=?", t)
            return self.run_sql("delete from place where text=?", t)
        if self.one("select count(*) n from query")["n"] >= MAX_QUERIES:
            raise ValueError(f"Можно хранить {MAX_QUERIES} запросов")
        self.run_sql("insert or ignore into query(text,at) values(?,?)", t, self.clock())

    def handle(self, path, d):
        """The requests of the page and the extension: (status, answer)."""
        n = lambda k: int(d[k])
        find = str(d.get("text") or "")[:100]
        try:
            if path == "/market/take": return 200, self.take(d)
            if path == "/market/goods": return 200, self.some(d.get("ids") or [])
            with self.lock:
                self.open()
                if self.dirty:
                    self.recount()
            if path == "/market": return 200, self.state()
            if path == "/market/cats": return 200, self.cats(int(d.get("id") or ROOT))
            if path == "/market/niches": return 200, self.niches(find)
            if path == "/market/cat": return 200, self.cat(n("id"))
            if path == "/market/find": return 200, self.find(find)
            if path == "/market/shops": return 200, self.shops(find)
            if path == "/market/shop": return 200, self.shop(n("id"))
            if path == "/market/product": return 200, self.product(n("id"))
            if path == "/market/watch": return 200, self.watch()
            if path == "/market/queries": return 200, self.queries(d.get("own") or [])
            if path == "/market/own":
                if "ids" in d:
                    self.put("own", [int(x) for x in d["ids"]][:MAX_OWN])
                return 200, self.own()
            if path == "/market/follow": self.follow(d)
            elif path == "/market/phrase": self.phrase(d)
            else: return 404, {"error": "нет такого запроса"}
            return 200, self.state()
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            return 400, {"error": str(e) if isinstance(e, ValueError) and not str(e).startswith("invalid") else "неверные данные"}
