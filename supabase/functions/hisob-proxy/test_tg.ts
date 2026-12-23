// The Telegram bot of the Hisob proxy, without network: Uzum, uzum.uz reviews, Telegram and PostgREST are mocked
// (tables in memory). The morning numbers are checked against js/calc.js itself on random data.
// Run: cd supabase/functions/hisob-proxy && deno run --allow-env --allow-read --allow-net=none test_tg.ts
// deno-lint-ignore-file no-explicit-any
import * as Calc from "../../../js/calc.js";
const C: any = Calc; // plain JS: no types to lean on

let handler!: (r: Request) => Promise<Response>;
(Deno as any).serve = (h: any) => { handler = h; return {}; };
Deno.env.set("HISOB_TG_TOKEN", "123:TEST");
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "eyJservice.role.key");
Deno.env.set("HISOB_TG_GAP_MS", "0");
Deno.env.set("HISOB_ALLOWED_ORIGINS", "https://caypoh23.github.io");
Deno.env.delete("HISOB_TG_KEY");

const DAY = 86400000, TZ = 5 * 3600000;
let NOW = Date.UTC(2026, 11, 4, 9, 10); // 14:10 in Tashkent
Date.now = () => NOW;
const isoLocal = (t: number) => new Date(t + TZ).toISOString().slice(0, 19);

// ---------- PostgREST in memory ----------
const DB: Record<string, any[]> = { hisob_tg: [], hisob_tg_meta: [{ key: "cron", value: "cron-secret-1" }] };
const dbAuth: string[] = [];
function rowMatch(row: any, p: URLSearchParams) {
  for (const [k, v] of p) {
    if (k === "select" || k === "on_conflict") continue;
    const m = v.match(/^(not\.)?(eq|is|lt|gt)\.(.*)$/);
    if (!m) throw new Error("filter " + k + "=" + v);
    const [, not, op, val] = m, x = row[k];
    const r = op === "eq" ? x !== null && x !== undefined && String(x) === val : op === "is" ? (val === "null" ? x === null || x === undefined : false)
      : op === "lt" ? x != null && Date.parse(x) < Date.parse(val) : x != null && Date.parse(x) > Date.parse(val);
    if (not ? r : !r) return false;
  }
  return true;
}
const clone = (x: any) => JSON.parse(JSON.stringify(x));
async function pg(url: URL, init: RequestInit) {
  const table = url.pathname.split("/").pop()!, rows = DB[table], p = url.searchParams, method = init.method || "GET";
  const h = new Headers(init.headers);
  dbAuth.push(`${h.get("apikey")}|${h.get("Authorization")}`);
  if (!rows) return new Response("no table", { status: 404 });
  const prefer = h.get("Prefer") || "";
  if (method === "GET") return Response.json(clone(rows.filter((r) => rowMatch(r, p))));
  if (method === "POST") {
    const b = JSON.parse(String(init.body));
    for (const r of rows) for (const u of ["key_hash", "link_code"]) if (b[u] && r[u] === b[u]) return Response.json({ code: "23505" }, { status: 409 });
    const row = { id: crypto.randomUUID(), chat_id: null, tg_name: null, link_code: null, link_expires: null, prefs: {}, purchase: {}, state: {}, last_run: null, last_error: null, created_at: new Date(NOW).toISOString(), updated_at: new Date(NOW).toISOString(), ...b };
    rows.push(row);
    return prefer.includes("representation") ? Response.json([clone(row)], { status: 201 }) : new Response(null, { status: 201 });
  }
  if (method === "PATCH") {
    const b = JSON.parse(String(init.body)), hit = rows.filter((r) => rowMatch(r, p));
    for (const r of hit) Object.assign(r, clone(b));
    for (const r of hit) for (const u of ["link_code"]) if (r[u] && rows.some((o) => o !== r && o[u] === r[u])) return Response.json({ code: "23505" }, { status: 409 });
    return prefer.includes("representation") ? Response.json(clone(hit)) : new Response(null, { status: 204 });
  }
  if (method === "DELETE") { DB[table] = rows.filter((r) => !rowMatch(r, p)); return new Response(null, { status: 204 }); }
  return new Response("method", { status: 405 });
}

// ---------- Telegram ----------
const sent: { chat: number; text: string }[] = [];
const tgCalls: { m: string; b: any }[] = [];
const blocked = new Set<number>();
function tg(method: string, b: any) {
  tgCalls.push({ m: method, b });
  if (method === "getMe") return { ok: true, result: { id: 1, is_bot: true, username: "hisob_test_bot" } };
  if (method === "getWebhookInfo") return { ok: true, result: { url: "" } };
  if (method === "setWebhook" || method === "setMyCommands") return { ok: true, result: true };
  if (method === "sendMessage") {
    if (blocked.has(b.chat_id)) return { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" };
    sent.push({ chat: b.chat_id, text: b.text });
    return { ok: true, result: { message_id: sent.length } };
  }
  return { ok: false, error_code: 404, description: "Not Found" };
}

// ---------- Uzum (shapes as in hisob-test/mock2.py) ----------
type DS = { dead?: boolean; shops: any[]; closed: number[]; cards: Record<number, any[]>; orders: any[]; fin: any[]; pays: any[]; returns: any[]; invoices?: any[]; noInv?: boolean; calls: string[] };
const UZ: Record<string, DS> = {};
const REV: Record<string, any[]> = {};
let reviewCalls = 0;
const reviewPages: string[] = [];
const toMsT = (v: any) => (typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v) + (/[zZ+]/.test(String(v).slice(10)) ? "" : "+05:00")));
function uzum(url: URL, init: RequestInit) {
  const tok = new Headers(init.headers).get("Authorization") || "", ds = UZ[tok];
  const path = url.pathname.replace("/api/seller-openapi", ""), q = url.searchParams;
  if (!ds || ds.dead) return Response.json([{ code: "unauthorized", message: "bad token" }], { status: 401 });
  ds.calls.push(path);
  const page = Number(q.get("page") || 0), size = Number(q.get("size") || 20);
  const ids = (q.get("shopIds") || "").split(",").filter(Boolean).map(Number);
  if (ids.some((i) => ds.closed.includes(i))) return Response.json({ payload: null, errors: [{ code: "forbidden-001", message: "Shop is not available" }] }, { status: 403 });
  if (path === "/v1/shops") return Response.json(ds.shops);
  const pm = path.match(/^\/v1\/product\/shop\/(\d+)$/);
  if (pm) {
    const id = Number(pm[1]);
    if (ds.closed.includes(id)) return Response.json({ payload: null, errors: [{ code: "forbidden-001", message: "Shop is not available" }] }, { status: 403 });
    const all = ds.cards[id] || [], sz = Math.min(size, 40);
    return Response.json({ productList: all.slice(page * sz, (page + 1) * sz), totalProductsAmount: all.length });
  }
  if (path === "/v2/fbs/orders") {
    const l = ds.orders.filter((o) => o.status === q.get("status") && ids.includes(o.shopId));
    return Response.json({ payload: { orders: l.slice(page * size, (page + 1) * size), totalAmount: l.length }, errors: [] });
  }
  if (path === "/v1/finance/orders") {
    const f = Number(q.get("dateFrom")), t = Number(q.get("dateTo")), sz = Math.min(size, 500);
    const l = ds.fin.filter((x) => ids.includes(x.shopId) && f <= toMsT(x.date) && toMsT(x.date) <= t); // milliseconds only
    return Response.json({ orderItems: l.slice(page * sz, (page + 1) * sz), totalElements: l.length });
  }
  if (path === "/v1/finance/expenses") {
    const f = Number(q.get("dateFrom")), t = Number(q.get("dateTo"));
    if (f > 1e11) return Response.json({ payload: { payments: [] }, errors: [] }); // seconds expected
    const l = ds.pays.filter((x) => { const d = toMsT(x.dateService ?? x.dateCreated) / 1000; return d >= f && d <= t; });
    return Response.json({ payload: { payments: l.slice(page * size, (page + 1) * size) }, errors: [] });
  }
  if (path === "/v1/invoice") return ds.noInv ? Response.json({ errors: [{ code: "forbidden" }] }, { status: 403 }) : Response.json(page === 0 ? ds.invoices || [] : []);
  if (path === "/v1/return") return Response.json(page === 0 ? ds.returns : []);
  return Response.json({ error: "nf" }, { status: 404 });
}

globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.origin === "https://db.test" && url.pathname.startsWith("/rest/v1/")) return pg(url, init);
  if (url.origin === "https://db.test" && url.pathname.startsWith("/functions/v1/hisob-proxy/")) return handler(new Request(url, init));
  if (url.origin === "https://api.telegram.org") return Response.json(tg(url.pathname.split("/").pop()!, JSON.parse(String(init.body || "{}"))));
  if (url.origin === "https://api-seller.uzum.uz") return uzum(url, init);
  const rv = url.href.match(/^https:\/\/api\.uzum\.uz\/api\/product\/(\d+)\/reviews/);
  if (rv) { // like uzum.uz: pages of `amount`, in no date order
    reviewCalls++;
    const amount = Number(url.searchParams.get("amount") || 20), page = Number(url.searchParams.get("page") || 0);
    reviewPages.push(rv[1] + ":" + page);
    return Response.json({ payload: (REV[rv[1]] || []).slice(page * amount, (page + 1) * amount) });
  }
  return new Response("unexpected " + url.href, { status: 599 });
}) as typeof fetch;

const { __tg } = await import("./index.ts");

// ---------- helpers ----------
const fails: string[] = [];
let passed = 0;
function ok(name: string, cond: unknown, info?: unknown) { if (cond) passed++; else { fails.push(name); console.log("FAIL", name, info === undefined ? "" : JSON.stringify(info).slice(0, 1500)); } }
const BASE = "https://db.test/functions/v1/hisob-proxy";
function call(path: string, o: { method?: string; token?: string; body?: unknown; headers?: Record<string, string>; origin?: string } = {}) {
  const headers: Record<string, string> = { Origin: o.origin ?? "https://caypoh23.github.io", ...(o.token ? { Authorization: o.token } : {}), ...(o.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(o.headers || {}) };
  return handler(new Request(BASE + path, { method: o.method || (o.body !== undefined ? "POST" : "GET"), headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }));
}
const j = async (r: Response) => { const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
let upd = 1;
const hook = (chat: number, text: string, secret?: string, first = "Анна") => handler(new Request(BASE + "/tg/webhook", {
  method: "POST", headers: { "Content-Type": "application/json", ...(secret !== undefined ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}) },
  body: JSON.stringify({ update_id: upd++, message: { message_id: 1, from: { id: chat, first_name: first }, chat: { id: chat, type: "private", first_name: first }, date: 1, text } }),
}));
const cron = (secret = "cron-secret-1") => handler(new Request(BASE + "/tg/cron", { method: "POST", headers: { "Content-Type": "application/json", "x-hisob-cron": secret }, body: "{}" }));
const to = (chat: number, from = 0) => sent.slice(from).filter((m) => m.chat === chat).map((m) => m.text);
const rowOf = (chat: number) => DB.hisob_tg.find((r) => r.chat_id === chat);
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
const fsC = (v: number) => { const r = Math.round(v); return r === 0 ? "0" : r.toLocaleString("ru-RU").replace(/^-/, "−"); }; // the cabinet's fs()

// ---------- a seller ----------
function seller(): DS {
  const card = (productId: number, title: string, fq: number, rating: number, skus: any[]) => ({ productId, title, rating, feedbackQuantity: fq, commission: 20, skuList: skus.map((s) => ({ archived: false, quantityFbs: 0, quantitySold: 100, skuFullTitle: (title + " " + (s.skuTitle === title ? "" : s.skuTitle)).trim(), productTitle: title, ...s })) });
  const ds: DS = {
    shops: [{ id: 7, name: "Gadget House" }, { id: 8, name: "Home Goods" }, { id: 9, name: "Closed Shop" }], closed: [9], calls: [],
    cards: {
      7: [card(101, "Чехол MagSafe iPhone 15", 3, 4.3, [{ skuId: 1001, skuTitle: "Прозрачный", sellerItemCode: "MS-CL", price: 89000, quantityActive: 10, avgdsales: 2 }, { skuId: 1011, skuTitle: "Чёрный", sellerItemCode: "MS-BK", price: 89000, quantityActive: 5, avgdsales: 1 }]),
        card(105, "Наушники TWS Air", 2, 3.5, [{ skuId: 1005, skuTitle: "Белые", sellerItemCode: "TWS-A", price: 249000, quantityActive: 3, avgdsales: 1.9 }]),
        card(106, "Пауэрбанк 10 000 мА·ч", 150, 4.9, [{ skuId: 1006, skuTitle: "Пауэрбанк 10 000 мА·ч", sellerItemCode: "PB-10", price: 199000, quantityActive: 100, avgdsales: 0 }])],
      8: [card(201, "Кружка", 0, 0, [{ skuId: 2001, skuTitle: "Кружка", sellerItemCode: "MUG", price: 30000, quantityActive: 0, avgdsales: 0.5, purchasePrice: 15000 }])],
    },
    orders: [{ id: 31882047, status: "CREATED", shopId: 7, scheme: "FBS", dateCreated: isoLocal(NOW - 3600000), acceptUntil: isoLocal(NOW + 38 * 60000), price: 89000, orderItems: [{ productId: 101, productTitle: "Чехол MagSafe iPhone 15", skuCharValue: "Чёрный", sellerSkuCode: "MS-BK", sellerPrice: 89000, amount: 1 }], deliveryInfo: { customerFullname: "Иван Покупатель", customerPhone: "+998901234567" } }],
    fin: [], pays: [], returns: [],
  };
  // sales of the last 35 days; a loss sale of 1005 two hours ago (already there when the bot is linked)
  let id = 70000;
  const sku: any[][] = [[101, 1001, "MS-CL", 89000, 41000, 6000], [101, 1011, "MS-BK", 89000, 41000, 6000], [105, 1005, "TWS-A", 249000, 112000, 12000], [201, 2001, "MUG", 30000, 15000, 5000]];
  for (let d = 0; d < 35; d++) {
    for (const [pid, , code, price, pu, logi] of sku) {
      if ((d * 7 + pid) % 3 === 0) continue;
      const q = 1 + ((d + pid) % 2), comm = Math.round(price * q * 0.2), canc = d % 9 === 4;
      ds.fin.push({ id: ++id * 10, orderId: id, productId: pid, productTitle: "x", sellerSkuCode: code, shopId: pid === 201 ? 8 : 7, date: NOW - d * DAY - 3 * 3600000, dateIssued: canc ? NOW - d * DAY : null,
        status: canc ? "CANCELED" : d % 5 === 0 ? "PROCESSING" : "TO_WITHDRAW", sellPrice: price, amount: canc ? 0 : q, amountReturns: canc ? q : 0, cancelled: 0, commission: canc ? 0 : comm, logisticDeliveryFee: canc ? 0 : logi * q,
        sellerProfit: canc ? 0 : price * q - comm - logi * q, purchasePrice: pid === 201 ? null : pu, productImage: { photo: { "80": { high: "https://img/80.jpg" } } } });
    }
  }
  ds.fin.push({ id: 99990, orderId: 9999, productId: 105, sellerSkuCode: "TWS-A", shopId: 7, date: NOW - 2 * 3600000, status: "TO_WITHDRAW", sellPrice: 99000, amount: 1, amountReturns: 0, cancelled: 0, commission: 19800, logisticDeliveryFee: 12000, sellerProfit: 67200, purchasePrice: 112000 });
  ds.pays = [
    { id: 1, dateService: isoLocal(NOW - DAY - 3600000), name: "Платное хранение", source: "STORAGE", paymentPrice: 145000, status: "CONFIRMED", type: "OUTCOME" },
    { id: 2, dateService: isoLocal(NOW - 2 * DAY), name: "Реклама", source: "ADS", paymentPrice: 50000, status: "CONFIRMED", type: "OUTCOME" },
    { id: 3, dateService: isoLocal(NOW - DAY), name: "Штраф", source: "FINE", paymentPrice: 500000, status: "CANCELED", type: "OUTCOME" },
    { id: 4, dateService: isoLocal(NOW - DAY), name: "Возврат за хранение", source: "STORAGE", paymentPrice: 20000, status: "CONFIRMED", type: "INCOME" },
    { id: 5, dateService: isoLocal(NOW - DAY), name: "Buyurtma № 70001 uchun logistika", source: "Логистика", code: "logistics-volume", externalId: "700010", paymentPrice: 6000, status: "CONFIRMED", type: "OUTCOME" },
  ];
  const stock = { id: 3, title: "Sergeli", address: "Toshkent, Sergeli tumani" };
  ds.returns = [
    { id: 601, dateCreated: NOW - 3 * DAY, status: "PENDING", type: "FBS", stock, shopId: 7, timeSlotReservation: { timeFrom: NOW + DAY, timeTo: NOW + DAY + 3600000, status: "RESERVED" }, paidStorage: { startDate: NOW + 2 * DAY, endDate: null, status: "PENDING" },
      returnItems: [{ id: 1, skuId: 1011, amount: 2, skuTitle: "1011", productTitle: "x" }, { id: 2, skuId: 999999, amount: 4, skuTitle: "999999", productTitle: "Чужой товар" }] },
    { id: 602, dateCreated: NOW - 5 * DAY, status: "ASSEMBLED", type: "RETURN", stock, shopId: 7, paidStorage: { startDate: NOW - DAY, status: "ACTIVE" }, returnItems: [{ id: 3, skuId: 888888, amount: 5, skuTitle: "888888", productTitle: "Чужой товар" }] },
  ];
  return ds;
}
const rv = (id: number, rating: number, daysAgo: number, text: string, reply = false) => ({ reviewId: id, date: NOW - daysAgo * DAY, customer: "Покупатель Тест", rating, pros: "", cons: "", content: text, photos: [], reply: reply ? { content: "Спасибо", date: NOW } : null });
// fixtures in no date order, as uzum.uz returns them
REV["101"] = [rv(3, 4, 3, "Хорошо"), rv(1, 5, 40, "Отлично", true), rv(2, 2, 5, "Маленький размер, не подошёл")];
REV["105"] = [rv(12, 3, 50, "Так себе"), rv(11, 1, 10, "Сломались через неделю")];
REV["106"] = Array.from({ length: 150 }, (_, i) => rv(1000 + i, 4 + (i % 2), 1 + ((i * 37) % 400), "Хороший", i % 3 === 0));

const K1 = "uzum-key-one-AAAA", K2 = "uzum-key-two-BBBB", K3 = "uzum-key-three-CCC", KD = "uzum-key-dead", KC = "uzum-key-closed";
UZ[K1] = seller(); UZ[K2] = seller(); UZ[K3] = seller();
UZ[KD] = { ...seller(), dead: true };
UZ[KC] = { ...seller(), closed: [7, 8, 9] };

// ===================== encryption =====================
{
  const enc = await __tg.encrypt("secret-uzum-key", "hash-1");
  ok("enc_format", /^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/.test(enc) && !enc.includes("secret"), enc);
  ok("enc_roundtrip", (await __tg.decrypt(enc, "hash-1")) === "secret-uzum-key");
  ok("enc_random_iv", enc !== await __tg.encrypt("secret-uzum-key", "hash-1"));
  const [v, iv, ct] = enc.split("."), bad = ct.slice(0, 5) + (ct[5] === "A" ? "B" : "A") + ct.slice(6);
  let tamper = false; try { await __tg.decrypt([v, iv, bad].join("."), "hash-1"); } catch { tamper = true; }
  ok("enc_tamper_fails", tamper);
  let other = false; try { await __tg.decrypt(enc, "hash-2"); } catch { other = true; }
  ok("enc_bound_to_row", other);
}

// ===================== status, link, webhook =====================
let r = await call("/tg/status", { token: K1 }), d = await j(r);
ok("status_unlinked", r.status === 200 && d.configured === true && d.bot === "hisob_test_bot" && d.linked === false && d.prefs.morning === true, d);
r = await call("/tg/status", { token: K1, origin: "https://evil.example" }); ok("status_foreign_origin_403", r.status === 403); await r.body?.cancel();
r = await call("/tg/status"); ok("status_needs_key", r.status === 401); await r.body?.cancel();
r = await call("/tg/link", { token: KD, body: {} }); ok("link_dead_key_401", r.status === 401 && DB.hisob_tg.length === 0, await j(r));
r = await call("/tg/link", { token: KC, body: {} }); ok("link_no_open_shop_400", r.status === 400 && DB.hisob_tg.length === 0, await j(r));

r = await call("/tg/link", { token: K1, body: { prefs: { loss: true, bogus: false }, purchase: { "1005": 260000, "x": 5, "1001": "abc" } } });
d = await j(r);
const code1 = d.code;
ok("link_ok", r.status === 200 && /^[A-HJ-NP-Z2-9]{10}$/.test(code1) && d.bot === "hisob_test_bot" && d.url === `https://t.me/hisob_test_bot?start=${code1}`, d);
const row1 = DB.hisob_tg[0];
ok("link_row", row1 && row1.key_hash === await sha(K1) && row1.enc_key.startsWith("v1.") && !JSON.stringify(row1).includes(K1) && row1.chat_id === null && row1.link_code === code1, row1);
ok("link_purchase_clean", row1 && JSON.stringify(row1.purchase) === JSON.stringify({ "1005": 260000 }), row1 && row1.purchase);
ok("link_prefs", row1 && row1.prefs.loss === true && !("bogus" in row1.prefs), row1 && row1.prefs);
const setHook = tgCalls.find((c) => c.m === "setWebhook");
ok("webhook_set", setHook && setHook.b.url === BASE + "/tg/webhook" && JSON.stringify(setHook.b.allowed_updates) === '["message"]' && /^[0-9a-f]{48}$/.test(setHook.b.secret_token), setHook);
const cmds = tgCalls.find((c) => c.m === "setMyCommands");
ok("commands_set", cmds && cmds.b.commands.map((c: any) => c.command).join(",") === "svodka,stop,help", cmds);
ok("db_auth_headers", dbAuth.every((x) => x === "eyJservice.role.key|Bearer eyJservice.role.key"), [...new Set(dbAuth)]);
const SECRET = setHook!.b.secret_token;
ok("webhook_secret_hmac", SECRET === await __tg.webhookSecret());

const n0 = sent.length;
r = await hook(555, "/start " + code1, "wrong-secret"); ok("webhook_bad_secret_401", r.status === 401 && sent.length === n0 && !rowOf(555)); await r.body?.cancel();
r = await hook(555, "/start " + code1); ok("webhook_no_secret_401", r.status === 401 && !rowOf(555)); await r.body?.cancel();
r = await hook(555, "/start ZZZZZZZZZZ", SECRET); ok("start_wrong_code", r.status === 200 && to(555, n0).some((t) => t.includes("Код не подошёл")) && !rowOf(555)); await r.body?.cancel();
let n1 = sent.length;
r = await hook(555, "/start " + code1.toLowerCase(), SECRET);
ok("start_links", r.status === 200 && rowOf(555) && rowOf(555).tg_name === "Анна" && rowOf(555).link_code === null, rowOf(555)); await r.body?.cancel();
const welcome = to(555, n1);
ok("welcome_and_summary", welcome.length === 2 && welcome[0].includes("Hisob подключён") && welcome[0].includes("продажа в минус") && welcome[1].includes("Сводка Hisob"), welcome);
const sum0 = welcome[1] || "";
ok("summary_todo", sum0.includes("1 заказ ждёт подтверждения") && sum0.includes("товар закончился: Кружка") && sum0.includes("2 плохих отзыва за 30 дней без ответа") && !sum0.includes("Заберите возврат"), sum0);
ok("summary_shops_and_link", sum0.includes("Магазины: Gadget House, Home Goods") && !sum0.includes("Closed Shop") && sum0.includes('<a href="https://caypoh23.github.io/hisob/">'), sum0);
const st0 = rowOf(555).state;
ok("baseline_state", Array.isArray(st0.orders) && st0.orders[0] === "31882047" && Array.isArray(st0.inStock) && st0.rv && st0.rv["105"] === 2 && Array.isArray(st0.loss) && st0.loss.includes("99990") && Array.isArray(st0.wh) && st0.wh.length === 0, st0);
ok("baseline_closed_shop", st0.closed && st0.closed.ids.join() === "9", st0.closed);
ok("baseline_review_max_dates", st0.rvMax && st0.rvMax["101"] === NOW - 3 * DAY && st0.rvMax["105"] === NOW - 10 * DAY && st0.rvMax["106"] === NOW - DAY && !("201" in st0.rvMax), st0.rvMax);
ok("baseline_all_review_pages", ["101:0", "105:0", "106:0", "106:1"].every((x) => reviewPages.includes(x)) && !reviewPages.includes("106:2"), reviewPages);
ok("summary_no_names", !sent.some((m) => m.text.includes("Иван") || m.text.includes("Покупатель Тест") || m.text.includes("+998")));

n1 = sent.length;
r = await hook(556, "/start " + code1, SECRET); ok("used_code_refused", to(556, n1).some((t) => t.includes("Код не подошёл")) && rowOf(555) && !rowOf(556)); await r.body?.cancel();
// an expired code
r = await call("/tg/link", { token: K2, body: {} }); const code2 = (await j(r)).code;
NOW += 16 * 60000;
n1 = sent.length;
r = await hook(600, "/start " + code2, SECRET); ok("expired_code_refused", to(600, n1).some((t) => t.includes("Код не подошёл")) && !rowOf(600)); await r.body?.cancel();
const k2hash = await sha(K2);
ok("expired_code_erases_pending_key", !DB.hisob_tg.some((x) => x.key_hash === k2hash) && DB.hisob_tg.length === 1, DB.hisob_tg.map((x) => x.chat_id));

r = await call("/tg/status", { token: K1 }); d = await j(r);
const sj = JSON.stringify(d);
ok("status_linked", d.linked === true && d.name === "Анна" && d.configured === true, d);
ok("status_no_leak", !sj.includes(K1) && !sj.includes("555") && !sj.includes(rowOf(555).enc_key.slice(3, 20)) && !sj.includes(rowOf(555).key_hash) && !("chat_id" in d) && !("enc_key" in d), d);

// ===================== prefs =====================
r = await call("/tg/prefs", { token: K1, body: { prefs: { morning: false, orders: "no" } } }); d = await j(r);
ok("prefs_update", r.status === 200 && d.prefs.morning === false && d.prefs.orders === true && rowOf(555).prefs.morning === false, d);
r = await call("/tg/prefs", { token: K1, body: { prefs: { morning: true }, purchase: { "1005": 260000, "2001": 14000 } } }); await r.body?.cancel();
ok("prefs_purchase", rowOf(555).purchase["2001"] === 14000 && rowOf(555).purchase["1005"] === 260000 && rowOf(555).prefs.morning === true, rowOf(555).purchase);
r = await call("/tg/prefs", { token: "unknown-key", body: { prefs: { morning: false } } }); ok("prefs_unlinked_404", r.status === 404); await r.body?.cancel();
r = await call("/tg/prefs", { token: K1, body: { prefs: { orders: false } } }); await r.body?.cancel();
ok("pref_off_drops_state", !("orders" in rowOf(555).state));
r = await call("/tg/prefs", { token: K1, body: { prefs: { orders: true } } }); await r.body?.cancel();

// ===================== cron =====================
r = await cron("bad"); ok("cron_bad_header_401", r.status === 401); await r.body?.cancel();
r = await handler(new Request(BASE + "/tg/cron", { method: "POST", body: "{}" })); ok("cron_no_header_401", r.status === 401); await r.body?.cancel();
r = await handler(new Request(BASE + "/tg/run", { method: "POST", headers: { "x-hisob-cron": "bad" }, body: JSON.stringify({ id: rowOf(555).id }) })); ok("run_bad_header_401", r.status === 401); await r.body?.cancel();
// orders were switched off and on again: the next run only remembers what is there (no message)
n1 = sent.length;
r = await cron(); d = await j(r);
ok("cron_fans_out", r.status === 200 && d.rows === 1 && d.started === 1, d);
ok("cron_rebaseline_silent", to(555, n1).length === 0 && rowOf(555).state.orders?.length === 1, to(555, n1));
ok("run_last_run", !!rowOf(555).last_run && rowOf(555).last_error === null, rowOf(555));

// a new order → one message, then silence
UZ[K1].orders.push({ id: 31882113, status: "CREATED", shopId: 7, scheme: "FBS", dateCreated: isoLocal(NOW), acceptUntil: isoLocal(NOW + 132 * 60000), price: 98000, orderItems: [{ productId: 101, productTitle: "Чехол MagSafe iPhone 15", skuCharValue: "Прозрачный", sellerSkuCode: "MS-CL", sellerPrice: 49000, amount: 2 }] });
n1 = sent.length;
await (await cron()).body?.cancel();
let got = to(555, n1);
ok("order_notified", got.length === 1 && got[0].includes("Новый заказ № 31882113") && got[0].includes("— 2 шт") && got[0].includes("98 000 сум") && got[0].includes("Магазин: Gadget House") && got[0].includes("осталось 2 ч 12 мин"), got);
n1 = sent.length; await (await cron()).body?.cancel();
ok("order_once", to(555, n1).length === 0, to(555, n1));

// deadlines: a packed order is reminded of at three hours and at one hour, a new one when its last hour begins; each once
{
  const pack = { id: 31882200, status: "PACKING", shopId: 7, scheme: "FBS", dateCreated: isoLocal(NOW), deliverUntil: isoLocal(NOW + 170 * 60000), price: 1, orderItems: [] as any[] };
  const fresh = UZ[K1].orders.find((o) => o.id === 31882113)!, keep = fresh.acceptUntil;
  UZ[K1].orders.push(pack);
  const run = async () => { const n = sent.length; await (await cron()).body?.cancel(); return to(555, n); };
  let m = await run(); ok("deadline_3h", m.length === 1 && m[0].includes("№ 31882200: сдать до") && m[0].includes("2 ч 50 мин"), m);
  ok("deadline_3h_once", (await run()).length === 0);
  pack.deliverUntil = isoLocal(NOW + 50 * 60000); fresh.acceptUntil = isoLocal(NOW + 40 * 60000);
  m = await run(); ok("deadline_1h", m.length === 1 && m[0].includes("№ 31882200: сдать до") && m[0].includes("№ 31882113: подтвердить до"), m);
  ok("deadline_1h_once", (await run()).length === 0);
  fresh.acceptUntil = keep; UZ[K1].orders.splice(UZ[K1].orders.indexOf(pack), 1);
}

// a product runs out → one message, then silence
UZ[K1].cards[7][0].skuList[1].quantityActive = 0;
n1 = sent.length; await (await cron()).body?.cancel();
got = to(555, n1);
ok("stock_out_notified", got.length === 1 && got[0].includes("Товар закончился") && got[0].includes("Чехол MagSafe iPhone 15 · Чёрный"), got);
n1 = sent.length; await (await cron()).body?.cancel();
ok("stock_out_once", to(555, n1).length === 0, to(555, n1));

// reviews: the first run did not send old bad reviews; two new reviews of 105, one bad → one message
ok("reviews_not_on_first_run", !sent.some((m) => m.text.includes("Плохой отзыв")));
REV["105"] = [...REV["105"], rv(14, 5, 0, "Супер"), rv(13, 2, 0, "Звук <плохой> & тихий")];
UZ[K1].cards[7][1].feedbackQuantity = 4;
const rc0 = reviewCalls;
n1 = sent.length; await (await cron()).body?.cancel();
got = to(555, n1);
ok("bad_review_notified", got.length === 1 && got[0].includes("Плохой отзыв · ★★☆☆☆") && got[0].includes("Наушники TWS Air") && got[0].includes("Звук &lt;плохой&gt; &amp; тихий") && got[0].includes("https://uzum.uz/ru/product/105") && !got[0].includes("Покупатель"), got);
ok("reviews_fetched_only_grown", reviewCalls - rc0 === 1, reviewCalls - rc0);
n1 = sent.length; await (await cron()).body?.cancel();
ok("bad_review_once", to(555, n1).length === 0 && reviewCalls - rc0 === 1, to(555, n1));
// a product with 150 reviews: the new bad one lands on the last page; an old-dated review arriving now is not «new»
REV["106"] = [...REV["106"], rv(1601, 1, 300, "Старый отзыв, опубликован только сейчас"), rv(1602, 2, 0, "Перестал заряжаться через месяц")];
UZ[K1].cards[7][2].feedbackQuantity = 152;
const pg0 = reviewPages.length;
n1 = sent.length; await (await cron()).body?.cancel();
got = to(555, n1);
ok("new_review_on_last_page", got.length === 1 && got[0].includes("Плохой отзыв · ★★☆☆☆") && got[0].includes("Пауэрбанк 10 000 мА·ч") && got[0].includes("Перестал заряжаться") && got[0].includes("uzum.uz/ru/product/106"), got);
ok("old_dated_review_not_new", !got.some((t) => t.includes("Старый отзыв")), got);
ok("review_pages_all_fetched", JSON.stringify(reviewPages.slice(pg0)) === JSON.stringify(["106:0", "106:1"]), reviewPages.slice(pg0));
ok("review_max_moved", rowOf(555).state.rvMax["106"] === NOW && rowOf(555).state.rv["106"] === 152, rowOf(555).state.rvMax);
n1 = sent.length; await (await cron()).body?.cancel();
ok("new_review_once", to(555, n1).length === 0, to(555, n1));

// a sale at a loss (Hisob purchase 260 000 for 1005 beats Uzum's) → one message, then silence
UZ[K1].fin.push({ id: 99991, orderId: 9998, productId: 105, sellerSkuCode: "TWS-A", shopId: 7, date: NOW - 600000, status: "PROCESSING", sellPrice: 249000, amount: 1, amountReturns: 0, cancelled: 0, commission: 37000, logisticDeliveryFee: 12000, sellerProfit: 200000, purchasePrice: 112000 });
UZ[K1].fin.push({ id: 99992, orderId: 9997, productId: 105, sellerSkuCode: "TWS-A", shopId: 7, date: NOW - 500000, status: "PROCESSING", sellPrice: 249000, amount: 1, amountReturns: 0, cancelled: 0, commission: 0, logisticDeliveryFee: 0, sellerProfit: 0, purchasePrice: 112000 });
n1 = sent.length; await (await cron()).body?.cancel();
got = to(555, n1);
ok("loss_notified", got.length === 1 && got[0].includes("Продажа в минус") && got[0].includes("−60 000 сум с продажи") && got[0].includes("закупка 260 000 сум"), got);
n1 = sent.length; await (await cron()).body?.cancel();
ok("loss_once", to(555, n1).length === 0, to(555, n1));

// warehouse: an invoice gets assembled (foreign SKUs left out), then paid storage starts
UZ[K1].returns[0].status = "ASSEMBLED";
n1 = sent.length; await (await cron()).body?.cancel();
got = to(555, n1);
ok("wh_assembled", got.length === 1 && got[0].includes("Возврат ждёт на складе Uzum") && got[0].includes("Возврат FBS · 2 шт") && got[0].includes("Чехол MagSafe iPhone 15 · Чёрный") && !got[0].includes("Чужой") && got[0].includes("Время вывоза: завтра в 14:10–15:10") && got[0].includes("потом платное хранение"), got);
ok("wh_foreign_ignored", !sent.some((m) => m.text.includes("Вывоз со склада") || m.text.includes("888888")));
n1 = sent.length; await (await cron()).body?.cancel();
ok("wh_once", to(555, n1).length === 0, to(555, n1));
UZ[K1].returns[0].paidStorage = { startDate: NOW - 3600000, status: "ACTIVE" };
n1 = sent.length; await (await cron()).body?.cancel();
got = to(555, n1);
ok("wh_paid", got.length === 1 && got[0].includes("Идёт платное хранение") && got[0].includes("Возврат FBS · 2 шт"), got);
n1 = sent.length; await (await cron()).body?.cancel();
ok("wh_paid_once", to(555, n1).length === 0, to(555, n1));

// acceptance discrepancies: told once when found and again with 7, 3 and 1 days left; losses when their number grows
{
  const start = NOW, run = async () => { n1 = sent.length; await (await cron()).body?.cancel(); return to(555, n1).filter((t) => t.includes("приёмке") || t.includes("Новые потери")); };
  const inv = (id: number, shopId: number, days: number, a: number, b: number, value = "ACCEPTED") => ({ id, invoiceNumber: id, shopId, dateAccepted: start - days * DAY, invoiceStatus: { value }, productForInvoiceDto: [{ skuForInvoiceDtoList: [{ quantityToStock: a, quantityAccepted: b }] }] });
  ok("claims_quiet_without_invoices", (await run()).length === 0);
  UZ[K1].invoices = [inv(9001, 7, 5, 50, 46), inv(9002, 7, 5, 20, 20), inv(9003, 9, 5, 9, 1), inv(9004, 7, 31, 9, 1), inv(9005, 8, 5, 9, 0, "CANCELED")];
  got = await run();
  ok("claims_new", got.length === 1 && got[0].includes("№ 9001: отправили 50, приняли 46. Оспорить можно ещё 25 дней") && !/900[2345]/.test(got[0]), got);
  ok("claims_once", (await run()).length === 0);
  UZ[K1].invoices = [inv(9001, 7, 24, 50, 46)]; got = await run(); ok("claims_week_left", got.length === 1 && got[0].includes("ещё 6 дней"), got);
  UZ[K1].invoices = [inv(9001, 7, 29.5, 50, 46)]; got = await run(); ok("claims_last_day", got.length === 1 && got[0].includes("Последний день"), got);
  const sku = UZ[K1].cards[7][0].skuList[0]; sku.quantityMissing = 4; got = await run(); ok("losses_new", got.length === 1 && got[0].includes("пропало ещё 4 шт"), got);
  ok("losses_once", (await run()).length === 0); sku.quantityMissing = 1; ok("losses_fewer_silent", (await run()).length === 0);
  UZ[K1].noInv = true; await run(); ok("claims_no_access_not_fatal", rowOf(555).last_error === null, rowOf(555).last_error);
  UZ[K1].noInv = false; UZ[K1].invoices = []; await run();
}

// ===================== morning =====================
const morningCount = () => sent.filter((m) => m.chat === 555 && m.text.includes("Доброе утро")).length;
NOW = Date.UTC(2026, 11, 5, 3, 55); // 08:55
await (await cron()).body?.cancel(); ok("morning_not_before_9", morningCount() === 0);
NOW = Date.UTC(2026, 11, 5, 4, 0); // 09:00
n1 = sent.length; await (await cron()).body?.cancel();
const morning = to(555, n1).find((t) => t.includes("Доброе утро")) || "";
ok("morning_sent", morningCount() === 1 && morning.includes("Вчера, 4 декабря") && morning.includes("Декабрь, 1–5"), to(555, n1));
NOW = Date.UTC(2026, 11, 5, 4, 29); await (await cron()).body?.cancel(); ok("morning_once_a_day", morningCount() === 1);
NOW = Date.UTC(2026, 11, 5, 4, 30); await (await cron()).body?.cancel(); ok("morning_not_after_0930", morningCount() === 1);
// the numbers equal the cabinet's (js/calc.js on the same data and the same Hisob purchase prices)
{
  const now = Date.UTC(2026, 11, 5, 4, 0), from = Math.min(C.monthStart(now), C.startOfDay(now) - 29 * DAY);
  const fin = clone(UZ[K1].fin.filter((x) => toMsT(x.date) >= from && toMsT(x.date) <= now)), pays = clone(UZ[K1].pays);
  const cards = [7, 8].flatMap((s) => clone(UZ[K1].cards[s]).map((c: any) => ({ ...c, _shopId: s })));
  resetOv(); C.purchaseOverrides.setMany(rowOf(555).purchase);
  const skus = C.normSkus(cards), idx = C.skuIndex(skus); C.attachSkus(fin, idx);
  const fidx = C.finIndex(fin), [yf, yt] = C.rangeOf({ key: "yesterday" }, now), [mf, mt] = C.rangeOf({ key: "mtd" }, now);
  const y = C.summary(fin, pays, yf, yt, fidx), m = C.summary(fin, pays, mf, mt, fidx);
  const lines = morning.split("\n"), iy = lines.findIndex((l) => l.includes("Вчера")), im = lines.findIndex((l) => l.includes("Декабрь, 1–5"));
  ok("morning_yesterday_eq_calc", lines[iy + 1] === `Заказы: ${fsC(y.orderCount)} · ${fsC(y.units)} шт` && lines[iy + 2] === `Выручка: ${fsC(y.revenue)} сум` && lines[iy + 3] === `Чистая прибыль: ${fsC(y.net)} сум`, { got: lines.slice(iy, iy + 4), want: [y.orderCount, y.units, y.revenue, y.net] });
  ok("morning_month_eq_calc", lines[im + 1] === `Заказы: ${fsC(m.orderCount)} · ${fsC(m.units)} шт` && lines[im + 2] === `Выручка: ${fsC(m.revenue)} сум` && lines[im + 3] === `Чистая прибыль: ${fsC(m.net)} сум`, { got: lines.slice(im, im + 4), want: [m.orderCount, m.units, m.revenue, m.net] });
  ok("morning_expenses_counted", m.expenses === 175000 && m.net === m.profit - 175000, m);
}
NOW = Date.UTC(2026, 11, 6, 4, 0); await (await cron()).body?.cancel(); ok("morning_next_day", morningCount() === 2);
r = await call("/tg/prefs", { token: K1, body: { prefs: { morning: false } } }); await r.body?.cancel();
NOW = Date.UTC(2026, 11, 7, 4, 0); await (await cron()).body?.cancel(); ok("morning_off", morningCount() === 2);
r = await call("/tg/prefs", { token: K1, body: { prefs: { morning: true } } }); await r.body?.cancel();

// ===================== commands, test, unlink =====================
n1 = sent.length;
r = await hook(555, "/svodka", SECRET); await r.body?.cancel();
ok("svodka", to(555, n1).length === 1 && to(555, n1)[0].includes("Сводка Hisob") && !to(555, n1)[0].includes("Доброе утро"), to(555, n1));
const stBefore = JSON.stringify(rowOf(555).state);
r = await call("/tg/test", { token: K1, body: {} }); d = await j(r);
ok("test_summary", r.status === 200 && d.ok === true && to(555, n1).length === 2, d);
ok("summary_keeps_state", JSON.stringify(rowOf(555).state) === stBefore);
n1 = sent.length;
r = await hook(555, "/help", SECRET); await r.body?.cancel();
r = await hook(555, "привет", SECRET); await r.body?.cancel();
r = await hook(4242, "/start", SECRET); await r.body?.cancel();
ok("help_texts", to(555, n1).length === 2 && to(555, n1)[0].includes("/svodka") && to(555, n1)[1].includes("только присылаю") && to(4242, n1)[0].includes("Подключения → Telegram"), [to(555, n1), to(4242, n1)]);
r = await handler(new Request(BASE + "/tg/webhook", { method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET }, body: "not json" }));
ok("webhook_garbage_200", r.status === 200); await r.body?.cancel();

