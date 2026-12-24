// Competitors on Uzum Market: what can be counted from two looks at the same public page. Used by the page «Конкуренты»
// and by the browser extension (extension/worker.js gets a copy at build time), so both show the same numbers.
// No DOM, no network here.
export const DAY = 86400000, HOUR = 3600000;
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---------------- history ----------------
// One look at a product: { t, pr — lowest seller price, o — orders (Uzum rounds them), r — rating, n — reviews,
// w — buyers this week as the page says, s: { skuId: [stock, price, scheme] } }.
export const stockOf = o => (o && o.s ? Object.values(o.s).reduce((a, x) => a + (num(x[0]) || 0), 0) : null);

// Adds a look. The same visit (90 s) is one look; within two hours only the first and the last are kept — the sum of the
// changes between them is the same unless goods were restocked in between; after two weeks one look a day is enough.
export function addLook(list, look) {
  const L = list.slice(), last = L[L.length - 1], prev = L[L.length - 2];
  if (last && look.t < last.t) return L;
  if (last && look.t - last.t < 90000) L[L.length - 1] = { ...last, ...look, w: look.w ?? last.w ?? null, t: last.t };
  else if (last && prev && look.t - prev.t < 2 * HOUR) L[L.length - 1] = look;
  else L.push(look);
  if (L.length < 60) return L;
  const old = look.t - 14 * DAY, day = new Set();
  return L.filter(o => { if (o.t >= old) return true; const d = Math.floor(o.t / DAY); if (day.has(d)) return false; day.add(d); return true; }).slice(-180);
}

// Units that left the shelf between two looks: a smaller stock of a variant is taken as sales, a bigger one as a restock
// (what was sold before the restock is not visible, so the result is «at least»).
export function between(a, b) {
  const r = { units: 0, revenue: 0, restock: 0, bySku: {} };
  if (!a || !b || !a.s || !b.s) return r;
  for (const id in b.s) {
    const x = a.s[id]; if (!x || num(x[0]) === null || num(b.s[id][0]) === null) continue;
    const d = x[0] - b.s[id][0];
    if (d > 0) { r.units += d; r.revenue += d * (x[1] || b.s[id][1] || 0); r.bySku[id] = d; }
    else if (d < 0) r.restock -= d;
  }
  return r;
}

// Sales over the last «days» days. source: 'stock' — counted from the stock (needs looks at least 12 hours apart),
// 'week' — only the page's «N человек купили на этой неделе», null — nothing to go by yet.
export function sales(looks, now = Date.now(), days = 7) {
  const L = (looks || []).filter(o => o.s), last = L[L.length - 1] || null, out = { source: null, units: 0, revenue: 0, restock: 0, bySku: {}, from: null, to: null, span: 0, perDay: null, perDayMoney: null, week: null, odd: false };
  if (!last) return out;
  const wk = (looks || []).filter(o => num(o.w) !== null && now - o.t < 7 * DAY).pop();
  if (wk) out.week = wk.w;
  // the look just before the window is where the count starts, unless it is too old to say anything about this week
  let i = L.findIndex(o => o.t >= now - days * DAY); if (i < 0) i = L.length - 1;
  if (i > 0 && now - L[i - 1].t <= 2 * days * DAY) i--;
  const W = L.slice(i);
  for (let k = 1; k < W.length; k++) {
    const d = between(W[k - 1], W[k]);
    out.units += d.units; out.revenue += d.revenue; out.restock += d.restock;
    for (const id in d.bySku) out.bySku[id] = (out.bySku[id] || 0) + d.bySku[id];
  }
  out.from = W[0].t; out.to = last.t; out.span = (last.t - W[0].t) / DAY;
  if (out.span >= 0.5) {
    out.source = 'stock'; out.perDay = out.units / out.span; out.perDayMoney = out.revenue / out.span;
    // far more left the shelf than the page's own weekly buyers can explain: probably goods taken off the warehouse
    if (out.week !== null && out.units > 20 && out.perDay > out.week) out.odd = true;
  } else if (out.week !== null) out.source = 'week';
  return out;
}

// How the price moved since «days» ago, on the variants present both times (a sold-out cheap variant is not a price rise).
export function priceMove(looks, now = Date.now(), days = 7) {
  const L = (looks || []).filter(o => o.s), b = L[L.length - 1]; if (!b || L.length < 2) return null;
  let i = L.findIndex(o => o.t >= now - days * DAY); if (i > 0) i--; if (i < 0) return null;
  const a = L[i]; if (a === b) return null;
  const ids = Object.keys(b.s).filter(id => a.s[id] && a.s[id][1] > 0 && b.s[id][1] > 0); if (!ids.length) return null;
  const from = Math.min(...ids.map(id => a.s[id][1])), to = Math.min(...ids.map(id => b.s[id][1]));
  return from === to ? null : { from, to, pct: (to - from) / from * 100, since: a.t };
}

// Orders of a whole shop: the shop page shows the exact number, so the difference is exact too.
export function shopOrders(looks, now = Date.now(), days = 7) {
  const L = (looks || []).filter(o => num(o.o) !== null), last = L[L.length - 1]; if (!last || L.length < 2) return null;
  let i = L.findIndex(o => o.t >= now - days * DAY); if (i < 0) return null; if (i > 0 && now - L[i - 1].t <= 2 * days * DAY) i--;
  const a = L[i], span = (last.t - a.t) / DAY; if (span <= 0) return null;
  return { orders: Math.max(0, last.o - a.o), span, from: a.t, to: last.t, perDay: span >= 0.5 ? Math.max(0, last.o - a.o) / span : null };
}

// ---------------- search results ----------------
// A day of a query: { d, t, total, items: { place: [productId, price, reviews, rating, ad] } } — places from 1.
export const placesOf = (day, id) => (day ? Object.keys(day.items).map(Number).filter(p => String(day.items[p][0]) === String(id)).sort((a, b) => a - b) : []);
export function placeMove(days, id) {
  const now = placesOf(days[days.length - 1], id)[0] ?? null, prev = days.length > 1 ? placesOf(days[days.length - 2], id)[0] ?? null : null;
  return { now, prev, move: now !== null && prev !== null ? prev - now : null };
}
export function listStats(day) {
  const it = Object.values(day.items), pr = it.map(x => x[1]).filter(x => x > 0).sort((a, b) => a - b), n = pr.length;
  return { shown: it.length, ads: it.filter(x => x[4]).length, min: n ? pr[0] : null, max: n ? pr[n - 1] : null, median: n ? (n % 2 ? pr[(n - 1) / 2] : (pr[n / 2 - 1] + pr[n / 2]) / 2) : null };
}

// ---------------- the page's words ----------------
// «272 человека купили на этой неделе» · «Bu haftada 272 kishi sotib oldi» → 272
export function weekBuyers(text) {
  const s = String(text || '').replace(/[\u00a0\u202f]/g, ' ');
  if (!/недел|hafta/i.test(s)) return null;
  const m = s.match(/(\d[\d ]*(?:[.,]\d+)?)\s*(тыс|ming)?\.?\s*\+?\s*(?:человек|покупател|kishi|xaridor)/i); if (!m) return null;
  const v = m[2] ? parseFloat(m[1].replace(/ /g, '').replace(',', '.')) * 1000 : parseInt(m[1].replace(/ /g, ''), 10);
  return Number.isFinite(v) ? Math.round(v) : null;
}
