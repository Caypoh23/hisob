// Reviews of the shop's products. The Seller API has none, so they come from uzum.uz's public reviews through the
// Hisob proxy (only products of the key's own shops, without buyers' names). Kept in this browser for 6 hours.
// A review is read by simple word themes — size, quality, not as described… — so the seller sees what people
// praise and complain about, next to why things come back.
import { api } from './api.js?v=26';
import { cache } from './cache.js?v=26';

const TTL = 6 * 3600000, MAX_PAGES = 15, DAY = 86400000;
const mem = new Map(), pending = new Map();
let ckey = null;
export const state = { all: null }; // the shop-wide load: { done, total, running, t }

// A new key or shop starts from an empty memory (the browser cache is per key as well).
export function setKey(k) { if (k !== ckey) { mem.clear(); pending.clear(); ckey = k; state.all = null; } }
export const get = pid => mem.get(String(pid)) || null;
const changed = pid => dispatchEvent(new CustomEvent('hisob:reviews', { detail: { pid } }));

// All reviews of one product, newest first.
export function load(shopId, pid, { force = false } = {}) {
  pid = String(pid);
  const m = mem.get(pid);
  if (m && !force && Date.now() - m.t < TTL) return Promise.resolve(m);
  if (pending.has(pid)) return pending.get(pid);
  const key = ckey, job = (async () => {
    const c = !force && key ? await cache.get(`rv:${key}:${pid}`) : null;
    if (c && Array.isArray(c.list) && Date.now() - c.t < TTL) { if (key === ckey) { mem.set(pid, c); changed(pid); } return c; }
    const list = [];
    let more = true, page = 0;
    while (more && page < MAX_PAGES) { const r = await api.reviews(shopId, pid, page); list.push(...r.reviews); more = r.more; page++; }
    list.sort((a, b) => (b.date || 0) - (a.date || 0));
    const v = { t: Date.now(), list, partial: more };
    if (key === ckey) { mem.set(pid, v); if (key) cache.set(`rv:${key}:${pid}`, v); changed(pid); }
    return v;
  })().finally(() => pending.delete(pid));
  pending.set(pid, job);
  return job;
}

// Every product that has reviews, one after another, quietly. products: [{ shopId, productId, reviews }]
export async function loadAll(products, { force = false } = {}) {
  const list = products.filter(p => p.reviews > 0);
  if (state.all && state.all.running) return state.all.job;
  const st = state.all = { done: 0, total: list.length, running: true, failed: 0, t: null };
  st.job = (async () => {
    for (const p of list) {
      if (state.all !== st) return; // a new key or shop
      try { await load(p.shopId, p.productId, { force }); } catch { st.failed++; }
      st.done++;
    }
    st.running = false; st.t = Date.now(); changed(null);
  })();
  changed(null);
  return st.job;
}

// ---------- what reviews say ----------
// Word themes in Russian and Uzbek (Latin and Cyrillic). «ret» ties a theme to Uzum's return causes.
export const THEMES = [
  { key: 'size', name: 'Размер', re: /размер|маленьк|маловат|великоват|велик[аоий]?\b|не подош|не подход|тесн|жмёт|жмет|o['ʻ`’]?lcham|razmer|kichik|kattalik|katta keldi|ўлчам|кичик/i, ret: /размер/i },
  { key: 'quality', name: 'Качество и материал', re: /качеств|темне|потемн|ржав|облез|облуп|слеза|слезл|окисл|сломал|порвал|отвалил|хрупк|sifat|zang|qoray|o['ʻ`’]?chib|buzil|sindi|сифат|занг|қорай|синди/i },
  { key: 'mismatch', name: 'Не как в описании', re: /не тот|не соответ|не как на фото|отлича|другой цвет|другая модель|другой товар|rasmdag|boshqa|farq|mos emas|бошқа|фарқ|мос эмас/i, ret: /не тот|не соответ|описани/i },
  { key: 'defect', name: 'Брак и повреждения', re: /брак|дефект|царап|скол|повреж|бракован|криво|не по центру|nuqson|singan|chizil|buzuq|нуқсон|синган|чизил/i, ret: /брак|дефект|повреж/i },
  { key: 'delivery', name: 'Доставка и упаковка', re: /доставк|упаков|коробк|курьер|опозд|задерж|yetkaz|qadoq|kechik|етказ|қадоқ|кечик/i, ret: /не оказалось|доставк|упаков/i },
  { key: 'price', name: 'Цена', re: /цен[аеуы]\b|дорог|дешев|дёшев|за такую цену|стоит своих|narx|arzon|qimmat|нарх|арзон|қиммат/i },
  { key: 'look', name: 'Внешний вид', re: /красив|стильн|выглядит|дизайн|смотрится|chiroyli|zo['ʻ`’]?r|ajoyib|чиройли|зўр|ажойиб/i },
];
const words = r => [r.pros, r.cons, r.text].filter(Boolean).join(' \n ');
export const themesOf = r => THEMES.filter(t => t.re.test(words(r))).map(t => t.key);
export const isBad = r => r.rating !== null && r.rating <= 3;

// One product's reviews (or many), read: stars, last 30 days, bad ones without an answer, themes with examples.
export function analyze(list, now = Date.now()) {
  const dist = [0, 0, 0, 0, 0, 0];
  let n = 0, sum = 0, n30 = 0, sum30 = 0, nPrev = 0, sumPrev = 0;
  const th = Object.fromEntries(THEMES.map(t => [t.key, { ...t, bad: 0, good: 0, examples: [] }]));
  for (const r of list) {
    if (!(r.rating >= 1 && r.rating <= 5)) continue;
    dist[r.rating]++; n++; sum += r.rating;
    if (r.date >= now - 30 * DAY) { n30++; sum30 += r.rating; } else if (r.date >= now - 60 * DAY) { nPrev++; sumPrev += r.rating; }
    for (const k of themesOf(r)) { const t = th[k]; if (isBad(r)) { t.bad++; if (t.examples.length < 3) t.examples.push(r); } else t.good++; }
  }
  const bad = list.filter(isBad);
  return {
    n, avg: n ? sum / n : null, dist, n30, avg30: n30 ? sum30 / n30 : null, nPrev, avgPrev: nPrev ? sumPrev / nPrev : null,
    bad: bad.length, bad30: bad.filter(r => r.date >= now - 30 * DAY).length, noReply: bad.filter(r => !r.reply).length,
    noReply30: bad.filter(r => r.date >= now - 30 * DAY && !r.reply).length,
    themes: Object.values(th).filter(t => t.bad || t.good).sort((a, b) => b.bad - a.bad || b.good - a.good),
    latestBad: bad.slice(0, 20),
  };
}
// Which theme a return cause belongs to.
export const themeOfCause = cause => (THEMES.find(t => t.ret && t.ret.test(cause || '')) || {}).key || null;