// unlink from the cabinet
r = await call("/tg/link", { token: K3, body: {} }); const code3 = (await j(r)).code;
await (await hook(777, "/start " + code3, SECRET)).body?.cancel();
ok("k3_linked", !!rowOf(777));
n1 = sent.length;
r = await call("/tg/unlink", { token: K3, body: {} }); d = await j(r);
ok("unlink", r.status === 200 && d.ok === true && !rowOf(777) && to(777, n1).some((t) => t.includes("Hisob отключён, ключ удалён")), d);
r = await call("/tg/status", { token: K3 }); d = await j(r); ok("unlink_status", d.linked === false, d);
// /stop in Telegram
r = await call("/tg/link", { token: K3, body: {} }); const code4 = (await j(r)).code;
await (await hook(778, "/start " + code4, SECRET)).body?.cancel();
n1 = sent.length;
await (await hook(778, "/stop", SECRET)).body?.cancel();
ok("stop", !rowOf(778) && to(778, n1).some((t) => t.includes("ключ удалён")) && !DB.hisob_tg.some((x) => x.chat_id === 778), DB.hisob_tg.length);

// a ciphertext that does not decrypt (the encryption key changed): one message, then quiet; status shows the error
r = await call("/tg/link", { token: K3, body: {} }); const code5 = (await j(r)).code;
await (await hook(779, "/start " + code5, SECRET)).body?.cancel();
rowOf(779).enc_key = "v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAA";
n1 = sent.length; await (await cron()).body?.cancel(); await (await cron()).body?.cancel();
ok("bad_key_told_once", to(779, n1).filter((t) => t.includes("Не получается прочитать")).length === 1 && !!rowOf(779) && !!rowOf(779).state.badKey, to(779, n1));
r = await call("/tg/status", { token: K3 }); d = await j(r); ok("bad_key_status", d.linked === true && !!d.error, d);
// linking again repairs it
r = await call("/tg/link", { token: K3, body: {} }); await r.body?.cancel();
ok("relink_repairs", !rowOf(779).state.badKey && rowOf(779).enc_key.startsWith("v1.") && rowOf(779).chat_id === 779);

