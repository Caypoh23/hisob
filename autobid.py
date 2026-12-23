"""Автоставка: bids of «Буст заказов» in the seller's cabinet, changed by the local Hisob server.

The official Seller API has no methods for ads, so this module uses the requests of the cabinet itself, with a sign-in
of its own. The page (js/autobid.js) sends the ceiling of the bid and the days of stock of every product; the module
picks the cheapest bid that gives the wanted share of shows. It works while the server runs, also with the page closed.
The requests are internal: an answer of an unknown shape stops the pass, nothing is guessed. Standard library only.
"""
import json, os, re, threading, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib import parse as urlparse

API = "https://api-seller.uzum.uz/api"
SITE = "https://seller.uzum.uz"
ANALYTICS = "https://analytics-seller.uzum.uz/cubejs-api/v1"
TZ = timezone(timedelta(hours=5))
MODES = ("off", "trial", "on")
GOALS = ("profit", "sales", "clear", "own")
EVERY = 1800            # seconds between passes
RAISE_EVERY = 6 * 3600  # a bid goes up no more often
HANDS_OFF = 24 * 3600   # a change made by a person is left alone
STALE = 7 * 86400       # older data from the page: nothing is changed
LOW, ENOUGH = 7, 21     # days of stock: switch the ad off, switch it back on
STEP = 3.0              # percent points up at a time
MAX_CHANGES = 40        # changes in one pass
GAP = 1.0               # seconds between requests to the cabinet
CPO, TOP = "AdvertisingCpoFunnel", "AdvertisingDailyFunnel"


class CabinetError(Exception):
    def __init__(self, text, status=0):
        super().__init__(text)
        self.status = status


class SignedOut(CabinetError): ...
class TooFast(CabinetError): ...


def num(v):
    try:
        return None if v is None or isinstance(v, bool) else float(v)
    except (TypeError, ValueError):
        return None


def pct(v):
    return "нет" if v is None else f"{v:g}".replace(".", ",") + "%"


class Box:
    """A small JSON file, readable by its owner only."""
    def __init__(self, path):
        self.path, self.lock, self.data = path, threading.RLock(), {}
        try:
            with open(path, encoding="utf-8") as f:
                self.data = json.load(f)
        except (OSError, ValueError):
            pass

    def get(self, k, default=None):
        with self.lock:
            v = self.data.get(k)
            return default if v is None else json.loads(json.dumps(v))

    def put(self, **kw):
        with self.lock:
            self.data.update(kw)
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            tmp = self.path + ".new"
            with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
                json.dump(self.data, f, ensure_ascii=False)
            os.replace(tmp, self.path)


def site_client(fetch, limit=600):
    """The cabinet's sign-in page introduces itself to Uzum with a public value from its own scripts, the same for every
    visitor. It is read from there, so a new release of the cabinet does not break the sign-in. None: not found."""
    def get(url):
        status, _, raw, _ = fetch(url, "GET", {"Accept": "*/*"}, None, 20)
        return raw.decode("utf-8", "replace") if status == 200 else ""
    seen, queue = set(), re.findall(r"_nuxt/([\w-]+\.js)", get(SITE + "/seller/signin"))
    with ThreadPoolExecutor(8) as pool:
        while queue and len(seen) < limit:
            batch = [f for f in dict.fromkeys(queue) if f not in seen][:40]
            queue = [f for f in dict.fromkeys(queue) if f not in seen and f not in batch]
            seen.update(batch)
            for text in pool.map(lambda f: get(f"{SITE}/_nuxt/{f}"), batch):
                m = re.search(r"`Basic \$\{([\w$]+)\}`", text)
                v = m and re.search(r"(?<![\w$])" + re.escape(m[1]) + r"""=["']([A-Za-z0-9+/]{12,}={0,2})["']""", text)
                if v:
                    return v[1]
                queue += re.findall(r"""["'/]([\w-]{6,}\.js)["']""", text)
    return None


