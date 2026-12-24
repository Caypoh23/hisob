// «Реклама»: what the shop's own data says about the ads. No requests here, only counting.
//  tail()   — money for shows already made that Uzum will still take this month
//  lift()   — orders with ads against orders without them: what the ads really add
//  hours()  — when buyers order, by hour and by day of the week
import { S } from './app.js?v=61';
import { adsReport, skusOf } from './ads.js?v=61';
import * as C from './calc.js?v=61';

const DAY = C.DAY, HOUR = 36e5, TZ = 5 * HOUR; // Tashkent has no daylight saving time
const nowT = () => S.now || Date.now(), day0 = t => C.startOfDay(t);
const memo = new Map();
const once = (name, f) => { const k = `${S.drv}|${S.fin.length}|${S.payments.length}|${S.skus.length}|${Math.floor(nowT() / HOUR)}`, m = memo.get(name); if (m && m.k === k) return m.v; const v = f(); memo.set(name, { k, v }); return v; };
const history = () => adsReport(S.loadedFrom || nowT() - 120 * DAY, nowT() + 1);

// Uzum charges when the buyer gets the goods, so part of the money for today's shows comes later. How much usually came
// in the same number of days that is left of this month: the average over four weeks of the past.
export function tail(left, now = nowT()) {
  return once(`tail${Math.ceil(left)}`, () => {
    const list = history().charges.filter(c => c.cost > 0 && c.day), from = (S.loadedFrom || now) + 14 * DAY, h = Math.max(1, left); let sum = 0, n = 0;
    for (let k = Math.ceil(h); k < h + 28; k++) { const d = now - k * DAY; if (d < from) break; sum += list.reduce((s, c) => s + (c.day <= d && c.t > d && c.t <= d + h * DAY ? c.cost : 0), 0); n++; }
    return n >= 7 ? sum / n : 0;
  });
}

// ---------------- the real use of ads ----------------
export const TEST = 10; // days without ads: enough to compare
const MIN_ON = 14, GAP = 10, LAG = 5, SILENT = 14;
// Days of a window; a week and more without orders where orders are usual means the product was not in stock.
function sold(orders, a, b) {
  const all = []; for (let d = a; d < b; d += DAY) all.push(d);
  const n = all.reduce((s, d) => s + (orders.get(d) || 0), 0); if (!n) return [];
  const rate = n / all.length, out = []; let run = [];
  const flush = () => { if (!(run.length >= 7 && run.length * rate > 5)) out.push(...run); run = []; };
  for (const d of all) { if (orders.get(d)) { flush(); out.push(d); } else run.push(d); }
  flush(); return out;
}
// Orders a day with ads and without them. z says how far the difference is from chance: below 2 it proves nothing (chance
// alone passes it in 3–5 cases of a hundred). The season has an error of its own, it comes from a count of orders too.
export function compare(a, na, b, nb, qa = 0, qb = 0) {
  const known = qa >= 20 && qb >= 20, season = known ? Math.min(2, Math.max(0.5, qa / na / (qb / nb))) : 1, withAds = a / na, without = b / nb * season;
  const err = Math.sqrt(a / na ** 2 + without ** 2 * (1 / Math.max(b, 1) + (known ? 1 / qa + 1 / qb : 0)));
  return { withAds, without, extra: withAds - without, z: err ? (withAds - without) / err : 0 };
}
export function lift(stops = () => []) {
  const now = nowT(), H = history(), end = day0(now) - LAG * DAY, start = day0((S.loadedFrom || now - 120 * DAY) + DAY), by = new Map(), seen = new Set();
  for (const it of S.fin) {
    if (it.status === 'CANCELED') continue; const t = C.toMs(it.date ?? it.dateIssued); if (t === null) continue;
    const pid = String(it.productId ?? (it._sku && it._sku.productId)), d = day0(t), key = `${pid}|${it.orderId ?? it.id}`; if (seen.has(key)) continue; seen.add(key);
    if (!by.has(pid)) by.set(pid, new Map()); const m = by.get(pid); m.set(d, (m.get(d) || 0) + 1);
  }
  const ads = new Map(); for (const c of H.charges) if (c.productId && c.cost > 0 && c.day) { const k = String(c.productId); if (!ads.has(k)) ads.set(k, []); ads.get(k).push(c); }
  // the rest of the shop shows the season: products that had no ads at all
  const quiet = new Map(); for (const [pid, m] of by) if (!ads.has(pid)) for (const [d, n] of m) quiet.set(d, (quiet.get(d) || 0) + n);
  const sum = (m, days) => days.reduce((s, d) => s + (m.get(d) || 0), 0), out = [];
  for (const [pid, list] of ads) {
    const orders = by.get(pid); if (!orders || !skusOf(pid).length) continue;
    const g = H.products.find(x => String(x.productId) === pid), shows = [...new Set(list.map(c => day0(c.day)))].sort((a, b) => a - b), usual = shows.length > 1 ? (shows[shows.length - 1] - shows[0]) / DAY / (shows.length - 1) : 1;
    const segs = []; for (const d of shows) { const s = segs[segs.length - 1]; if (s && (d - s[1]) / DAY <= Math.max(GAP, usual * 4)) s[1] = d; else segs.push([d, d]); }
    const last = segs[segs.length - 1], off = stops(pid).filter(t => t >= last[1] - DAY).pop(), first = Math.max(start, Math.min(...orders.keys())), wins = [[first, segs[0][0]]];
    segs.forEach((s, i) => { if (i) wins.push([segs[i - 1][1] + 2 * DAY, s[0]]); });
    if (off) wins.push([day0(off) + DAY, day0(now)]); else if (now - last[1] > SILENT * DAY) wins.push([last[1] + 2 * DAY, day0(now)]); else last[1] = Math.max(last[1], end - DAY);
    const no = wins.filter(([a, b]) => b - a >= 5 * DAY).flatMap(([a, b]) => sold(orders, a, b)), yes = segs.flatMap(([a, b]) => sold(orders, Math.max(a, start), Math.min(b + DAY, end)));
    const r = { pid, sku: skusOf(pid)[0], title: g ? g.title : pid, on: yes.length, off: no.length, stopped: !!off || now - last[1] > SILENT * DAY };
    if (yes.length < MIN_ON || no.length < TEST) { out.push({ ...r, kind: 'none' }); continue; }
    const a = sum(orders, yes), b = sum(orders, no), qa = sum(quiet, yes), qb = sum(quiet, no), { withAds, without, extra, z } = compare(a, yes.length, b, no.length, qa, qb);
    const set = new Set(yes), paid = list.filter(c => set.has(day0(c.day)));
    const claimed = new Set(paid.map(c => c.orderId || c)).size / yes.length, cost = paid.reduce((s, c) => s + c.cost, 0) / yes.length;
    const unit = g && g.before !== null && g.before !== undefined ? g.before : null, gain = unit === null ? null : extra * unit - cost;
    out.push({ ...r, withAds, without, extra, claimed, cost, gain, kind: z < 2 ? (z < -2 ? 'zero' : 'unsure') : gain === null ? 'plus' : gain > 0 ? 'good' : 'dear' });
  }
  return out;
}

