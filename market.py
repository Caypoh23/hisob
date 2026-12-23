"""Аналитика рынка: what the storefront of Uzum Market shows to every visitor, collected once a day into a local database.

The official Seller API only knows the seller's own shop. The storefront shows everyone the price, the stock of every
variant, the number of reviews, all orders of a shop and «N человек купили на этой неделе». This module reads that as a
guest (no account of the seller is used), one request at a time, and counts sales from it. Two measures are used:
  week   — the storefront's own counter of buyers for the week, asked for a product by itself;
  stock  — how much the stock of the variants went down between two visits, turned into a week.
A product known by neither is counted inside its category only, by the average of similar places in the same category.
Standard library only. An answer of an unknown shape is an error, nothing is guessed from it.
"""
import gzip, json, math, os, random, re, sqlite3, threading, time
from datetime import datetime, timedelta, timezone

GQL = "https://graphql.uzum.uz/"
GUEST = "https://id.uzum.uz/api/auth/token"
TZ = timezone(timedelta(hours=5))
DAY, HOUR, WEEK = 86400, 3600, 7 * 86400
GAP = 0.7               # seconds between requests
START = 5               # the daily visit begins at this hour (Tashkent)
CLICKS = 3              # updates by a press in a day
PER = 100               # goods on a page: the storefront gives no more
DEEP = 10               # pages of one category in the daily visit
KEEP = 180              # days of history
FRESH = 3 * DAY         # an older weekly counter is replaced by the stock measure
SEEN = 5 * HOUR         # a shorter time between two visits says nothing about sales
BANDS = (1, 5, 20, 100, 300, 10 ** 9)  # places in a category with similar sales
ROOT = 1
MAX_WATCH, MAX_QUERIES, MAX_OWN = 100, 50, 60
LOOKS = 300             # products opened with the extension in a day that are asked from Uzum at once

CARD = "productId title feedbackQuantity rating minSellPrice minFullPrice photos{key} skuList{id availableAmount product{shop{id title url ordersQuantity}}}"
SEARCH = "query S($q: MakeSearchQueryInput!){makeSearch(query:$q){total %sitems{adMarker{marker} catalogCard{%s}}}}"
TREE = "categoryTree{category{id title_ru parent{id}} total} "
PAGE = ("query P($id:Int!){productPage(id:$id){actions{... on MotivationAction{text}} product{id title ordersQuantity feedbackQuantity rating "
        "minSellPrice minFullPrice category{id} photos{key} shop{id title url ordersQuantity} skuList{id availableAmount}}}}")
HINTS = "query H($q: GetSuggestionsInput!){getSuggestions(query:$q){blocks{__typename ... on TextSuggestionsBlock{values} ... on PopularSuggestionsBlock{popularSuggestions}}}}"

SCHEMA = """
create table if not exists meta(k text primary key, v text);
create table if not exists cats(id integer primary key, parent integer, title text, total integer, leaf integer, path text, found integer, done text);
create table if not exists prod(pid integer primary key, cat integer, title text, shop integer, price integer, full integer, rating real, reviews integer,
  photo text, stock integer, skus text, place integer, first real, ts real, w integer, wt real, orders integer, u real, src text, r real);
create index if not exists prod_cat on prod(cat, r desc);
create index if not exists prod_shop on prod(shop, r desc);
create index if not exists prod_r on prod(r desc);
create table if not exists shop(id integer primary key, title text, url text, orders integer, ts real, u real, r real, goods integer, sold integer);
create index if not exists shop_r on shop(r desc);
create table if not exists shopday(shop integer, day text, orders integer, ts real, primary key(shop, day)) without rowid;
create table if not exists pday(pid integer, day text, price integer, stock integer, sold integer, primary key(pid, day)) without rowid;
create table if not exists cday(cat integer, day text, u real, r real, goods integer, sold integer, shops integer, top real, known real, primary key(cat, day)) without rowid;
create table if not exists watch(kind text, id integer, at real, primary key(kind, id)) without rowid;
create table if not exists query(text text primary key, at real, total integer, ts real, items text, words text) without rowid;
create table if not exists place(text text, day text, pid integer, place integer, ad integer, primary key(text, day, pid)) without rowid;
"""


class MarketError(Exception): ...
class Slow(MarketError): ...


def day(t):
    return datetime.fromtimestamp(t, TZ).strftime("%Y-%m-%d")


def ints(v):
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def buyers(actions):
    """«1 899 человек купили на этой неделе» → 1899. No such line on the page: nobody bought this week."""
    for a in actions or []:
        m = re.match(r"\s*(\d[\d\s\u00a0\u202f]*)\D*купил", str((a or {}).get("text") or ""))
        if m:
            return int(re.sub(r"\D", "", m[1]))
    return 0


def went(before, now, usual=None):
    """Units sold between two visits, from the stock of every variant. A variant with more stock than before was
    restocked: what it sold is unknown, so it adds nothing. A big sudden fall is a withdrawal from the warehouse."""
    out = 0
    for k, was in before.items():
        d = was - now.get(k, 0)
        if d > 0 and not (d >= 50 and (d > was * .5 if usual is None else d > 6 * usual + 20)):
            out += d
    if usual is not None and out > 6 * usual + 50:
        return round(6 * usual + 50)
    return out