class Cabinet:
    """One request at a time, no faster than one in GAP seconds. fetch is the server's own function."""
    def __init__(self, box, fetch, gap=GAP):
        self.box, self.fetch, self.gap, self.lock, self.last = box, fetch, gap, threading.RLock(), 0.0

    @property
    def ready(self):
        return bool(self.box.get("access") and self.box.get("refresh") and self.box.get("basic"))

    def _send(self, method, url, headers, body=None):
        with self.lock:
            wait = self.last + self.gap - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            try:
                status, _, raw, _ = self.fetch(url, method, {"Accept": "application/json", **headers}, body, 20)
            finally:
                self.last = time.monotonic()
        if status == 429:
            raise TooFast("Uzum ограничил частоту запросов", 429)
        try:
            return status, json.loads(raw)
        except ValueError:
            raise CabinetError(f"Uzum прислал непонятный ответ (HTTP {status})", status)

    def sign_in(self, login, password):
        """The same request as the cabinet's own sign-in page. The password is not kept anywhere."""
        login = login.strip()
        if "@" not in login:
            login = re.sub(r"[\s()-]", "", login)
        if not login or not password:
            raise ValueError("введите телефон или e-mail и пароль")
        basic = self.box.get("basic") or site_client(self.fetch)
        if not basic:
            raise CabinetError("страница входа Uzum изменилась или не открылась, вход пока не работает")
        self.box.put(basic=basic)  # public, kept so that a mistyped password does not read the site again
        body = urlparse.urlencode({"grant_type": "password", "username": login, "password": password}).encode()
        status, d = self._send("POST", API + "/oauth/token", {"Authorization": "Basic " + basic, "Content-Type": "application/x-www-form-urlencoded"}, body)
        if status == 200 and isinstance(d, dict) and d.get("access_token") and d.get("refresh_token"):
            return self.box.put(access=d["access_token"], refresh=d["refresh_token"], basic=basic)
        text = json.dumps(d)
        if "throttling" in text:
            raise CabinetError("слишком много попыток, Uzum просит подождать", 429)
        if status >= 500:
            raise CabinetError(f"Uzum не отвечает (HTTP {status})", status)
        if "bad-request-001" in text or status in (400, 401) and "invalid_client" not in text and "unauthorized" not in text:
            raise CabinetError("неверный телефон, e-mail или пароль", 400)
        self.box.put(basic="")  # it may be out of date: read again next time
        raise CabinetError(f"Uzum не пустил (HTTP {status}), попробуйте ещё раз", status)

    def refresh(self):
        if not self.ready:
            raise SignedOut("нет входа в кабинет", 401)
        body = urlparse.urlencode({"grant_type": "refresh_token", "refresh_token": self.box.get("refresh")}).encode()
        status, d = self._send("POST", API + "/oauth/token", {"Authorization": "Basic " + self.box.get("basic"), "Content-Type": "application/x-www-form-urlencoded"}, body)
        if status >= 500:
            raise CabinetError(f"Uzum недоступен (HTTP {status})", status)
        if status >= 400 or not isinstance(d, dict) or not d.get("access_token"):
            raise SignedOut("вход в кабинет закончился, войдите заново", 401)
        self.box.put(access=d["access_token"], refresh=d.get("refresh_token") or self.box.get("refresh"))

    def call(self, method, path, body=None, params=None):
        url = (path if path.startswith("https://") else API + path) + ("?" + urlparse.urlencode(params) if params else "")
        data = None if body is None else json.dumps(body).encode()
        with self.lock:  # nobody else may use the old token while it is being renewed
            for again in (False, True):
                if not self.ready:
                    raise SignedOut("нет входа в кабинет", 401)
                status, d = self._send(method, url, {"Authorization": "Bearer " + self.box.get("access"), "Content-Type": "application/json"}, data)
                if status != 401 or again:
                    break
                self.refresh()
        if status == 401:
            raise SignedOut("Uzum не принимает вход, войдите заново", 401)
        errors = d.get("errors") if isinstance(d, dict) else None
        if status >= 400 or errors:
            e = errors[0] if isinstance(errors, list) and errors and isinstance(errors[0], dict) else {}
            text = "нет ответа от Uzum" if status == 502 else e.get("detailMessage") or e.get("message") or f"HTTP {status}"
            raise CabinetError(str(text)[:300], status)
        return d