// Uzum stops accepting the key → the next run confirms it → message, row deleted
UZ[K1].dead = true;
n1 = sent.length; await (await cron()).body?.cancel();
ok("uzum_401_first_strike_kept", !!rowOf(555) && to(555, n1).length === 0 && !!rowOf(555).state.authFail && /Uzum не принял/.test(rowOf(555).last_error), rowOf(555) && rowOf(555).last_error);
UZ[K1].dead = false; NOW += 30 * 60000; await (await cron()).body?.cancel();
ok("uzum_recovered_clears_strike", !!rowOf(555) && !rowOf(555).state.authFail && rowOf(555).last_error === null);
UZ[K1].dead = true; await (await cron()).body?.cancel(); NOW += 30 * 60000;
n1 = sent.length; await (await cron()).body?.cancel();
ok("uzum_401_message", to(555, n1).some((t) => t.includes("Ключ Uzum больше не принимается")), to(555, n1));
ok("uzum_401_deleted", !rowOf(555));
// the person blocked the bot → row deleted (on the first message it tries to send)
blocked.add(779);
UZ[K3].orders.push({ id: 41000001, status: "CREATED", shopId: 8, price: 30000, orderItems: [{ productId: 201, productTitle: "Кружка", sellerSkuCode: "MUG", sellerPrice: 30000, amount: 1 }] });
await (await cron()).body?.cancel();
ok("tg_403_deleted", !rowOf(779), DB.hisob_tg.map((x) => x.chat_id));
// the summary's review check has a page budget (80): 10 products × 1000 reviews need 100 pages; 8 products fit,
// the line says so; a bad review on page 9 of a checked product is found
{
  const K4 = "uzum-key-four-DDDD", ds = seller();
  ds.cards = { 7: Array.from({ length: 10 }, (_, i) => ({ productId: 3001 + i, title: `Товар ${i + 1}`, rating: 4 + i / 10, feedbackQuantity: 1000, skuList: [{ skuId: 4001 + i, skuTitle: `Товар ${i + 1}`, quantityActive: 50, avgdsales: 0, price: 10000 }] })), 8: [] };
  Object.assign(ds, { orders: [], fin: [], pays: [], returns: [] });
  UZ[K4] = ds;
  for (let i = 0; i < 10; i++) REV[String(3001 + i)] = Array.from({ length: 1000 }, (_, k) => rv(50000 + i * 1000 + k, 5, 1 + ((k * 53) % 700), "Норм", k % 2 === 0));
  REV["3001"][950] = rv(59999, 2, 2, "Пришёл с царапиной");
  r = await call("/tg/link", { token: K4, body: {} }); const code6 = (await j(r)).code;
  const pb = reviewPages.length;
  n1 = sent.length;
  await (await hook(880, "/start " + code6, SECRET)).body?.cancel();
  const s4 = to(880, n1).find((t) => t.includes("Сводка Hisob")) || "";
  const asked = reviewPages.slice(pb);
  ok("review_budget_line", s4.includes("1 плохой отзыв за 30 дней без ответа (проверено 8 из 10 товаров с отзывами, остальные — в Hisob)"), s4);
  ok("review_budget_pages", asked.length === 80 && asked.includes("3001:9") && !asked.some((x) => x.startsWith("3009:") || x.startsWith("3010:")), [asked.length, asked.slice(-3)]);
  ok("review_budget_max_dates", Object.keys(rowOf(880).state.rvMax).length === 8 && !("3010" in rowOf(880).state.rvMax), rowOf(880).state.rvMax);
  r = await call("/tg/unlink", { token: K4, body: {} }); await r.body?.cancel();
  ok("k4_unlinked", !rowOf(880));
}
// a link never finished goes after a day
r = await call("/tg/link", { token: K2, body: {} }); await r.body?.cancel();
ok("pending_link_kept_for_now", DB.hisob_tg.length === 1 && DB.hisob_tg[0].chat_id === null);
NOW += 2 * DAY; await (await cron()).body?.cancel();
ok("stale_link_deleted", DB.hisob_tg.length === 0, DB.hisob_tg.map((x) => [x.chat_id, x.link_expires]));