// ---------------- when buyers order ----------------
export const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'], WEEKS = 8, NEED = 150;
// index 1 is an average hour. Few orders do not fill 168 hours, so the hour and the day are counted apart and multiplied.
export function hours() {
  return once('hours', () => {
    const now = nowT(), to = day0(now), from = Math.max(to - WEEKS * 7 * DAY, day0((S.loadedFrom || 0) + DAY)), H = Array(24).fill(0), W = Array(7).fill(0), nW = Array(7).fill(0), seen = new Set();
    for (const it of S.fin) { const t = C.toMs(it.date ?? it.dateIssued), k = it.orderId ?? it.id; if (t === null || t < from || t >= to || seen.has(k)) continue; seen.add(k); const x = new Date(t + TZ); H[x.getUTCHours()]++; W[(x.getUTCDay() + 6) % 7]++; }
    for (let d = from; d < to; d += DAY) nW[(new Date(d + TZ).getUTCDay() + 6) % 7]++;
    const n = seen.size; if (n < NEED || nW.some(v => v < 2)) return { n, ok: false, why: 'few' };
    if (Math.max(...H) > n / 2) return { n, ok: false, why: 'time' }; // all orders in one hour: Uzum gives the day only
    const h = H.map((_, i) => (H[(i + 23) % 24] + H[i] + H[(i + 1) % 24]) / 3 / (n / 24)), w = W.map((v, i) => v / nW[i]), mw = w.reduce((a, b) => a + b, 0) / 7, idx = w.map(v => h.map(x => x * v / mw));
    const raw = idx.flat().map(v => (v >= 1.3 ? '+' : v <= 0.6 ? '-' : '0'));
    for (let i = 0; i < 168;) { let j = i; while (j < 168 && raw[j] === raw[i]) j++; if (j - i < 3 && raw[i] !== '0') raw.fill('0', i, j); i = j; } // a change for an hour or two is not worth it
    return { n, ok: true, idx, plan: raw.join('') };
  });
}