def pick(rows, top, cur, goal, even, share, level):
    """Which bid of Uzum's hint suits the goal of the product: (bid | None, why).

    profit: the most money left, share of shows × (break-even bid − bid); sales, clear: the most shows; own: the share the
    seller asked for. level: "+" in the hours when people buy (one rung up), "-" in quiet hours or to save the month's
    limit (half of the shows).
    """
    if rows is None:
        return None, "Uzum не ответил на запрос прогноза"
    good = sorted((r for r in rows if r["share"] is not None and r["bid"] is not None), key=lambda r: r["bid"])
    if not good:
        return None, "у Uzum нет прогноза для этого товара"
    within = []
    for r in good:  # a dearer rung that shows no more is of no use
        if r["bid"] <= top and (not within or r["share"] > within[-1]["share"]):
            within.append(r)
    if not within:
        return None, "до первой ступени показов не хватает потолка"
    most = max(r["share"] for r in good)
    if goal == "own":
        base = next((r for r in within if r["share"] >= share), within[-1])
        why = f"доля показов до {pct(base['share'])}" if base["share"] >= min(share, most) else f"до цели не хватает потолка, доля до {pct(base['share'])}"
    elif goal == "profit":
        even = top if even is None else even
        base = max(within, key=lambda r: r["share"] * (even - r["bid"]))
        now = [r for r in within if r["bid"] <= cur + 0.01]
        if now and cur <= top and base["share"] * (even - base["bid"]) < 1.03 * now[-1]["share"] * (even - cur):
            base = {"bid": cur, "share": now[-1]["share"]}  # nearly the same money: not worth a change
        why = f"больше всего прибыли, доля показов до {pct(base['share'])}"
    else:
        base = within[-1]
        why = f"доля показов до {pct(base['share'])}" if base["share"] >= most else f"до большей доли не хватает потолка, доля до {pct(base['share'])}"
    if level == "+":
        up = next((r for r in within if r["share"] > base["share"]), None)
        if up:
            return up["bid"], f"сейчас покупают чаще, доля показов до {pct(up['share'])}"
    elif level in ("-", "save"):
        down = next(r for r in within if r["share"] >= base["share"] / 2)
        if down["bid"] < base["bid"]:
            return down["bid"], f"{'берегу лимит месяца' if level == 'save' else 'сейчас покупают редко'}, доля показов до {pct(down['share'])}"
    return base["bid"], why


def decide(ad, limit, rows, share, now, last=None, fresh=True, stage="", hour=""):
    """What to do with an ad: (hold | bid | pause | resume, new bid, why).

    limit: max (ceiling), days (of stock), goal, even (break-even bid); rows: Uzum's hint [{bid, share}]; last: our last
    change {t, seen, to, kind, why, lvl, high}; stage of the month's limit: "", "save", "stop"; hour: "", "+", "-".
    """
    top, low, cur, days = num(limit.get("max")), ad["min"] or 1.0, ad["bid"], num(limit.get("days"))
    goal, level = limit.get("goal") or "own", "save" if stage == "save" else hour
    few = 1 if goal == "clear" else LOW  # what is being sold out is advertised to the last piece
    if ad["status"] != "ACTIVE":
        ours = last and last.get("kind") == "pause" and fresh
        if ours and last.get("why") == "limit" and stage != "stop" and (days is None or days >= few) and (top is None or top >= low):
            return "resume", None, "лимит на месяц снова есть"
        if ours and stage != "stop" and top is not None:
            if last.get("why") == "stock" and days is not None and days >= (1 if goal == "clear" else ENOUGH) and top >= low:
                return "resume", None, "товар снова на складе"
            if last.get("why") == "loss" and top >= low + 1:
                return "resume", None, "реклама снова окупается"
        return "hold", None, "выключена"
    if last and last.get("kind") == "pause" and now - last.get("seen", now) < HANDS_OFF:
        return "hold", None, "вы включили сами, не трогаю сутки"
    if fresh and stage == "stop":
        return "pause", None, "limit: лимит месяца потрачен"
    if top is None:
        return "hold", None, "нет закупки"
    if not fresh:
        return "hold", None, "данные устарели, обновите Hisob"
    if top < low:
        return "pause", None, f"loss: даже минимальная ставка {pct(low)} выше потолка"
    if days is not None and days < few:
        return "pause", None, f"stock: товара на {max(0, int(days))} дн."
    top = min(top, ad["max"] or top)
    if cur > top:  # the ceiling comes first, also over a bid set by hand
        want, why = top, f"потолок {pct(top)}"
    else:
        if last and last.get("kind") == "bid" and abs(last["to"] - cur) >= 0.05 and now - last.get("seen", now) < HANDS_OFF:
            return "hold", None, "ставку поменяли вручную, не трогаю сутки"
        want, why = pick(rows, top, cur, goal, num(limit.get("even")), share, level)
        if want is None:
            return "hold", None, why
    want = max(low, want)
    if want > cur:
        if level == "save":
            return "hold", None, "берегу лимит месяца, не поднимаю"
        turned = last and last.get("lvl", "") != level  # the hours have changed: the bid may come back at once
        if last and now - last["t"] < RAISE_EVERY and not turned:
            return "hold", None, "недавно менял"
        reach = max(cur + STEP, min(top, (last or {}).get("high") or 0))
        if want > reach:  # a bid between two steps of the hint costs more and shows no more
            want = max([r["bid"] for r in rows if r["bid"] is not None and cur < r["bid"] <= reach], default=reach)
    want = round(want, 2)
    return ("hold", None, why) if abs(want - cur) < 0.1 else ("bid", want, why)