// ===================== morning numbers = js/calc.js on random data =====================
function resetOv() { const all = C.purchaseOverrides.all(); C.purchaseOverrides.setMany(Object.fromEntries(Object.keys(all).map((k) => [k, null]))); }
function rnd(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }
function genData(seed: number, now: number) {
  const r = rnd(seed), int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const cards: any[] = [], skus: any[] = [];
  let sid = 5000 + seed * 100, pid = 900 + seed * 50;
  for (const shop of [7, 8]) for (let p = 0, np = int(2, 5); p < np; p++) {
    const productId = pid++, title = `Товар ${productId}`, n = int(1, 3), skuList: any[] = [];
    for (let k = 0; k < n; k++) {
      const skuId = sid++, v = n > 1 ? ["Белый", "Чёрный", "Синий"][k] : "";
      const s = { skuId, skuTitle: v || title, skuFullTitle: (title + " " + v).trim(), productTitle: title, sellerItemCode: r() < 0.6 ? `C-${skuId}` : null, article: null, barcode: r() < 0.5 ? Number("478" + skuId) : null,
        price: int(10, 300) * 1000, purchasePrice: r() < 0.3 ? int(5, 150) * 1000 : null, quantityActive: r() < 0.3 ? 0 : int(0, 30), quantityFbs: r() < 0.7 ? 0 : int(0, 5), quantitySold: int(0, 500), avgdsales: r() < 0.5 ? 0 : Math.round(r() * 40) / 10, archived: r() < 0.08 };
      skuList.push(s); skus.push({ s, productId, title, v, shop });
    }
    cards.push({ productId, title, rating: 4.5, feedbackQuantity: int(0, 20), skuList, _shopId: shop });
  }
  const fin: any[] = [];
  let oid = 10000 + seed * 1000;
  for (let i = 0, nf = int(80, 220); i < nf; i++) {
    const x = pick(skus), q = int(1, 3), status = pick(["TO_WITHDRAW", "TO_WITHDRAW", "TO_WITHDRAW", "PROCESSING", "CANCELED", "PARTIALLY_CANCELLED"]);
    const t = now - Math.floor(r() * 45 * DAY), canc = status === "PARTIALLY_CANCELLED" ? int(0, q - 1) : 0, net = q - canc, ret = status !== "CANCELED" && r() < 0.1 ? 1 : 0;
    const price = x.s.price * (r() < 0.2 ? 0.5 : 1), comm = Math.round(price * net * 0.2), logi = 5000 * net, fmt = pick(["ms", "ms", "iso", "s"]);
    const ident = pick(["code", "title", "char", "product", "unknown"]);
    const row: any = { id: ++oid * 10, orderId: r() < 0.1 ? oid - 1 : oid, productId: ident === "unknown" ? 77777 : x.productId, productTitle: x.title, skuTitle: ident === "title" ? x.s.skuFullTitle : x.title,
      skuCharValue: ident === "char" ? (x.v || null) : null, sellerSkuCode: ident === "code" ? x.s.sellerItemCode : null, shopId: x.shop,
      date: fmt === "ms" ? t : fmt === "s" ? Math.floor(t / 1000) : isoLocal(t), dateIssued: null, status, sellPrice: price, amount: q, amountReturns: ret, cancelled: canc,
      commission: comm, logisticDeliveryFee: logi, sellerProfit: r() < 0.15 ? null : price * net - comm - logi - ret * price, purchasePrice: r() < 0.3 ? null : r() < 0.1 ? 0 : int(5, 200) * 1000 };
    if (status === "CANCELED") Object.assign(row, { amount: 0, amountReturns: q, commission: 0, logisticDeliveryFee: 0, sellerProfit: 0, dateIssued: r() < 0.5 ? t + DAY : null });
    fin.push(row);
  }
  const pays: any[] = [];
  for (let i = 0, n = int(10, 40); i < n; i++) {
    const t = now - Math.floor(r() * 40 * DAY), row = pick(fin), kind = pick(["storage", "logi", "logiName", "ads"]);
    pays.push({ id: i + 1, dateService: r() < 0.8 ? isoLocal(t) : null, dateCreated: isoLocal(t), name: kind === "logiName" ? `Buyurtma № ${row.orderId} uchun logistika` : kind,
      source: kind.startsWith("logi") ? "Логистика" : "STORAGE", code: kind === "logi" ? "logistics-volume" : "", externalId: kind === "logi" ? String(row.id) : null,
      paymentPrice: int(1, 100) * 1000 * (r() < 0.1 ? -1 : 1), status: pick(["CONFIRMED", "CONFIRMED", "CONFIRMED", "CANCELED", "REFUNDED"]), type: r() < 0.15 ? "INCOME" : "OUTCOME" });
  }
  const ov: Record<string, number> = {};
  for (const x of skus) if (r() < 0.3) ov[x.s.skuId] = int(1, 100) * 1000;
  return { cards, fin, pays, ov };
}
const KEYS = ["orderCount", "units", "returns", "revenue", "commission", "logistics", "returnsValue", "payout", "purchase", "profit", "expenses", "net", "noPurchaseUnits"];
const NOWS = [Date.UTC(2026, 11, 4, 9, 10), Date.UTC(2026, 10, 30, 20, 0) /* 1 Dec 01:00 Tashkent: yesterday is last month */, Date.UTC(2026, 11, 31, 18, 59)];
let compared = 0;
for (let seed = 1; seed <= 12; seed++) {
  const now = NOWS[seed % NOWS.length];
  NOW = now;
  const g = genData(seed, now);
  const bot = __tg.crunch(clone(g.cards), clone(g.fin), clone(g.pays), clone(g.ov), now);
  resetOv(); C.purchaseOverrides.setMany(g.ov);
  const cards = clone(g.cards), fin = clone(g.fin), pays = clone(g.pays);
  const skus = C.normSkus(cards), idx = C.skuIndex(skus); C.attachSkus(fin, idx);
  const fidx = C.finIndex(fin), [yf, yt] = C.rangeOf({ key: "yesterday" }, now), [mf, mt] = C.rangeOf({ key: "mtd" }, now);
  const want: any = { yesterday: C.summary(fin, pays, yf, yt, fidx), month: C.summary(fin, pays, mf, mt, fidx) };
  const per = C.periods(fin, pays, now, fidx);
  ok(`calc_periods_same_${seed}`, per[1].v.net === want.yesterday.net && per[2].v.net === want.month.net);
  for (const p of ["yesterday", "month"]) {
    const diff = KEYS.filter((k) => (bot as any)[p][k] !== want[p][k]);
    ok(`morning_eq_calc_${seed}_${p}`, !diff.length, diff.map((k) => [k, (bot as any)[p][k], want[p][k]]));
    compared++;
  }
  const [f30, t30] = C.rangeOf({ key: "d30" }, now), st30 = C.perSku(fin, f30, t30), days30 = (t30 - f30) / DAY;
  const econ = skus.map((s: any) => ({ s, e: C.unitEconomics(s, st30.get(C.skuKey(s.skuId)), days30) })), low = econ.filter((x: any) => x.e.days !== null && x.e.days <= 7);
  const out = low.filter((x: any) => x.e.stock <= 0).sort((a: any, b: any) => b.e.perDay - a.e.perDay).map((x: any) => x.s.skuId), soon = low.filter((x: any) => x.e.stock > 0).sort((a: any, b: any) => a.e.days - b.e.days).map((x: any) => x.s.skuId);
  ok(`stock_eq_calc_${seed}`, JSON.stringify(bot.out.map((x: any) => x.s.skuId)) === JSON.stringify(out) && JSON.stringify(bot.soon.map((x: any) => x.s.skuId)) === JSON.stringify(soon), { bot: [bot.out.map((x: any) => x.s.skuId), bot.soon.map((x: any) => x.s.skuId)], calc: [out, soon] });
  // the pace and the days left themselves, exactly as unitEconomics() gives them
  const eOf = new Map<any, any>(econ.map((x: any) => [x.s.skuId, x.e])), pace = [...bot.out, ...bot.soon].map((x: any) => [x.perDay, x.days, eOf.get(x.s.skuId).perDay, eOf.get(x.s.skuId).days]);
  ok(`stock_pace_eq_calc_${seed}`, pace.length > 0 && pace.every(([a, b, c, d2]) => a === c && b === d2), pace.filter(([a, b, c, d2]) => a !== c || b !== d2));
  ok(`fs_eq_cabinet_${seed}`, __tg.fs(want.month.net) === fsC(want.month.net) && __tg.fs(-1234567.4) === fsC(-1234567.4) && __tg.fs(0.4) === "0");
}
ok("datasets_nontrivial", compared === 24);
resetOv();
localStorage.removeItem("hisob.purchase");

if (Deno.env.get("SHOW")) for (const m of sent) console.log(`--- to ${m.chat}\n${m.text}`); // SHOW=1 prints every message
console.log(JSON.stringify({ passed, failed: fails.length, fails }));
if (fails.length) Deno.exit(1);
