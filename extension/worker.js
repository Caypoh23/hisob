// Keeps the history in this browser (chrome.storage.local). Nothing is sent anywhere: the extension has no server and no
// right to make requests; Hisob reads the history through bridge.js when its page is open.
import { addLook, weekBuyers, DAY } from './marketcalc.js';
const HOME = 'https://caypoh23.github.io/hisob/app.html#market';
const KEEP = { p: 400, q: 60, s: 100, days: 30, places: 240 };
const db = chrome.storage.local;
const num = (v, max = 1e12) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
const uz = u => (/^https:\/\/uzum\.uz\//.test(u) ? str(u, 400) : '');
const pic = u => (/^https:\/\/([a-z0-9-]+\.)?uzum\.uz\//.test(u) ? str(u, 300) : '');
const get = async k => (await db.get(k))[k];
const all = async pre => Object.entries(await db.get(null)).filter(([k]) => k.startsWith(pre));

async function saveProduct(o, t) {
  const id = num(o.id); if (!id) return null;
  const s = {}, names = {}; let any = false;
  for (const x of (Array.isArray(o.skus) ? o.skus : []).slice(0, 300)) { if (!num(x.id)) continue; any = true; s[x.id] = [num(x.stock), num(x.price), str(x.type, 8)]; names[x.id] = str(x.name, 80); }
  if (!any) return null;
  const inStock = Object.values(s).filter(x => x[0] > 0 && x[1] > 0), priced = (inStock.length ? inStock : Object.values(s)).map(x => x[1]).filter(x => x > 0);
  const k = 'p:' + id, old = (await get(k)) || { id, looks: [], tracked: false, first: t };
  const p = { ...old, title: str(o.title) || old.title, url: uz(o.url) || old.url, img: pic(o.img) || old.img || '', shop: o.shop && num(o.shop.id) ? { id: o.shop.id, title: str(o.shop.title, 80), slug: str(o.shop.slug, 80), rating: num(o.shop.rating) } : old.shop, cat: o.cat && num(o.cat.id) ? { id: o.cat.id, title: str(o.cat.title, 80) } : old.cat, names: { ...old.names, ...names } };
  p.looks = addLook(old.looks, { t, pr: priced.length ? Math.min(...priced) : null, o: num(o.orders), r: num(o.rating, 5), n: num(o.reviews), w: weekBuyers(str(o.week)), s }); p.t = t;
  await db.set({ [k]: p }); await trim('p:', KEEP.p, x => !x.tracked); return p;
}
async function saveShop(o, t) {
  const id = num(o.id); if (!id || num(o.orders) === null) return null;
  const k = 's:' + id, old = (await get(k)) || { id, looks: [], tracked: false, first: t };
  const s = { ...old, title: str(o.title, 80) || old.title, slug: str(o.slug, 80), url: uz(o.url) || old.url, t };
  s.looks = addLook(old.looks, { t, o: num(o.orders), n: num(o.reviews), r: num(o.rating, 5), g: num(o.goods) ?? ((old.looks[old.looks.length - 1] || {}).g ?? null) });
  await db.set({ [k]: s }); await trim('s:', KEEP.s, x => !x.tracked); return s;
}
async function saveList(o, t) {
  const key = str(o.key, 120); if (!key || !['search', 'category'].includes(o.type) || !Array.isArray(o.items)) return null;
  const k = `q:${o.type}:${key}`, old = (await get(k)) || { type: o.type, key, days: [], goods: {}, first: t };
  const d = Math.floor((t + 5 * 3600000) / DAY), q = { ...old, title: str(o.title, 120) || old.title, url: uz(o.url) || old.url, t };
  let day = q.days[q.days.length - 1]; if (!day || day.d !== d) q.days = [...q.days, day = { d, t, total: null, items: {} }].slice(-KEEP.days);
  // the first page opened anew in a day starts the day's list again: results from the morning and the evening are not mixed
  if ((num(o.offset) || 0) === 0) day.items = {};
  day.t = t; day.total = num(o.total) ?? day.total;
  o.items.slice(0, KEEP.places).forEach((x, i) => { const place = (num(o.offset) || 0) + i + 1; if (place > KEEP.places || !num(x.id)) return; day.items[place] = [x.id, num(x.price), num(x.reviews), num(x.rating, 5), x.ad ? 1 : 0]; q.goods[x.id] = [str(x.title, 120), pic(x.img)]; });
  const used = new Set(q.days.flatMap(x => Object.values(x.items).map(i => String(i[0])))); for (const id of Object.keys(q.goods)) if (!used.has(id)) delete q.goods[id];
  await db.set({ [k]: q }); await trim('q:', KEEP.q, () => true); return q;
}
async function trim(pre, max, may) {
  const rows = (await all(pre)).filter(([, v]) => may(v)); if (rows.length <= max) return;
  await db.remove(rows.sort((a, b) => a[1].t - b[1].t).slice(0, rows.length - max).map(([k]) => k));
}

const CMDS = {
  async look({ look }) {
    if (!look || typeof look !== 'object') return null;
    const t = Date.now(), v = look.kind === 'product' ? await saveProduct(look, t) : look.kind === 'shop' ? await saveShop(look, t) : look.kind === 'list' ? await saveList(look, t) : null;
    return v && { kind: look.kind, value: v, ...(await env()) };
  },
  async all() {
    const o = { products: [], shops: [], queries: [] };
    for (const [k, v] of Object.entries(await db.get(null))) { if (k.startsWith('p:')) o.products.push(v.tracked ? v : { ...v, looks: v.looks.slice(-3) }); else if (k.startsWith('s:')) o.shops.push(v); else if (k.startsWith('q:')) o.queries.push(v); }
    return o;
  },
  // a product can be followed from the search results too, before its page was ever opened
  async track({ kind, id, on, from }) {
    const k = (kind === 'shop' ? 's:' : 'p:') + num(id); let v = await get(k);
    if (!v && kind !== 'shop' && on && from && num(id)) v = { id, looks: [], first: Date.now(), t: Date.now(), names: {}, title: str(from.title), img: pic(from.img), url: `https://uzum.uz/ru/product/-${id}` };
    if (!v) return null; v.tracked = !!on; if (on) v.since = Date.now(); await db.set({ [k]: v }); return v;
  },
  async forget({ key }) { if (/^[psq]:/.test(key)) await db.remove(str(key, 160)); return true; },
  async clear() { await db.remove((await Promise.all(['p:', 's:', 'q:'].map(all))).flat().map(([k]) => k)); return true; },
  async mine({ ids, home }) { await db.set({ mine: (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite).slice(0, 5000), ...(home ? { home: str(home, 200) } : {}) }); return true; },
  async env() { return env(); },
  async folded({ on }) { await db.set({ folded: !!on }); return true; },
};
async function env() {
  const e = await db.get(['mine', 'home', 'folded']), tr = (await all('p:')).filter(([, v]) => v.tracked).map(([, v]) => v.id);
  return { mine: e.mine || [], home: e.home || HOME, folded: !!e.folded, tracked: tr };
}

// one at a time: two pages read at once must not overwrite each other's history
let line = Promise.resolve();
const FROM_UZUM = ['look', 'track', 'env', 'folded'];
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !m || !Object.hasOwn(CMDS, m.cmd)) return false;
  if (/^https:\/\/uzum\.uz\//.test(sender.url || '') && !FROM_UZUM.includes(m.cmd)) return false;
  line = line.then(() => CMDS[m.cmd](m.args || {})).then(v => reply({ ok: true, v }), e => reply({ ok: false, error: String((e && e.message) || e) }));
  return true;
});
chrome.action.onClicked.addListener(async () => chrome.tabs.create({ url: (await get('home')) || HOME }));