class Autobid:
    def __init__(self, folder, fetch, clock=time.time, gap=GAP):
        self.market = Box(os.path.join(folder, "market.json"))
        self.box, self.cab, self.clock = Box(os.path.join(folder, "autobid.json")), Cabinet(Box(os.path.join(folder, "cabinet.json")), fetch, gap), clock
        self.problem, self.checked, self.view, self.top, self.top_error, self.stat_error, self.top_at = "", None, {}, [], "", "", 0.0
        self.cabinet_shops = []
        self.others = {"shops": 0, "ads": 0}  # of the same cabinet, but not in Hisob
        self.run_lock, self.wake, self.waiting = threading.Lock(), threading.Event(), 0

    # ---------------- settings and log ----------------
    @property
    def mode(self):
        v = self.box.get("mode", "off")
        return v if v in MODES else "off"

    def configure(self, d):
        """Data and settings from the page; everything is checked before anything is saved."""
        new = {}
        if "mode" in d:
            if d["mode"] not in MODES:
                raise ValueError("неизвестный режим")
            new["mode"] = d["mode"]
        if "share" in d:
            v = num(d["share"])
            if v is None or not 5 <= v <= 100:
                raise ValueError("доля показов от 5 до 100")
            new["share"] = v
        if "skip" in d:
            new["skip"] = [int(x) for x in d["skip"]][:5000]
        if "limits" in d:
            items = {}
            for x in d["limits"][:5000]:
                m, days = num(x.get("max")), num(x.get("days"))
                if m is not None and not -1000 <= m <= 99:
                    raise ValueError("потолок ставки вне границ")
                if x.get("goal", "own") not in GOALS:
                    raise ValueError("неизвестная цель")
                items[str(int(x["pid"]))] = {"max": m, "days": days, "goal": x.get("goal", "own"), "even": num(x.get("even"))}
            hours = d.get("hours") or ""
            if hours and not re.fullmatch(r"[-+0]{168}", str(hours)):
                raise ValueError("неверное расписание")
            b = d.get("budget") or None
            if b:
                b = {**{k: num(b.get(k)) or 0.0 for k in ("limit", "spent", "tail", "rate")}, "month": str(b.get("month"))}
                if b["limit"] <= 0:
                    raise ValueError("неверный лимит месяца")
            shops = [int(x) for x in d.get("shops") or []][:1000]
            new["limits"] = {"t": self.clock(), "items": items, "hours": hours, "budget": b, "shops": shops}
        self.box.put(**new)
        self.wake.set()

    def sign_in(self, login, password):
        self.cab.sign_in(login, password)
        self.problem = ""
        self.wake.set()

    # ---------------- the month's limit and the hours ----------------
    def stage(self):
        """"" — go on; "save" — 80% is gone and the month will not fit; "stop" — the limit is spent, together with the
        charges still to come. A stop holds till the end of the month or till the limit is changed."""
        lim, now = self.box.get("limits", {}), datetime.fromtimestamp(self.clock(), TZ)
        b, month = lim.get("budget"), f"{now:%Y-%m}"
        if not b or b["month"] != month:
            return ""
        days = (now.replace(month=now.month % 12 + 1, day=1, year=now.year + now.month // 12) - now).total_seconds() / 86400
        spent = b["spent"] + b["rate"] * (self.clock() - lim["t"]) / 86400  # the page may have been closed since then
        if self.box.get("stop") == [month, b["limit"]] or spent + b["tail"] >= b["limit"]:
            return "stop"
        return "save" if spent + b["tail"] >= 0.8 * b["limit"] and spent + b["rate"] * days > b["limit"] else ""

    def hour(self):
        plan, now = self.box.get("limits", {}).get("hours") or "", datetime.fromtimestamp(self.clock(), TZ)
        return plan[now.weekday() * 24 + now.hour].replace("0", "") if plan else ""

    def campaigns_limit(self, stage):
        """The limit is for all ads: with a stop the campaigns of «Буст в топ» wait for the next month too. The cabinet
        lists them for all its shops together, so they are left alone when Hisob knows only a part of the shops."""
        held = self.box.get("held", [])
        for c in self.top:
            c["plan"] = ""
            if stage == "stop" and not self.others["shops"] and c["status"] == "ACTIVE" and c["id"] not in held:  # one started again by hand is left alone
                if self.mode == "on":
                    self.campaign(c["id"], "pause")
                    held = held + [c["id"]]
                    self.box.put(held=held)
                else:
                    c["plan"] = "pause"
            elif stage != "stop" and self.mode == "on" and c["id"] in held:
                if c["status"] == "PAUSED":
                    self.campaign(c["id"], "resume")
                held = [x for x in held if x != c["id"]]
                self.box.put(held=held)
            c["held"] = c["id"] in held and c["status"] == "PAUSED"

    def sign_out(self):
        self.box.put(mode="off")
        self.cab.box.put(access="", refresh="")
        self.view, self.top, self.problem, self.checked, self.others = {}, [], "", None, {"shops": 0, "ads": 0}

    def _log(self, ad, kind, to, why, trial=False, by="auto", lvl=""):
        now, code = self.clock(), why.split(":")[0]
        row = {"t": int(now * 1000), "pid": ad["pid"], "title": ad["title"], "kind": kind, "from": ad["bid"], "to": to, "why": why.split(": ", 1)[-1], "trial": trial, "by": by}
        self.box.put(log=(self.box.get("log", []) + [row])[-300:])
        if not trial:
            old, high = self.box.get("last", {}).get(str(ad["id"])) or {}, None
            if kind == "bid" and by == "auto":  # the bid before the quiet hours, to come back to it without steps
                high = max(ad["bid"], old.get("high") or 0) if to < ad["bid"] and lvl in ("-", "save") else (old.get("high") or 0) if (old.get("high") or 0) > to > ad["bid"] else None
            self.box.put(last={**self.box.get("last", {}), str(ad["id"]): {"t": now, "seen": now, "kind": kind, "to": to, "why": code, "lvl": lvl, "high": high}})
        return row

    # ---------------- the cabinet ----------------
    def shops(self):
        d = self.cab.call("GET", "/seller/shop/")
        d = d.get("payload", d) if isinstance(d, dict) else d
        d = next((v for v in d.values() if isinstance(v, list)), None) if isinstance(d, dict) else d
        if not isinstance(d, list):
            raise CabinetError("Список магазинов пришёл в незнакомом формате")
        return [int(s["id"]) for s in d if isinstance(s, dict) and s.get("id")]

    def _own(self, ads, lim):
        """The ads of the shops that Hisob knows; the rest are only counted."""
        items, known = lim.get("items", {}), set(lim.get("shops") or [])
        if not items and not known:
            return ads
        known |= {a["shop"] for a in ads if str(a["pid"]) in items}
        own = [a for a in ads if a["shop"] in known]
        self.others = {"shops": len(set(self.cabinet_shops) - known), "ads": len(ads) - len(own)}
        return own

    def fetch(self):
        """Every ad of «Буст заказов» in all shops of the cabinet."""
        shops, out = self.shops(), {}
        self.cabinet_shops = shops
        for page in range(50):
            d = self.cab.call("POST", "/seller/cpo/advertisements/search", {"page": page, "size": 50, "activeOnly": False, "shopIds": shops}, {"requiresAttentionLimit": 0})
            p = d.get("payload") if isinstance(d, dict) else None
            rows = p.get("advertisements") if isinstance(p, dict) else None
            if not isinstance(rows, list):
                raise CabinetError("Список рекламы пришёл в незнакомом формате")
            before = len(out)
            for a in rows:
                bid = num(a.get("commissionPercentage"))
                if bid is None or any(a.get(k) is None for k in ("id", "productId", "shopId", "version")):
                    raise CabinetError("Объявление пришло в незнакомом формате")
                t = (a.get("productDetails") or {}).get("title")
                t = (t.get("ru") or t.get("uz")) if isinstance(t, dict) else t
                out[a["id"]] = {"id": a["id"], "pid": int(a["productId"]), "shop": int(a["shopId"]), "seller": a.get("ownerSellerId"), "status": str(a.get("status") or ""), "bid": bid,
                                "min": num(a.get("minCpoCommission")), "max": num(a.get("maxCpoCommission")), "version": a["version"], "title": str(t or f"Товар {a['productId']}")}
            if len(rows) < 50 or len(out) == before:
                break
        return list(out.values())

    def ladder(self, pid):
        """Uzum's hint: which bid gives which share of shows; None when the request was refused."""
        try:
            d = self.cab.call("POST", f"/seller/cpo/advertising/leaderboard/product/{pid}")
        except (SignedOut, TooFast):
            raise
        except CabinetError:
            return None
        p = d.get("payload") if isinstance(d, dict) else None
        rows = p.get("entries") if isinstance(p, dict) else None
        return [{"bid": num(r.get("cpoCommission")), "share": num(r.get("trafficPercent"))} for r in rows or [] if isinstance(r, dict)]

    def _change(self, ad, key, value):
        """Changes an ad and checks the answer; a version that is out of date changes nothing."""
        try:
            d = self.cab.call("PUT", f"/seller/cpo/advertisements/shop/{ad['shop']}/adv/{ad['id']}", {key: value, "version": ad["version"]})
        except CabinetError as e:
            if e.status == 409:
                raise CabinetError("данные в кабинете изменились, попробуйте ещё раз", 409)
            raise
        p = d.get("payload") if isinstance(d, dict) else None
        got = p.get(key) if isinstance(p, dict) else None
        if not (got == value or (num(got) is not None and num(got) == num(value))):
            raise CabinetError("Uzum не подтвердил изменение, проверьте в кабинете")
        ad["version"] = p.get("version", ad["version"])
        ad["bid" if key == "commissionPercentage" else "status"] = num(got) if key == "commissionPercentage" else got

    def _cube(self, name, dim, measures, day, ids):
        """30 days of the cabinet's own statistics."""
        today = datetime.now(TZ).date()
        q = {"measures": [f"{name}.{m}" for m in measures], "dimensions": [f"{name}.{dim}"], "timezone": "Asia/Tashkent",
             "timeDimensions": [{"dimension": f"{name}.{day}", "dateRange": [str(today - timedelta(days=29)), str(today)]}],
             "filters": [{"member": f"{name}.{dim}", "operator": "equals", "values": [str(i) for i in ids]}]}
        for _ in range(8):  # «Continue wait»: still counting
            d = self.cab.call("POST", ANALYTICS + "/load", {"query": q})
            if not (isinstance(d, dict) and d.get("error") == "Continue wait"):
                break
            time.sleep(1)
        rows = d.get("data") if isinstance(d, dict) else None
        if not isinstance(rows, list):
            raise CabinetError("Статистика пришла в незнакомом формате")
        return {str(r.get(f"{name}.{dim}")): {m: num(r.get(f"{name}.{m}")) or 0 for m in measures} for r in rows}

    # ---------------- a pass ----------------
    def once(self):
        with self.run_lock:
            return self._once()

    def _once(self):
        mode, now, lim, done, errors = self.mode, self.clock(), self.box.get("limits", {}), [], 0
        ads, items, skip = self._own(self.fetch(), lim), lim.get("items", {}), set(self.box.get("skip", []))
        fresh, seen, view = now - lim.get("t", 0) < STALE, self.box.get("last", {}), {}
        stage, hour = self.stage() if fresh else "", self.hour() if fresh else ""
        if stage == "stop" and mode == "on":
            self.box.put(stop=[lim["budget"]["month"], lim["budget"]["limit"]])
        for ad in ads:
            x = seen.get(str(ad["id"]))
            if x and (abs(x["to"] - ad["bid"]) < 0.05 if x["kind"] == "bid" else x["kind"] == "pause" and ad["status"] != "ACTIVE"):
                x["seen"] = now  # our change is still there; when it is not, the time it was last seen stays
        self.box.put(last=seen)
        for ad in ads:
            if self.waiting or self.mode != mode:  # a press on the page goes first, the pass starts again after it
                self.wake.set()
                break
            limit, act, to, why, rows = items.get(str(ad["pid"])), "hold", None, "", []
            if ad["pid"] in skip:
                why = "ведёте сами"
            elif limit is None:
                why = "нет данных из Hisob"
            else:
                if limit.get("days") is not None:  # it has been selling since the page sent the stock
                    limit["days"] = max(0, limit["days"] - (now - lim.get("t", now)) / 86400)
                if ad["status"] == "ACTIVE" and fresh and limit.get("max") is not None:
                    rows = self.ladder(ad["pid"])
                    self._market(ad["pid"], rows)
                act, to, why = decide(ad, limit, rows, self.box.get("share", 50), now, seen.get(str(ad["id"])), fresh, stage, hour)
            if act != "hold" and mode == "trial":
                old = next((x for x in reversed(self.box.get("log", [])) if x["pid"] == ad["pid"]), None)
                if not (old and old["trial"] and (old["kind"], old["to"], old["from"]) == (act, to, ad["bid"])):
                    done.append(self._log(ad, act, to, why, trial=True))
            elif act != "hold" and mode == "on" and len(done) < MAX_CHANGES and self.mode == mode and not self.waiting:
                was = dict(ad)
                try:
                    self._keep(ad)
                    self._change(ad, *(("commissionPercentage", to) if act == "bid" else ("status", "PAUSED" if act == "pause" else "ACTIVE")))
                    done.append(self._log(was, act, to, why, lvl="save" if stage == "save" else hour))
                    act, to, why = "hold", None, why.split(": ", 1)[-1]  # done, no longer a plan
                except (SignedOut, TooFast):
                    raise
                except CabinetError as e:
                    act, to, why, errors = "hold", None, f"не изменил: {e}", errors + 1
                    if errors >= 3:
                        self._remember(ads, view)
                        raise CabinetError(f"три ошибки за проход, остановился: {e}")
            view[ad["id"]] = {"act": act, "to": to, "why": why.split(": ", 1)[-1] if act == "pause" else why, "rows": rows or []}
        self._remember(ads, view)
        return done

    def _market(self, pid, rows):
        """The hint once a day for a month: when its bids go up, other sellers pay more."""
        if not rows:
            return
        day, m = f"{datetime.fromtimestamp(self.clock(), TZ):%Y-%m-%d}", self.market.get("days", {})
        have = m.get(str(pid), [])
        if not have or have[-1]["d"] != day:
            self.market.put(days={**m, str(pid): (have + [{"d": day, "rows": rows}])[-31:]})

    def _before(self, pid):
        """The hint of a week ago, or the oldest one that is at least two days old."""
        have, today = self.market.get("days", {}).get(str(pid), []), datetime.fromtimestamp(self.clock(), TZ).date()
        old = [x for x in have if 2 <= (today - datetime.strptime(x["d"], "%Y-%m-%d").date()).days <= 10]
        return next((x for x in reversed(old) if (today - datetime.strptime(x["d"], "%Y-%m-%d").date()).days >= 7), old[0] if old else None)

    def _remember(self, ads, view):
        old = self.view
        self.view = {a["id"]: {**{k: v for k, v in (old.get(a["id"]) or {}).items() if k in ("act", "to", "why", "rows", "stat")}, **a, **view.get(a["id"], {}), "was": self._before(a["pid"])} for a in ads}
        self.checked = self.clock()

    def stats(self):
        """Shows and orders by product, and the campaigns of «Буст в топ». A failure here does not stop the bids."""
        if self.clock() - self.top_at < (1800 if self.top_error or self.stat_error else 3 * 3600) or not self.view:
            return
        self.top_at, self.top_error, self.stat_error, ads = self.clock(), "", "", list(self.view.values())
        # The statistics have a sign-in check of their own: a refusal is not the end of ours.
        try:
            for i in range(0, len(ads), 100):
                got = self._cube(CPO, "product_id", ("impressions", "clicks", "ordered", "spendings"), "day", [a["pid"] for a in ads[i:i + 100]])
                for a in ads[i:i + 100]:
                    a["stat"] = got.get(str(a["pid"]))
        except TooFast:
            raise
        except CabinetError as e:
            self.stat_error = str(e)
        try:
            top = [c for seller in {a["seller"] for a in ads if a["seller"]} for c in self.campaigns(seller)]
            if top:
                s = self._cube(TOP, "ad_campaign_id", ("impressions_sum", "clicks_sum", "sold_quantity_sum", "expenses_sum", "revenue_final"), "date", [c["id"] for c in top])
                for c in top:
                    x = s.get(str(c["id"]), {})
                    c.update(shows=x.get("impressions_sum", 0), clicks=x.get("clicks_sum", 0), orders=x.get("sold_quantity_sum", 0), spend=x.get("expenses_sum", 0), revenue=x.get("revenue_final", 0))
            self.top = top
        except TooFast:
            raise
        except CabinetError as e:
            self.top_error = str(e)

    def campaigns(self, seller):
        """The campaigns of «Буст в топ», page by page, asked the way the cabinet itself does it."""
        today, out = datetime.fromtimestamp(self.clock(), TZ).date(), {}
        for page in range(50):
            d = self.cab.call("GET", "/seller/advertising/management/ad-campaign", None,
                              {"sellerId": seller, "page": page, "size": 20, "from": str(today - timedelta(days=29)), "to": str(today), "statusGroup": "ALL"})
            p = d.get("payload") if isinstance(d, dict) else None
            rows = next((v for v in p.values() if isinstance(v, list)), None) if isinstance(p, dict) else p
            if not isinstance(rows, list):
                raise CabinetError("Список кампаний пришёл в незнакомом формате")
            before = len(out)
            out.update({c["id"]: {"id": c["id"], "title": str(c.get("title") or c["id"]), "status": str(c.get("status") or "")} for c in rows if c.get("id") is not None})
            if len(rows) < 20 or len(out) == before:
                break
        return list(out.values())

    # ---------------- presses on the page ----------------
    def _first(self):
        """Makes a running pass give way."""
        me = self
        class Turn:
            def __enter__(self):
                me.waiting += 1
                me.run_lock.acquire()
            def __exit__(self, *_):
                me.waiting -= 1
                me.run_lock.release()
        return Turn()

    def apply(self, pid, kind, bid=None):
        """One change that the seller has pressed and confirmed."""
        if kind not in ("bid", "pause", "resume"):
            raise ValueError("неизвестное действие")
        with self._first():
            ads = [a for a in self.fetch() if a["pid"] == int(pid)]
            if not ads:
                raise CabinetError("Этого товара нет в «Бусте заказов». Включите его рекламу в кабинете один раз.")
            for ad in ads:
                was, v = dict(ad), num(bid)
                if kind == "bid":
                    if v is None or v < (ad["min"] or 1) or v > (ad["max"] or 99):
                        raise CabinetError(f"Uzum разрешает ставку от {pct(ad['min'] or 1)} до {pct(ad['max'] or 99)}")
                    self._change(ad, "commissionPercentage", v)
                else:
                    self._change(ad, "status", "PAUSED" if kind == "pause" else "ACTIVE")
                self._log(was, kind, v if kind == "bid" else None, "hand: нажали в Hisob", by="you")
                self.view[ad["id"]] = {**self.view.get(ad["id"], {}), **ad, "act": "hold", "to": None, "why": "вы поменяли"}

    def _keep(self, ad):
        """How the ad looked before the first automatic change, for «Вернуть как было»."""
        orig = self.box.get("orig", {})
        if str(ad["id"]) not in orig:
            self.box.put(orig={**orig, str(ad["id"]): {"bid": ad["bid"], "status": ad["status"]}})

    def revert(self):
        """Switches the autobid off and brings back the bids and pauses there were before it."""
        self.box.put(mode="off")
        with self._first():
            for ad in self.fetch():
                orig = self.box.get("orig", {})
                o = orig.pop(str(ad["id"]), None)
                if not o:
                    continue
                was = dict(ad)
                if abs(o["bid"] - ad["bid"]) >= 0.05:
                    self._change(ad, "commissionPercentage", o["bid"])
                    self._log(was, "bid", o["bid"], "hand: вернули как было")
                if o["status"] != ad["status"] and o["status"] in ("ACTIVE", "PAUSED"):
                    self._change(ad, "status", o["status"])
                    self._log(was, "pause" if o["status"] == "PAUSED" else "resume", None, "hand: вернули как было")
                self.box.put(orig=orig)  # after a failure the next press goes on with the rest
                self.view[ad["id"]] = {**self.view.get(ad["id"], {}), **ad, "act": "hold", "to": None, "why": "вернули как было"}
            self.box.put(orig={})
            for cid in self.box.get("held", []):
                if any(c["id"] == cid and c["status"] == "PAUSED" for c in self.top):
                    self.campaign(cid, "resume")
            self.box.put(held=[])
            for c in self.top:
                c["held"] = False

    def campaign(self, cid, kind):
        c = next((c for c in self.top if str(c["id"]) == str(cid)), None)
        if kind not in ("pause", "resume") or not c:
            raise ValueError("кампания не найдена")
        self.cab.call("POST", f"/seller/advertising/management/ad-campaign/{int(cid)}/{kind}")
        c["status"] = "PAUSED" if kind == "pause" else "ACTIVE"

    # ---------------- the page and the background ----------------
    def state(self):
        b, ms = self.box, lambda t: t and int(t * 1000)
        return {"signed": self.cab.ready, "mode": self.mode, "share": b.get("share", 50), "skip": b.get("skip", []), "problem": self.problem, "stage": self.stage(), "hour": self.hour(), "changed": len(b.get("orig", {})),
                "checked": ms(self.checked), "limitsAt": ms(b.get("limits", {}).get("t")), "ads": list(self.view.values()), "log": b.get("log", [])[-100:], "top": self.top, "topError": self.top_error,
                "statError": self.stat_error, "others": self.others}

    def handle(self, path, d):
        """The page's requests: (status, answer)."""
        try:
            if path == "/ads/config": self.configure(d)
            elif path == "/ads/signin": self.sign_in(str(d.get("login") or "")[:200], str(d.get("password") or "")[:500])
            elif path == "/ads/signout": self.sign_out()
            elif path == "/ads/bid": self.apply(d["pid"], d["kind"], d.get("bid"))
            elif path == "/ads/revert": self.revert()
            elif path == "/ads/campaign": self.campaign(d["id"], d["kind"])
            elif path != "/ads": return 404, {"error": "нет такого запроса"}
            return 200, self.state()
        except CabinetError as e:
            return 502, {"error": str(e)}
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            return 400, {"error": str(e) if isinstance(e, ValueError) else "неверные данные"}

    def tick(self):
        """One turn of the background; returns how long to wait."""
        if self.mode == "off" or not self.cab.ready:
            return EVERY
        try:
            self.once()
            self.problem = ""
            self.stats()
            if self.clock() - self.box.get("limits", {}).get("t", 0) < STALE:
                self.campaigns_limit(self.stage())
        except TooFast:
            self.problem = "Uzum ограничил частоту запросов, жду час"
            return 3600
        except CabinetError as e:
            self.problem = str(e)
            return 300 if e.status == 502 else EVERY
        except Exception as e:
            self.problem = f"Сбой: {type(e).__name__}"
        return EVERY

    def run(self):
        while True:
            self.wake.clear()
            if self.wake.wait(self.tick()):
                time.sleep(2)  # several presses in a row make one pass

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()