class Market:
    def __init__(self, folder, fetch, clock=time.time, gap=GAP, sleep=time.sleep):
        self.folder, self.fetch, self.clock, self.gap, self.sleep = folder, fetch, clock, gap, sleep
        self.lock, self.net, self.last, self.token, self.token_at = threading.RLock(), threading.Lock(), 0.0, "", 0.0
        self.db = None
        self.job, self.passing, self.problem, self.wake, self.stop_until = None, None, "", threading.Event(), 0.0
        self.jobs, self.few = threading.Lock(), 500  # fewer categories than this is not the whole tree

    # ---------------- database ----------------
    def open(self):
        with self.lock:
            if self.db is None:
                os.makedirs(self.folder, exist_ok=True)
                self.db = sqlite3.connect(os.path.join(self.folder, "market.db"), check_same_thread=False)
                self.db.execute("pragma journal_mode=wal")
                self.db.execute("pragma synchronous=normal")
                self.db.create_function("low", 1, lambda v: (v or "").lower(), deterministic=True)
                self.db.executescript(SCHEMA)
        return self.db

    def rows(self, sql, *a):
        with self.lock:
            c = self.open().execute(sql, a)
            names = [x[0] for x in c.description]
            return [dict(zip(names, r)) for r in c.fetchall()]

    def one(self, sql, *a):
        r = self.rows(sql, *a)
        return r[0] if r else None

    def run_sql(self, sql, *a):
        with self.lock:
            self.open().execute(sql, a)
            self.db.commit()

    def get(self, k, default=None):
        r = self.one("select v from meta where k=?", k)
        return default if r is None else json.loads(r["v"])

    def put(self, k, v):
        self.run_sql("insert or replace into meta values(?,?)", k, json.dumps(v, ensure_ascii=False))

    # ---------------- the storefront ----------------
    def guest(self):
        """The pass every visitor of uzum.uz gets when the page opens. It belongs to no account."""
        status, _, _, h = self.fetch(GUEST, "POST", {"Accept": "application/json", "Content-Type": "application/json", "Origin": "https://uzum.uz"}, b"{}", 20)
        lines = h.get_all("Set-Cookie") if hasattr(h, "get_all") else [h.get("Set-Cookie")] if h else []
        for line in lines or []:
            m = re.match(r"access_token=([^;]+)", line or "")
            if m:
                self.token, self.token_at = m[1], self.clock()
                return
        raise Slow("Uzum временно не пускает гостей") if status in (403, 429) else MarketError(f"Uzum не открыл витрину ({status})")

    def ask(self, query, variables, name):
        with self.net:
            for turn in range(2):
                if not self.token or self.clock() - self.token_at > 6 * HOUR:
                    self.guest()
                wait = self.last + self.gap - self.clock()
                if wait > 0:
                    self.sleep(wait)
                body = json.dumps({"operationName": name, "query": query, "variables": variables}).encode()
                status, _, raw, h = self.fetch(GQL, "POST", {"Accept": "application/json", "Accept-Encoding": "gzip", "Content-Type": "application/json", "Accept-Language": "ru",
                                               "apollographql-client-name": "web-customers", "Origin": "https://uzum.uz", "Authorization": "Bearer " + self.token}, body, 40)
                self.last = self.clock()
                if status == 401 and turn == 0:
                    self.token = ""
                    continue
                break
        if status in (403, 429):
            raise Slow("Uzum попросил подождать")
        if status != 200:
            raise MarketError("Нет связи с Uzum" if status == 502 else f"Uzum ответил ошибкой {status}")
        try:
            if raw[:2] == b"\x1f\x8b":
                raw = gzip.decompress(raw)
            d = json.loads(raw)
        except (ValueError, OSError):
            raise MarketError("Uzum ответил непонятно") from None
        data = d.get("data") if isinstance(d, dict) else None
        if not isinstance(data, dict) or not any(data.values()):
            e = (d.get("errors") or [{}])[0] if isinstance(d, dict) else {}
            raise MarketError("Uzum не ответил на запрос: " + str((e or {}).get("message") or "пустой ответ")[:120])
        return data

    def search(self, page=0, tree=False, per=PER, **q):
        v = {"showAdultContent": "NONE", "filters": [], "sort": "BY_ORDERS_NUMBER_DESC", "pagination": {"offset": page * per, "limit": per}, "correctQuery": False, **q}
        m = self.ask(SEARCH % (TREE if tree else "", CARD if not tree else "productId"), {"q": v}, "S").get("makeSearch")
        if not isinstance(m, dict) or not isinstance(m.get("items"), list):
            raise MarketError("Uzum изменил ответ поиска")
        return m

    def page(self, pid):
        p = self.ask(PAGE, {"id": int(pid)}, "P").get("productPage")
        if not isinstance(p, dict) or not isinstance(p.get("product"), dict):
            raise MarketError("Uzum не показал этот товар")
        return p

    # ---------------- what was seen ----------------
    def keep(self, cards, cat, place=0, ts=None, week=None):
        """Remembers goods as they are on the storefront now. week: {product: buyers of the week}. Returns the product ids."""
        ts, out = ts or self.clock(), []
        now_day = day(ts)
        with self.lock:
            db = self.open()
            for c in cards:
                pid = ints(c.get("productId") or c.get("id"))
                if pid is None or pid in out:
                    continue
                out.append(pid)
                skus = {str(s["id"]): max(0, ints(s.get("availableAmount")) or 0) for s in c.get("skuList") or [] if s and s.get("id") is not None}
                stock, price = sum(skus.values()), ints(c.get("minSellPrice"))
                sh = c.get("shop") or next((s["product"]["shop"] for s in c.get("skuList") or [] if (s.get("product") or {}).get("shop")), None) or {}
                sid = ints(sh.get("id"))
                old = db.execute("select skus, ts, first, w, wt, price, cat, place from prod where pid=?", (pid,)).fetchone()
                sold = 0
                if old and ts - old[1] > 60:
                    usual = old[3] / 7 * (ts - old[1]) / DAY if old[3] is not None and ts - (old[4] or 0) < WEEK else None
                    sold = went(json.loads(old[0] or "{}"), skus, usual)
                # a long break: the fall of the stock can't be put on days, so the count starts again
                first = old[2] if old and ts - old[1] < 3 * DAY else ts
                if old and first == ts:
                    sold = 0
                w = (week or {}).get(pid)
                photo = ((c.get("photos") or [{}])[0] or {}).get("key") or ""
                where = cat if cat is not None else (old[6] if old else ints((c.get("category") or {}).get("id")))
                db.execute("""insert into prod(pid,cat,title,shop,price,full,rating,reviews,photo,stock,skus,place,first,ts) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                  on conflict(pid) do update set cat=excluded.cat,title=excluded.title,shop=coalesce(excluded.shop,shop),price=excluded.price,full=excluded.full,rating=excluded.rating,reviews=excluded.reviews,
                  photo=excluded.photo,stock=excluded.stock,skus=excluded.skus,place=excluded.place,first=excluded.first,ts=excluded.ts""",
                           (pid, where, str(c.get("title") or "")[:300], sid, price, ints(c.get("minFullPrice")), c.get("rating"), ints(c.get("feedbackQuantity")), photo, stock, json.dumps(skus),
                            place + len(out) if place is not None else (old[7] if old else None), first, ts))
                if w is not None:
                    db.execute("update prod set w=?, wt=? where pid=?", (w, ts, pid))
                if c.get("ordersQuantity"):
                    db.execute("update prod set orders=? where pid=?", (ints(c["ordersQuantity"]), pid))
                if not old or sold or old[5] != price or w is not None:
                    db.execute("""insert into pday values(?,?,?,?,?) on conflict(pid,day) do update set price=excluded.price,stock=excluded.stock,sold=sold+excluded.sold""", (pid, now_day, price, stock, sold))
                if sid is not None:
                    self._shop(db, sh, ts)
            db.commit()
        return out

    def _shop(self, db, sh, ts):
        n = ints(sh.get("ordersQuantity"))
        db.execute("insert into shop(id,title,url,orders,ts) values(?,?,?,?,?) on conflict(id) do update set title=excluded.title,url=coalesce(excluded.url,url),orders=coalesce(excluded.orders,orders),ts=excluded.ts",
                   (int(sh["id"]), str(sh.get("title") or "")[:200], sh.get("url"), n, ts))
        if n:
            # the first figure of the day stays: two days differ by the orders of exactly the time between them
            db.execute("insert or ignore into shopday values(?,?,?,?)", (int(sh["id"]), day(ts), n, ts))

    def look(self, pid, cat=None):
        """One product with its weekly counter."""
        p = self.page(pid)
        self.keep([p["product"]], cat, None, week={ints(p["product"].get("id")): buyers(p.get("actions"))})

    def tree(self):
        # with getPromotionItems=False the storefront leaves the tree out
        t = [x for x in self.search(tree=True, per=1, categoryId=str(ROOT)).get("categoryTree") or [] if isinstance(x, dict) and (x.get("category") or {}).get("id")]
        if len(t) < self.few:
            raise MarketError("Uzum не показал список категорий")
        by = {x["category"]["id"]: x for x in t}
        parents = {(x["category"].get("parent") or {}).get("id") for x in t}

        def path(i, n=0):
            p = (by[i]["category"].get("parent") or {}).get("id")
            return (path(p, n + 1) if p in by and n < 15 else "/") + f"{i}/"
        with self.lock:
            db = self.open()
            have = {r[0] for r in db.execute("select id from cats")}
            for i, x in by.items():
                c = x["category"]
                db.execute("insert into cats(id,parent,title,total,leaf,path) values(?,?,?,?,?,?) on conflict(id) do update set parent=excluded.parent,title=excluded.title,total=excluded.total,leaf=excluded.leaf,path=excluded.path",
                           (i, (c.get("parent") or {}).get("id"), str(c.get("title_ru") or i)[:120], ints(x.get("total")) or 0, int(i not in parents), path(i)))
            for i in have - set(by):
                db.execute("delete from cats where id=?", (i,))
            db.commit()
        return len(by)

    def leaf(self, cat, pages, sample, ts=None):
        """The goods of one category from the best selling down, with the weekly counter of some of them."""
        seen, moved = 0, None
        for n in range(pages):
            ts = self.clock()
            m = self.search(n, categoryId=str(cat), getPromotionItems=False)
            cards = [x["catalogCard"] for x in m["items"] if isinstance(x, dict) and x.get("catalogCard") and not x.get("adMarker")]
            ids = self.keep(cards, cat, seen, ts)
            seen += len(ids)
            if n == 0:
                self.run_sql("update cats set found=? where id=?", ints(m.get("total")), cat)
            for pid in self.choose(ids, n, sample):
                self.breathe()
                try:
                    self.look(pid, cat)
                except Slow:
                    raise
                except MarketError:
                    continue  # the product has just been taken off the shelf
            if len(m["items"]) < PER:
                break
            # deeper pages are worth a visit while the goods on this one are still being bought
            got = self.one(f"select sum(case when wt>? then w>0 when u is not null and src='stock' then u>0 end) a, count(case when wt>? or src='stock' then 1 end) n from prod where pid in ({','.join('?' * len(ids))})", ts - FRESH, ts - FRESH, *ids) if ids else None
            if not got or (got["n"] >= 2 and (got["a"] or 0) / got["n"] < .1):
                break
            self.breathe()
        return seen

    def choose(self, ids, page, sample):
        """Whose weekly counter to ask: the leader, and goods picked by chance from every band of places. Only a pick by
        chance gives a fair average for the rest of the band; those asked long ago go first."""
        if not ids or not sample:
            return []
        wt, now = {r["pid"]: r["wt"] or 0 for r in self.rows(f"select pid, wt from prod where pid in ({','.join('?' * len(ids))})", *ids)}, self.clock()
        out, lo = [], 0
        for hi in [b for b in BANDS if b < PER] + [PER] if page == 0 else [PER]:
            part = [i for i in ids[lo:hi] if now - wt.get(i, 0) > HOUR]
            random.shuffle(part)
            part.sort(key=lambda i: now - wt.get(i, 0) < DAY)
            out += part[:1 if hi == 1 else sample if hi > 5 else 1]
            lo = hi
        return out

    # ---------------- counting ----------------
    def recount(self):
        """Sales and money of every product, shop and category for a week, from what is known now."""
        now, today = self.clock(), day(self.clock())
        since = day(now - 6 * DAY)
        with self.lock:
            db = self.open()
            sold = dict(db.execute("select pid, sum(sold) from pday where day>=? group by pid having sum(sold)>0", (since,)))
            prods = db.execute("select pid,cat,shop,price,place,first,ts,w,wt from prod where ts>?", (now - 4 * DAY,)).fetchall()
            cats = {r[0]: r for r in db.execute("select id,parent,title,total,leaf,path,found from cats")}
        # how the fall of the stock relates to the storefront's own counter, on goods where both are known
        a = b = n = 0
        for pid, _, _, _, _, first, ts, w, wt in prods:
            if w is not None and ts - wt < FRESH and ts - first > 20 * HOUR and (w >= 5 or sold.get(pid, 0) >= 5):
                a, b, n = a + w, b + sold.get(pid, 0) / min(ts - first, WEEK) * WEEK, n + 1
        k = min(3, max(.33, a / b)) if n >= 30 and b else 1.0

        def band(p):
            return next(i for i, x in enumerate(BANDS) if (p or 1) <= x)
        mean, val = {}, {}
        for pid, cat, _, _, place, first, ts, w, wt in prods:
            if w is not None and ts - wt < FRESH:
                v = (float(w), "week")
            elif ts - first > SEEN:
                v = (sold.get(pid, 0) / min(ts - first, WEEK) * WEEK * k, "stock")
            else:
                continue
            val[pid] = v
            path = cats[cat][5].strip("/").split("/") if cat in cats else []
            for key in [(int(c), band(place)) for c in path[-3:]] + [(0, band(place))]:
                m = mean.setdefault(key, [0.0, 0])
                m[0] += v[0]; m[1] += 1
        C, P, SH = {}, [], {}
        for pid, cat, shop, price, place, first, ts, w, wt in prods:
            path = [int(x) for x in cats[cat][5].strip("/").split("/")] if cat in cats else []
            v = val.get(pid)
            if v is None:
                m = next((mean[x] for x in [(c, band(place)) for c in reversed(path[-3:])] + [(0, band(place))] if x in mean and mean[x][1] >= 3), None)
                v = (m[0] / m[1], "about") if m else (0.0, "")
            r = v[0] * (price or 0)
            P.append((round(v[0], 2), v[1], round(r), pid))
            known = v[1] in ("week", "stock")
            for c in path:
                x = C.setdefault(c, [0.0, 0.0, 0, 0.0, {}, 0.0])
                x[0] += v[0]; x[1] += r; x[2] += 1; x[3] += (v[0] > .5) if known else 0
                x[4][shop] = x[4].get(shop, 0) + r
                x[5] += r if known else 0
            if shop is not None:
                s = SH.setdefault(shop, [0.0, 0.0, 0, 0]); s[0] += v[0]; s[1] += r; s[2] += 1; s[3] += v[0] > .5 if known else 0
        with self.lock:
            db = self.open()
            db.executemany("update prod set u=?, src=?, r=? where pid=?", P)
            db.execute("update shop set u=null, r=null, goods=null, sold=null")
            db.executemany("update shop set u=?, r=?, goods=?, sold=? where id=?", [(round(s[0], 1), round(s[1]), s[2], s[3], i) for i, s in SH.items()])
            db.execute("delete from cday where day=?", (today,))
            db.executemany("insert into cday values(?,?,?,?,?,?,?,?,?)", [(c, today, round(x[0], 1), round(x[1]), x[2], x[3], sum(1 for v in x[4].values() if v > 0),
                           sum(sorted(x[4].values(), reverse=True)[:10]) / x[1] if x[1] else None, x[5] / x[1] if x[1] else None) for c, x in C.items()])
            db.execute("insert or replace into meta values('count',?)", (json.dumps({"t": now, "k": k, "n": n, "goods": len(prods), "known": len(val), "check": self.check(now)}),))
            db.commit()

    def check(self, now):
        """The sum of the sales counted by goods against the orders of the same shops by their own exact counters."""
        rows = self.rows("select shop, orders, ts from shopday where ts>? order by ts", now - WEEK - DAY)
        by = {}
        for r in rows:
            by.setdefault(r["shop"], []).append(r)
        orders = span = 0
        for l in by.values():
            if len(l) > 1 and l[-1]["ts"] - l[0]["ts"] > 20 * HOUR and l[-1]["orders"] >= l[0]["orders"]:
                orders += (l[-1]["orders"] - l[0]["orders"]) / (l[-1]["ts"] - l[0]["ts"]) * WEEK
                span += 1
        return {"orders": round(orders), "shops": span} if span else None

    # ---------------- the daily visit ----------------
    def plan(self):
        """Categories that were not visited today, the ones with more money first."""
        return self.rows("""select c.id, c.title, c.total from cats c left join cday d on d.cat=c.id and d.day=(select max(day) from cday)
          where c.leaf=1 and c.total>0 and coalesce(c.done,'')<>? order by coalesce(d.r,0) desc, c.total desc""", self.get("pass", {}).get("day", ""))

    def due(self):
        """Is it time for a visit. The second visit of the first day gives the first figures from the stock."""
        now, p = self.clock(), self.get("pass", {})
        if p and not p.get("end"):
            return True
        if not p:
            return True
        h = datetime.fromtimestamp(now, TZ)
        start = h.replace(hour=START, minute=0, second=0, microsecond=0).timestamp()
        if now < start:
            start -= DAY
        return p["start"] < start or (p.get("n", 0) == 1 and now - p["end"] > 3 * HOUR)

    def visit(self):
        now, p = self.clock(), self.get("pass", {})
        if not p or p.get("end"):
            p = {"day": f"{day(now)}#{p.get('n', 0) + 1}", "start": now, "n": p.get("n", 0) + 1}
            self.tree()
            self.put("pass", p)
        todo, counted = self.plan(), self.clock()
        done = self.one("select count(*) n from cats where leaf=1 and total>0")["n"]
        self.passing = {"done": done - len(todo), "of": done, "since": p["start"]}
        for c in todo:
            self.breathe()
            # the first visits rely on the weekly counters, later the stock tells more and fewer of them are enough
            pages = min(3 if p["n"] == 1 else DEEP, math.ceil(c["total"] / PER))
            try:
                self.leaf(c["id"], pages, 1 if p["n"] > 2 or c["total"] < 300 else 2)
            except Slow:
                raise
            except MarketError as e:
                if "связи" in str(e):
                    raise
                self.problem = str(e)
            self.run_sql("update cats set done=? where id=?", p["day"], c["id"])
            self.passing["done"] += 1
            if self.clock() - counted > 20 * 60:
                self.recount(); counted = self.clock()
        self.watched()
        self.recount()
        self.put("pass", {**p, "end": self.clock()})
        self.passing = None
        self.clean()

    def watched(self):
        for w in self.rows("select kind, id from watch"):
            self.breathe()
            try:
                self.look(w["id"]) if w["kind"] == "product" else self.shop_goods(w["id"])
            except Slow:
                raise
            except MarketError:
                continue
        # the seller's own goods: their real sales are known, so they show how exact the counters are
        for pid in self.get("own", []):
            if ((self.one("select wt from prod where pid=?", pid) or {}).get("wt") or 0) > self.clock() - DAY / 2:
                continue
            self.breathe()
            try:
                self.look(pid)
            except Slow:
                raise
            except MarketError:
                continue
        for q in self.rows("select text from query"):
            self.breathe()
            self.query(q["text"])

    def clean(self):
        old = day(self.clock() - KEEP * DAY)
        with self.lock:
            db = self.open()
            for t in ("pday", "cday", "shopday", "place"):
                db.execute(f"delete from {t} where day<?", (old,))
            db.commit()

    def breathe(self):
        """The daily visit steps aside while a person waits for an update."""
        while self.job and threading.current_thread() is not self.job["thread"]:
            self.sleep(.5)

    def tick(self):
        if self.clock() < self.stop_until:
            return self.stop_until - self.clock()
        if not self.get("on", False) or not self.due():
            return 600
        try:
            self.problem = ""
            self.visit()
        except Slow as e:
            self.problem, self.stop_until = f"{e}. Продолжу через час", self.clock() + HOUR
            return HOUR
        except MarketError as e:
            self.problem = str(e)
            return 300
        except Exception as e:
            self.problem = f"Сбой: {type(e).__name__}"
            return 900
        finally:
            self.passing = None
        return 600

    def run(self):
        while True:
            self.wake.clear()
            self.wake.wait(max(1, self.tick()))

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()

    # ---------------- an update by a press ----------------
    def clicks(self):
        c = self.get("clicks", {})
        return c.get("n", 0) if c.get("day") == day(self.clock()) else 0

    def press(self, kind, ident, free=False):
        """Starts an update of what the person looks at. No more than CLICKS a day; a failed one is given back."""
        if kind not in ("cat", "shop", "product", "query"):
            raise ValueError("неверные данные")
        if self.clock() < self.stop_until:
            raise ValueError("Uzum попросил подождать. Попробуйте через час")
        with self.jobs:
            if self.job:
                raise ValueError("Обновление уже идёт")
            if not free:
                n = self.clicks()
                if n >= CLICKS:
                    raise ValueError(f"На сегодня все {CLICKS} обновления использованы. Следующее само пройдёт ночью")
                self.put("clicks", {"day": day(self.clock()), "n": n + 1})
            t = threading.Thread(target=self._press, args=(kind, ident, free), daemon=True)
            self.job = {"kind": kind, "id": ident, "done": 0, "of": 0, "thread": t}
        t.start()

    def _press(self, kind, ident, free):
        try:
            {"cat": self.fresh_cat, "shop": self.shop_goods, "product": self.look, "query": self.query}[kind](ident)
            self.recount()
            self.problem = ""
        except Exception as e:
            if isinstance(e, Slow):
                self.stop_until = self.clock() + HOUR
            self.problem = str(e) if isinstance(e, MarketError) else f"Сбой: {type(e).__name__}"
            if not free:
                self.put("clicks", {"day": day(self.clock()), "n": max(0, self.clicks() - 1)})
        finally:
            self.job = None

    def step(self, done, of):
        if self.job:
            self.job.update(done=done, of=of)

    def fresh_cat(self, cat):
        if not self.one("select 1 from cats limit 1"):
            self.tree()
        c = self.one("select path, leaf from cats where id=?", int(cat))
        if not c:
            raise MarketError("Такой категории нет")
        leaves = self.rows("select c.id, c.total from cats c left join cday d on d.cat=c.id and d.day=(select max(day) from cday) where c.leaf=1 and c.total>0 and c.path like ? order by coalesce(d.r,0) desc, c.total desc limit 40", c["path"] + "%")
        for i, l in enumerate(leaves):
            self.step(i, len(leaves) + (60 if len(leaves) == 1 else 40))
            self.leaf(l["id"], 3 if len(leaves) == 1 else 1, 0)
        # then the weekly counters of the leaders: they hold most of the money
        self.recount()
        top = self.rows("select p.pid, p.cat from prod p join cats c on c.id=p.cat where c.path like ? and p.ts>? and (p.wt is null or p.wt<?) order by p.r desc, p.place limit ?", c["path"] + "%", self.clock() - DAY, self.clock() - HOUR, 60 if len(leaves) == 1 else 40)
        for i, p in enumerate(top):
            self.step(len(leaves) + i, len(leaves) + len(top))
            try:
                self.look(p["pid"], p["cat"])
            except Slow:
                raise
            except MarketError:
                continue

    def shop_goods(self, shop):
        for n in range(DEEP):
            m = self.search(n, shopId=str(int(shop)), getPromotionItems=False)
            cards = [x["catalogCard"] for x in m["items"] if x.get("catalogCard")]
            self.keep(cards, None, None)
            if len(m["items"]) < PER:
                break
        top = self.rows("select pid from prod where shop=? and (wt is null or wt<?) order by coalesce(r,0) desc, reviews desc limit 30", int(shop), self.clock() - HOUR)
        for i, p in enumerate(top):
            self.step(i, len(top))
            try:
                self.look(p["pid"])
            except Slow:
                raise
            except MarketError:
                continue

    # ---------------- search phrases ----------------
    def query(self, text):
        """Who stands where for a phrase, how crowded it is, and what other phrases Uzum offers next to it."""
        ts = self.clock()
        items, total = [], 0
        for n in range(3):
            m = self.search(n, text=text, sort="BY_RELEVANCE_DESC", getPromotionItems=True)
            total = ints(m.get("total")) or 0 if n == 0 else total
            cards = [(x["catalogCard"], bool(x.get("adMarker"))) for x in m["items"] if x.get("catalogCard")]
            self.keep([c for c, _ in cards], None, None, ts)
            items += [(ints(c.get("productId")), ad) for c, ad in cards]
            if len(m["items"]) < PER:
                break
        words = []
        try:
            for b in (self.ask(HINTS, {"q": {"text": text, "textSuggestionsLimit": 10, "popularSuggestionsLimit": 0}}, "H").get("getSuggestions") or {}).get("blocks") or []:
                words += [w for w in b.get("values") or [] if isinstance(w, str)]
        except Slow:
            raise
        except MarketError:
            pass  # the phrases next to it are an extra
        # the weekly counters of the first page tell how much the phrase can bring
        for pid, _ in items[:20]:
            if (self.one("select wt from prod where pid=?", pid) or {}).get("wt") is None:
                try:
                    self.look(pid)
                except Slow:
                    raise
                except MarketError:
                    continue
        with self.lock:
            db = self.open()
            db.execute("insert into query values(?,?,?,?,?,?) on conflict(text) do update set total=excluded.total,ts=excluded.ts,items=excluded.items,words=excluded.words", (text, ts, total, ts, json.dumps(items), json.dumps(words, ensure_ascii=False)))
            db.execute("delete from place where text=? and day=?", (text, day(ts)))
            db.executemany("insert or ignore into place values(?,?,?,?,?)", [(text, day(ts), pid, i + 1, int(ad)) for i, (pid, ad) in enumerate(items)])
            db.commit()

    # ---------------- answers for the page ----------------
    def state(self):
        p, c, j = self.get("pass", {}), self.get("count", {}), self.job
        ms = lambda t: t and int(t * 1000)
        n = self.one("select count(*) n from cats where leaf=1 and total>0")["n"]
        return {"on": bool(self.get("on", False)), "visit": self.passing and {k: v if k != "since" else ms(v) for k, v in self.passing.items()}, "last": ms(p.get("end")), "visits": p.get("n", 0) - (0 if p.get("end") or not p else 1), "counted": ms(c.get("t")),
                "goods": c.get("goods", 0), "known": c.get("known", 0), "check": c.get("check"), "k": c.get("k"), "leaves": n, "left": CLICKS - self.clicks(), "hour": START, "problem": self.problem,
                "job": j and {"kind": j["kind"], "id": j["id"], "done": j["done"], "of": j["of"]}, "days": self.one("select count(distinct day) n from cday")["n"]}

    def cats(self, parent):
        last = (self.one("select max(day) d from cday") or {}).get("d")
        was = (self.one("select max(day) d from cday where day<=?", day(datetime.strptime(last, "%Y-%m-%d").replace(tzinfo=TZ).timestamp() - WEEK)) or {}).get("d") if last else None
        sql = "select c.id, c.title, c.total, c.leaf, d.u, d.r, d.goods, d.sold, d.shops, d.top, d.known, o.r was from cats c left join cday d on d.cat=c.id and d.day=? left join cday o on o.cat=c.id and o.day=? where "
        me = self.one(sql + "c.id=?", last, was, parent)
        if not me:
            return {"me": None, "rows": [], "path": []}
        path = [int(x) for x in self.one("select path from cats where id=?", parent)["path"].strip("/").split("/")]
        names = {r["id"]: r["title"] for r in self.rows(f"select id, title from cats where id in ({','.join('?' * len(path))})", *path)}
        return {"me": me, "rows": self.rows(sql + "c.parent=? and c.total>0", last, was, parent), "path": [[i, names.get(i, "")] for i in path], "all": (self.one("select r from cday where cat=? and day=?", ROOT, last) or {}).get("r"),
                "days": self.rows("select day, u, r from cday where cat=? order by day desc limit 60", parent)[::-1]}

    def niches(self, text=""):
        """Every last category of the market in one list."""
        last = (self.one("select max(day) d from cday") or {}).get("d")
        was = (self.one("select max(day) d from cday where day<=?", day(datetime.strptime(last, "%Y-%m-%d").replace(tzinfo=TZ).timestamp() - WEEK)) or {}).get("d") if last else None
        rows = self.rows("select c.id, c.title, c.total, c.leaf, u.title up, d.u, d.r, d.goods, d.sold, d.shops, d.top, d.known, o.r was from cats c left join cats u on u.id=c.parent left join cday d on d.cat=c.id and d.day=? left join cday o on o.cat=c.id and o.day=? where c.leaf=1 and c.total>0 order by coalesce(d.r,-1) desc, c.total desc", last, was)
        text = text.lower()  # sqlite does not fold Cyrillic
        return {"rows": [r for r in rows if text in r["title"].lower() or text in (r["up"] or "").lower()][:500]}

    GOODS = "p.pid, p.title, p.price, p.full, p.rating, p.reviews, p.photo, p.stock, p.orders, p.u, p.src, p.r, p.place, p.cat, p.ts, p.w, c.title cname, p.shop, s.title sname"
    FROM = "from prod p left join shop s on s.id=p.shop left join cats c on c.id=p.cat"

    def cat(self, cid):
        """One category closer: goods, sellers, prices where the money is."""
        c = self.one("select path from cats where id=?", cid)
        if not c:
            raise ValueError("Такой категории нет")
        like, fresh = c["path"] + "%", self.clock() - 4 * DAY
        goods = self.rows(f"select {self.GOODS} {self.FROM} where c.path like ? and p.ts>? order by p.r desc limit 300", like, fresh)
        shops = self.rows("select p.shop id, s.title, s.orders, sum(p.r) r, sum(p.u) u, count(*) goods from prod p left join shop s on s.id=p.shop join cats c on c.id=p.cat where c.path like ? and p.ts>? group by p.shop having sum(p.r)>0 order by r desc limit 100", like, fresh)
        prices = self.rows("select p.price, p.r, p.u, p.src from prod p join cats c on c.id=p.cat where c.path like ? and p.ts>? and p.price>0 order by p.price", like, fresh)
        return {**self.cats(cid), "goods": goods, "shops": shops, "prices": self.segments(prices)}

    @staticmethod
    def segments(rows, n=6):
        """Round price borders with about the same number of goods between them."""
        if len(rows) < n:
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
                known = [r for r in l if r["src"] in ("week", "stock")]
                out.append({"from": lo, "to": hi, "goods": len(l), "r": sum(r["r"] or 0 for r in l), "u": sum(r["u"] or 0 for r in l), "live": sum((r["u"] or 0) > .5 for r in known) / len(known) if known else None})
        return out

    def find(self, text="", cat=None, sort="r"):
        cond, a = ["p.ts>?"], [self.clock() - 4 * DAY]
        for w in re.findall(r"\w+", text)[:6]:
            cond.append("low(p.title) like ?"); a.append(f"%{w.lower()}%")
        order = {"r": "p.r desc", "u": "p.u desc", "new": "p.first desc", "price": "p.price desc"}.get(sort, "p.r desc")
        return {"goods": self.rows(f"select {self.GOODS} {self.FROM} where {' and '.join(cond)} order by {order} limit 300", *a)}

    def shops(self, text=""):
        rows = self.rows("select id, title, url, orders, u, r, goods, sold from shop where r is not null and low(title) like ? order by r desc limit 300", f"%{text.lower()}%")
        return {"shops": [{**r, "week": self.shop_week(r["id"])} for r in rows]}

    def shop_week(self, sid):
        """Orders of a shop for a week by its exact counter; null until there are two days."""
        l = self.rows("select orders, ts from shopday where shop=? and ts>? order by ts", sid, self.clock() - WEEK - DAY)
        if len(l) < 2 or l[-1]["ts"] - l[0]["ts"] < 20 * HOUR:
            return None
        return round((l[-1]["orders"] - l[0]["orders"]) / (l[-1]["ts"] - l[0]["ts"]) * WEEK)

    def shop(self, sid):
        s = self.one("select * from shop where id=?", sid)
        if not s:
            raise ValueError("Этого магазина ещё нет в базе")
        return {"shop": {**s, "week": self.shop_week(sid)}, "goods": self.rows(f"select {self.GOODS} {self.FROM} where p.shop=? order by p.r desc limit 300", sid),
                "days": self.rows("select day, orders from shopday where shop=? order by day desc limit 60", sid)[::-1], "watch": bool(self.one("select 1 from watch where kind='shop' and id=?", sid))}

    def product(self, pid):
        p = self.one(f"select {self.GOODS}, p.first, p.wt, p.skus {self.FROM} where p.pid=?", pid)
        if not p:
            raise ValueError("Этого товара ещё нет в базе")
        near = self.rows(f"select {self.GOODS} {self.FROM} where p.cat=? and p.pid<>? order by p.r desc limit 10", p["cat"], pid)
        return {"product": p, "days": self.rows("select day, price, stock, sold from pday where pid=? order by day desc limit 90", pid)[::-1], "near": near, "watch": bool(self.one("select 1 from watch where kind='product' and id=?", pid)),
                "places": self.rows("select text, place, ad, day from place where pid=? and day>=? order by day desc", pid, day(self.clock() - 30 * DAY))}

    def watch(self, own=()):
        goods = self.rows(f"select {self.GOODS} {self.FROM} join watch x on x.kind='product' and x.id=p.pid order by x.at desc")
        for g in goods:
            g["days"] = self.rows("select day, price, stock, sold from pday where pid=? order by day desc limit 30", g["pid"])[::-1]
        shops = self.rows("select s.* from shop s join watch x on x.kind='shop' and x.id=s.id order by x.at desc")
        return {"goods": goods, "shops": [{**s, "week": self.shop_week(s["id"])} for s in shops], "waiting": self.rows("select kind, id from watch x where not exists(select 1 from prod where pid=x.id and x.kind='product') and not exists(select 1 from shop where id=x.id and x.kind='shop')")}

    def some(self, ids):
        ids = [int(x) for x in ids][:100]
        return {"goods": self.rows(f"select pid, u, src, r, stock, price from prod where pid in ({','.join('?' * len(ids))})", *ids) if ids else []}

    def glance(self, pid):
        """A product opened on uzum.uz with the extension: fresh figures, unless they were asked within the hour."""
        now, c = self.clock(), self.get("looks", {})
        n = c.get("n", 0) if c.get("day") == day(now) else 0
        p = self.one("select wt from prod where pid=?", pid)
        if now - ((p or {}).get("wt") or 0) > HOUR and n < LOOKS and now >= self.stop_until:
            self.put("looks", {"day": day(now), "n": n + 1})
            try:
                self.look(pid)
            except Slow:
                self.stop_until = now + HOUR
                raise
            # its own counter is known now, the full count waits for its turn
            self.run_sql("update prod set u=w, src='week', r=w*price where pid=?", pid)
        r = self.one(f"select {self.GOODS}, s.orders sorders {self.FROM} where p.pid=?", pid)
        if not r:
            raise ValueError("Этого товара ещё нет в базе")
        return {"product": r, "watch": bool(self.one("select 1 from watch where kind='product' and id=?", pid))}

    def own(self):
        ids = self.get("own", [])
        return {"goods": self.rows(f"select {self.GOODS}, p.wt {self.FROM} where p.wt is not null and p.pid in ({','.join('?' * len(ids))})", *ids) if ids else []}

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
                kind, ident = "shop", self.shop_id(s[1])
            else:
                raise ValueError("Вставьте ссылку на товар или магазин с uzum.uz")
        if kind not in ("product", "shop") or ints(ident) is None:
            raise ValueError("неверные данные")
        if d.get("off"):
            self.run_sql("delete from watch where kind=? and id=?", kind, int(ident))
            return
        if self.one("select count(*) n from watch")["n"] >= MAX_WATCH:
            raise ValueError(f"Можно следить за {MAX_WATCH} товарами и магазинами")
        self.run_sql("insert or ignore into watch values(?,?,?)", kind, int(ident), self.clock())
        if not self.job:
            self.press(kind, int(ident), free=True)

    def shop_id(self, slug):
        r = self.one("select id from shop where url=? or url like ?", slug, f"%/{slug}")
        if r:
            return r["id"]
        status, _, raw, _ = self.fetch(f"https://api.uzum.uz/api/shop/{slug}", "GET", {"Accept": "application/json", "Accept-Language": "ru-RU"}, None, 20)
        try:
            return int(json.loads(raw)["payload"]["id"]) if status == 200 else None
        except (ValueError, KeyError, TypeError):
            return None

    def queries(self, own):
        """The phrases with the crowd and money of the first page, and the places of the seller's own goods."""
        own, out = {int(x) for x in own if ints(x) is not None}, []
        for q in self.rows("select * from query order by at desc"):
            items = json.loads(q["items"] or "[]")
            head = [pid for pid, ad in items[:20] if pid]
            g = {r["pid"]: r for r in self.rows(f"select pid, title, price, reviews, u, r, src from prod where pid in ({','.join('?' * len(head))})", *head)} if head else {}
            known = [r for r in g.values() if r["src"] in ("week", "stock")]
            mine = [[pid, i + 1, bool(ad)] for i, (pid, ad) in enumerate(items) if pid in own]
            before = self.one("select max(day) d from place where text=? and day<?", q["text"], day(q["ts"])) if q["ts"] else None
            was = {r["pid"]: r["place"] for r in self.rows("select pid, min(place) place from place where text=? and day=? group by pid", q["text"], before["d"])} if before and before["d"] else {}
            words = {}
            for r in g.values():
                for w in {w.lower() for w in re.findall(r"[^\W\d_]{4,}", r["title"] or "")}:
                    words[w] = words.get(w, 0) + 1
            out.append({"text": q["text"], "ts": q["ts"] and int(q["ts"] * 1000), "total": q["total"], "ads": sum(1 for _, ad in items[:48] if ad), "u": sum(r["u"] or 0 for r in known), "r": sum(r["r"] or 0 for r in known), "known": len(known),
                        "reviews": sorted(r["reviews"] or 0 for r in g.values())[len(g) // 2] if g else None, "price": sorted(r["price"] or 0 for r in g.values())[len(g) // 2] if g else None, "mine": [[*m, was.get(m[0])] for m in mine], "deep": len(items),
                        "top": head[:10], "near": json.loads(q["words"] or "[]"), "words": sorted(((w, n) for w, n in words.items() if n >= max(3, len(g) * .3)), key=lambda x: -x[1])[:15]})
        return {"queries": out}

    def phrase(self, d):
        text = re.sub(r"\s+", " ", str(d.get("text") or "")).strip().lower()[:100]
        if len(text) < 2:
            raise ValueError("Напишите запрос")
        if d.get("off"):
            self.run_sql("delete from query where text=?", text)
            self.run_sql("delete from place where text=?", text)
            return
        if self.one("select count(*) n from query")["n"] >= MAX_QUERIES:
            raise ValueError(f"Можно следить за {MAX_QUERIES} запросами")
        self.run_sql("insert or ignore into query(text,at) values(?,?)", text, self.clock())
        if not self.job:
            self.press("query", text, free=True)

    def handle(self, path, d):
        """The requests of the page and the extension: (status, answer)."""
        n = lambda k: int(d[k])
        try:
            if path == "/market": return 200, self.state()
            if path == "/market/cats": return 200, self.cats(int(d.get("id") or ROOT))
            if path == "/market/niches": return 200, self.niches(str(d.get("text") or "")[:100])
            if path == "/market/cat": return 200, self.cat(n("id"))
            if path == "/market/find": return 200, self.find(str(d.get("text") or "")[:100], None, str(d.get("sort") or "r"))
            if path == "/market/shops": return 200, self.shops(str(d.get("text") or "")[:100])
            if path == "/market/shop": return 200, self.shop(n("id"))
            if path == "/market/product": return 200, self.product(n("id"))
            if path == "/market/watch": return 200, self.watch()
            if path == "/market/queries": return 200, self.queries(d.get("own") or [])
            if path == "/market/goods": return 200, self.some(d.get("ids") or [])
            if path == "/market/look": return 200, self.glance(n("id"))
            if path == "/market/own":
                if "ids" in d:
                    self.put("own", [int(x) for x in d["ids"]][:MAX_OWN])
                return 200, self.own()
            if path == "/market/follow": self.follow(d)
            elif path == "/market/phrase": self.phrase(d)
            elif path == "/market/press": self.press(str(d.get("kind")), str(d["id"])[:100] if d.get("kind") == "query" else n("id"))
            elif path == "/market/on":
                self.put("on", bool(d.get("on"))); self.wake.set()
            else: return 404, {"error": "нет такого запроса"}
            return 200, self.state()
        except MarketError as e:
            return 502, {"error": str(e)}
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            return 400, {"error": str(e) if isinstance(e, ValueError) and not str(e).startswith("invalid") else "неверные данные"}
