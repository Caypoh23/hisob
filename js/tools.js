// Инструменты помощника. Модель просит данные — браузер считает их по загруженным данным Uzum теми же функциями,
// что и страницы кабинета. Поэтому цифры в ответе совпадают с кабинетом, а таблицы в чате строит код, не модель.
import { S, ensureFrom, rangeLabel } from './app.js?v=71';
import { ownCosts, adMonth, stockRows, lowStock, orderOf, supply } from './money.js?v=71';
import * as C from './calc.js?v=71';
import * as RV from './reviews.js?v=71';
import * as ADS from './ads.js?v=71';
import { fs } from './ui.js?v=71';

const DAY = C.DAY;
// «Остатки» in numbers: money in goods, slow goods, the nearest orders to the supplier.
function stockPlan() {
  const { st, orders, held } = stockRows(), sum = l => l.reduce((a, h) => a + (h.value || 0), 0), slow = held.filter(h => h.slow);
  return { денег_в_остатках: r0(sum(held)), если_продать_весь_остаток: sellOut(S.skus), без_закупки_позиций: held.filter(h => h.value === null).length, в_неликвиде: r0(sum(slow)), неликвид_позиций: slow.length, неликвид_совсем_без_продаж_30_дней: { позиций: slow.filter(h => !h.units).length, заморожено: r0(sum(slow.filter(h => !h.units))), какие: slow.filter(h => !h.units).slice(0, 15).map(h => `${pname(h.sku)} — ${h.stock} шт`) }, ...(slow.length > 12 ? { неликвид_показано: 12 } : {}), неликвид: slow.sort((a, b) => (b.value || 0) - (a.value || 0)).slice(0, 12).map(h => ({ товар: pname(h.sku), остаток_шт: h.stock, заморожено: r0(h.value), продано_за_30_дней: h.units, хватит_дней: h.e && h.e.days !== null && h.e.days !== undefined ? Math.round(h.e.days) : null })),
    срок_поставки_дней: st.lead, срок_указал_продавец: st.own, пора_заказать_сейчас: (l => ({ позиций: l.length, шт: l.reduce((a, o) => a + (o.qty || 0), 0), сумма: r0(l.reduce((a, o) => a + (o.cost || 0), 0)) }))(orders.filter(o => o.due)), ...(orders.length > 10 ? { заказать_всего_позиций: orders.length, показано: 10 } : {}), заказать: orders.slice().sort((a, b) => a.date - b.date).slice(0, 10).map(o => ({ товар: pname(o.sku), дата: ymd(o.date), пора: o.due, сколько_шт: o.qty, сумма: r0(o.cost) })) };
}
const r0 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v));
const r1 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const change = (a, b) => (b ? r1((a - b) / Math.abs(b) * 100) : null);
const pct = (a, b) => { const v = change(a, b); return v === null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v)).replace('.', ',')}%`; };
const ymd = t => new Date(t + 5 * 3600000).toISOString().slice(0, 10);
const dayMs = s => { const t = Date.parse(s + 'T00:00:00+05:00'); return Number.isFinite(t) ? t : null; };

// ---------- период ----------
// «d30», «mtd», «screen», «2026-11», «2026-11-03», «2026-11-01..2026-11-15»
export function parsePeriod(p) {
  const now = Date.now(), v = String(p || 'screen').trim().toLowerCase();
  let r = null, m;
  if (v === 'screen' || v === 'экран') r = S.range;
  else if (C.RANGES[v]) r = { key: v };
  else if ((m = v.match(/^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|—|–|\s|по)\s*(\d{4}-\d{2}-\d{2})$/))) r = { key: 'custom', from: dayMs(m[1]), to: dayMs(m[2]) };
  else if ((m = v.match(/^(\d{4}-\d{2}-\d{2})$/))) r = { key: 'custom', from: dayMs(m[1]), to: dayMs(m[1]) };
  else if ((m = v.match(/^(\d{4})-(\d{2})$/))) { const f = dayMs(`${m[1]}-${m[2]}-01`); r = f === null ? null : { key: 'custom', from: f, to: C.monthStart(f, 1) - DAY }; }
  if (!r || (r.key === 'custom' && (r.from === null || r.to === null || r.from > r.to))) return { error: `Не понял период «${p}». Примеры: d30, mtd, last, 2026-11, 2026-11-01..2026-11-15` };
  const [f, t] = C.rangeOf(r, now);
  if (f > now) return { error: 'Период ещё не начался' };
  if (f < C.startOfDay(now) - 366 * DAY) return { error: 'Hisob смотрит данные не старше года' };
  const [pf, pt] = C.prevRange(r, now);
  return { r, f, t, pf, pt, label: rangeLabel(r), с: ymd(f), по: ymd(t - 1) };
}
async function period(p) {
  const P = parsePeriod(p);
  if (!P.error && S.loadedFrom && P.f < S.loadedFrom) await ensureFrom(P.f);
  if (!P.error) P.prevOk = !!S.loadedFrom && P.pf >= S.loadedFrom;
  return P;
}
// A question about a past month is often followed by advice. The model takes the past for the present, so next to the past
// figures the cabinet puts the last 30 days of the same product and says itself whether the problem is still there.
const isOver = P => P.t < C.startOfDay(Date.now()) - DAY;
let nowCache = { src: null, day: null, m: null };
function nowOf(pid) {
  const day = C.startOfDay(Date.now());
  if (nowCache.src !== S.fin || nowCache.day !== day) {
    const [f, t] = C.rangeOf({ key: 'd30' }), m = new Map();
    for (const r of C.perSku(S.fin, f, t).values()) { const k = pidOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    nowCache = { src: S.fin, day, m, ads: new Map(ADS.adsReport(f, t).products.filter(g => g.productId).map(g => [String(g.productId), g])) };
  }
  const t = addUp(nowCache.m.get(String(pid)) || []), g = nowCache.ads.get(String(pid));
  if (!t.units) return { продано_шт: 0, вывод: 'за последние 30 дней не продавался' };
  const one = t.profit / t.units, after = g && Number.isFinite(g.after) ? g.after : null, bad = one <= 0 || (after !== null && after <= 0);
  return { продано_шт: t.units, средняя_цена_продажи: r0(t.revenue / t.units), прибыль_с_одной_продажи: r0(one), ...(after !== null ? { с_рекламной_продажи_остаётся: r0(after) } : {}),
    вывод: t.noPurchase ? 'нет закупки — прибыль не посчитать' : bad ? 'проблема осталась' : 'сейчас в плюсе: прошлую проблему решать не нужно' };
}
const pinfo = P => ({ период: P.label, с: P.с, по: P.по, ...(isOver(P) ? { период_уже_закончился: 'это прошлое. Советы — только по полю сейчас_за_30_дней; если там «сейчас в плюсе», скажи, что проблема прошла, и не советуй её решать' } : {}) });

// ---------- поиск товаров (русский, узбекский, латиница, опечатки) ----------
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'k', ғ: 'g', ҳ: 'x' };
export function latin(s) {
  return String(s || '').toLowerCase().replace(/[ʻʼ'`’]/g, '').replace(/[а-яёўқғҳ]/g, ch => CYR[ch] ?? ch)
    // «sh» and «ch» wait under placeholders while «h» and «c» change (not digits: «18» must stay «18»)
    .replace(/sh/g, '\u0001').replace(/ch/g, '\u0002').replace(/zh/g, 'j').replace(/kh|h/g, 'x').replace(/q/g, 'k').replace(/w/g, 'v').replace(/ts/g, 's').replace(/c/g, 'k').replace(/y/g, 'i')
    .replace(/\u0001/g, 'sh').replace(/\u0002/g, 'ch').replace(/([a-z])\1+/g, '$1');
}
const tokens = s => latin(s).split(/[^a-z0-9]+/).filter(t => t.length >= 2 || /\d/.test(t));
// слова вопроса, которые ничего не говорят о товаре
const STOP = new Set(['skolko', 'prodano', 'prodal', 'prodali', 'prodaji', 'prodaj', 'prodaja', 'za', 'dnei', 'den', 'dni', 'nedelu', 'mesias', 'tovar', 'tovari', 'tovarov', 'tovara', 'po', 'kak', 'chto', 'moi', 'moix', 'moei', 'moego', 'na', 'ne', 'eto', 'pochemu', 'kakoi', 'kakie', 'kakaia', 'ostatok', 'ostatki', 'sena', 'senu', 'pribil', 'marja', 'viruchka', 'u', 'menia', 'mne', 'iz', 'dlia', 'ili', 'i', 'a', 'v', 'vo', 's', 'so', 'pro', 'est', 'li', 'esli', 'vse', 'vsex', 'eshe', 'uje', 'kogda', 'gde', 'skoro', 'zakonchitsia', 'vozvrati', 'vozvratov', 'sravni', 'pokaji', 'tablisu', 'tablisa', 'segodnia', 'vchera', 'mesiac', 'proshli', 'proshlom', 'etot', 'etom', 'kakoe', 'nado', 'mojno', 'shtuk', 'sht', 'sum', 'qancha', 'sotildi', 'nechta', 'mahsulot', 'tovarlar', 'narx', 'narxi', 'foyda', 'bu', 'qaysi', 'kaisi', 'kancha', 'nima', 'uchun', 'oy', 'kun', 'kunda', 'bugun', 'kecha', 'haftada', 'xaftada']);
const prefixLen = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
const grams = s => { const g = new Set(); const x = ` ${s} `; for (let i = 0; i < x.length - 2; i++) g.add(x.slice(i, i + 3)); return g; };
const tri = (a, b) => { const A = grams(a), B = grams(b); let n = 0; for (const g of A) if (B.has(g)) n++; return n / Math.max(A.size, B.size); };
function wordScore(q, d) {
  if (q === d) return 3;
  if (q.length >= 3 && d.startsWith(q)) return 2.5;
  const p = prefixLen(q, d);
  if (p >= 4 && p >= Math.min(q.length, d.length) - 3) return 2; // «зарядку» ~ «зарядка», «наушников» ~ «наушники»
  if (q.length >= 4 && d.includes(q)) return 1.5;
  if (q.length >= 4 && d.length >= 4 && tri(q, d) >= 0.45) return 1.2; // опечатка
  return 0;
}
let docsCache = { src: null, docs: [] };
function docs() {
  if (docsCache.src === S.skus) return docsCache.docs;
  const d = S.skus.map(s => ({ s, words: [...new Set(tokens([s.title, s.variant, s.skuFullTitle, s.skuTitle].join(' ')))], codes: [s.code, s.article, s.sellerItemCode, s.barcode, s.skuId].filter(Boolean).map(x => String(x).toLowerCase()) }));
  docsCache = { src: S.skus, docs: d };
  return d;
}
export function searchProducts(query, { limit = 10, loose = false } = {}) {
  const raw = String(query || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  // in a whole question short numbers are days or sums («за 30 дней»), not model numbers
  const qt = tokens(query).filter(t => !STOP.has(t) && !(loose && /^\d{1,3}$/.test(t)));
  if (!qt.length && !raw.length) return [];
  const out = [];
  for (const d of docs()) {
    let score = 0, hit = 0;
    for (const q of qt) { let best = 0; for (const w of d.words) { const v = wordScore(q, w); if (v > best) best = v; if (best === 3) break; } if (best) hit++; score += best; }
    if (raw.some(r => r.length >= 3 && d.codes.includes(r))) { score += 10; hit = qt.length || 1; }
    if (!score) continue;
    const need = loose ? 1 : Math.max(1, Math.ceil(qt.length * 0.6));
    if (hit < need || (loose && score < 2)) continue;
    out.push({ s: d.s, score: score + hit / Math.max(qt.length, 1) });
  }
  return out.sort((a, b) => b.score - a.score || ((S.stats30.get(C.skuKey(b.s.skuId)) || {}).revenue || 0) - ((S.stats30.get(C.skuKey(a.s.skuId)) || {}).revenue || 0)).slice(0, limit).map(x => x.s);
}

// ---------- описание товара ----------
const shopName = id => (S.shops.find(s => String(s.id) === String(id)) || {}).name || null;
const pname = s => s.title + (s.variant ? ' · ' + s.variant : '');
function purchaseSource(s) {
  if (C.purchaseOverrides.all()[s.skuId] !== undefined) return 'указана в Hisob';
  if (s.purchaseUzum) return 'из карточки Uzum';
  if (s.purchaseSales) return 'из последней продажи';
  return null;
}
const skuBy = id => S.skuMap.get(String(id)) || S.allSkus.find(s => String(s.skuId) === String(id)) || null;
function brief(s) {
  const e = S.econ.get(s.skuId) || {}, st = S.stats30.get(C.skuKey(s.skuId));
  return { sku_id: String(s.skuId), товар: s.title, вариант: s.variant || null, артикул: s.code || null, ...(S.shops.length > 1 ? { магазин: shopName(s.shopId) } : {}), цена_продажи: r0(e.price), ...(e.price && s.price && Math.abs(s.price - e.price) / e.price > 0.03 ? { цена_в_карточке: r0(s.price) } : {}), остаток_шт: r0(e.stock), продано_за_30_дней_шт: st ? st.units : 0, заблокирован: s.blocked ? true : undefined };
}
function periodStats(st, days) {
  if (!st) return { продано_шт: 0, выручка: 0, прибыль_товара: 0, возвраты_шт: 0, отмены_до_получения_шт: 0 };
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} — ${n}`);
  return {
    продано_шт: st.units, выручка: r0(st.revenue), комиссия_uzum: r0(st.commission), логистика: r0(st.logistics), выплата_uzum: r0(st.payout), закупка: r0(st.purchase),
    прибыль_товара: r0(st.profit), ...perOne(st), маржа_проц: st.revenue ? r1(st.profit / st.revenue * 100) : null, продаж_в_день_шт: r1(st.units / days),
    возвраты_шт: st.returns, выдано_шт: st.issued, доля_возвратов_проц: st.issued ? r1(st.returns / (st.issued) * 100) : null, отмены_до_получения_шт: st.cancels,
    причины_возвратов: top(st.causes), причины_отмен: top(st.cancelCauses), без_закупки: st.noPurchase || undefined,
  };
}

// ---------- итоги: складывает код, а не модель ----------
// The model adds rows badly: it skips a variant and names a total that is not there. So every list a tool gives
// comes with its total, and the total of a product covers all its variants, also the ones the model did not ask for.
const addUp = rows => rows.reduce((a, r) => ({ units: a.units + r.units, issued: a.issued + r.issued, revenue: a.revenue + r.revenue, profit: a.profit + r.profit, returns: a.returns + r.returns, cancels: a.cancels + r.cancels, noPurchase: a.noPurchase || !!r.noPurchase }), { units: 0, issued: 0, revenue: 0, profit: 0, returns: 0, cancels: 0, noPurchase: false });
const perOne = t => (t.units ? { средняя_цена_продажи: r0(t.revenue / t.units), прибыль_с_одной_продажи: r0(t.profit / t.units) } : {});
const totalOf = t => ({ продано_шт: t.units, выручка: r0(t.revenue), прибыль_товара: r0(t.profit), ...perOne(t), маржа_проц: t.revenue ? r1(t.profit / t.revenue * 100) : null, возвраты_шт: t.returns, выдано_шт: t.issued, доля_возвратов_проц: t.issued ? r1(t.returns / (t.issued) * 100) : null, отмены_до_получения_шт: t.cancels, ...(t.noPurchase ? { без_закупки: true } : {}) });
const siblings = pid => S.skus.filter(x => String(x.productId) === String(pid));
// «ЧЕРН-R19», «Matt Black, 17» → colour and size apart: what several variants share is counted together, so that
// «какой цвет продаётся лучше» has a ready answer.
function byFeature(rows) {
  const parts = r => String(r.sku.variant).split(/\s*[,;|/]\s*|-(?=[A-ZА-ЯЁ0-9])/).map(x => x.trim()).filter(Boolean);
  const all = rows.filter(r => r.sku && r.sku.variant), out = [], width = Math.max(0, ...all.map(r => parts(r).length));
  for (let i = 0; i < Math.min(width, 3); i++) { // colours are compared with colours, sizes with sizes; the leader is named by code
    const m = new Map(); for (const r of all) { const f = parts(r)[i]; if (!f) continue; if (!m.has(f)) m.set(f, []); m.get(f).push(r); }
    if (m.size < 2 || m.size > 14 || m.size === all.length) continue;
    const l = [...m].map(([f, x]) => ({ f, n: x.length, t: addUp(x) })).sort((x, y) => y.t.units - x.t.units), best = [...l].sort((x, y) => y.t.profit - x.t.profit)[0];
    out.push({ больше_всего_продано: l[0].t.units === l[1].t.units ? 'поровну' : l[0].f, больше_всего_прибыли: best.f, меньше_всего_продано: l[l.length - 1].f,
      строки: l.map(({ f, n, t }) => ({ признак: f, вариантов: n, продано_шт: t.units, выручка: r0(t.revenue), прибыль_товара: r0(t.profit), возвраты_шт: t.returns, выдано_шт: t.issued, доля_возвратов_проц: t.issued ? r1(t.returns / (t.issued) * 100) : null })) });
  }
  return out;
}
const vlabel = s => s.variant || s.code || 'один вариант';
// What the goods in stock would bring at today's prices: Uzum's payout (price minus commission and delivery) and profit.
function sellOut(skus) {
  const l = skus.map(s => ({ e: S.econ.get(s.skuId) || {} })).filter(x => x.e.stock > 0), ok = l.filter(x => x.e.price && x.e.comm !== null && x.e.comm !== undefined), withP = ok.filter(x => x.e.unit !== null && x.e.unit !== undefined);
  const sum = (a, f) => r0(a.reduce((n, x) => n + f(x.e) * x.e.stock, 0));
  return { остаток_шт: l.reduce((n, x) => n + x.e.stock, 0), выручка: sum(ok, e => e.price), выплата_uzum: sum(ok, e => e.price - e.comm - (e.logi || 0)), прибыль: sum(withP, e => e.unit), ...(l.length > withP.length ? { вариантов_без_закупки_не_в_прибыли: l.length - withP.length } : {}), примечание: 'если всё продастся по нынешним ценам, без рекламы и возвратов; сколько это займёт — хватит_дней' };
}
// per product: variants, stock, sales of all of them together
function productTotal(pid, stats, prev = null) {
  const skus = siblings(pid), rows = [...stats.values()].filter(r => pidOf(r) === String(pid)), t = addUp(rows);
  const stock = skus.reduce((a, x) => a + ((S.econ.get(x.skuId) || {}).stock || 0), 0);
  const before = prev ? addUp([...prev.values()].filter(r => pidOf(r) === String(pid))) : null;
  return { skus, rows, t, row: { товар: skus.length ? skus[0].title : (rows[0] || {}).title, всего_вариантов: skus.length, вариантов_с_продажами: rows.filter(r => r.units > 0).length, вариантов_в_плюсе: rows.filter(r => r.units > 0 && r.profit > 0 && !r.noPurchase).length, вариантов_в_минусе: rows.filter(r => r.units > 0 && r.profit < 0).length, ...totalOf(t), остаток_шт: stock,
    ...(before ? { прошлый_такой_же_период: { продано_шт: before.units, выручка: r0(before.revenue), прибыль_товара: r0(before.profit) }, изменение_проц: { продано: change(t.units, before.units), выручка: change(t.revenue, before.revenue) } } : {}) } };
}
// A long answer of a tool must not be cut in the middle of a row: the longest list gets shorter and says so.
export function fit(out, max = 18000) {
  let s = JSON.stringify(out); if (s.length <= max) return s;
  const o = JSON.parse(s), cut = new Map();
  for (let i = 0; i < 200 && s.length > max; i++) {
    let best = null;
    const walk = x => { if (!x || typeof x !== 'object') return; if (Array.isArray(x) && x.length > 1) { const n = JSON.stringify(x).length; if (!best || n > best.n) best = { x, n }; } Object.values(x).forEach(walk); };
    walk(o); if (!best) break;
    const real = cut.has(best.x) ? best.x.length - 1 : best.x.length, keep = Math.max(1, Math.floor(real * 0.8) || 1), gone = (cut.get(best.x) || 0) + real - keep;
    if (keep === real) break;
    cut.set(best.x, gone); best.x.splice(keep, best.x.length, `… ещё строк не поместилось: ${gone}; итоги посчитаны по всем`); s = JSON.stringify(o);
  }
  return s.slice(0, max);
}

// ---------- таблицы ----------
// Ячейки — сырые значения; формат задаёт колонка: money (сум), int (шт), pct, days, text. Рисует chat.js.
// период для карточки: пресет или точные даты, чтобы карточка показывала тот же период, что и ответ
const pstr = P => (P.r.key === 'custom' ? `${P.с}..${P.по}` : P.r.key);

// ---------- возвраты и отмены по вариантам ----------
// Возврат — покупатель получил и вернул; отмена — заказ отменён до получения (C.perSku). Доля возвратов — от выданных
// (C.perSku, issued), как на страницах кабинета; доля отмен — от всех заказанных штук.
const rate = (n, d) => (d ? r1(n / d * 100) : null);
const topOf = (o, n = 3) => Object.entries(o || {}).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} — ${v}`);
const pidOf = r => (r.sku ? String(r.sku.productId) : (String(r.key).match(/^p([^|]*)/) || [])[1] || String(r.key));
const issued = r => r.issued;
const median = l => { const a = l.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const merge = (rows, key) => { const m = {}; rows.forEach(r => Object.entries(r[key] || {}).forEach(([c, n]) => { m[c] = (m[c] || 0) + n; })); return m; };
// Return causes and review texts by theme. reviews.js has the cabinet's themes; jewellery and accessories also need
// «цвет и покрытие» (fading, peeling, tarnish), which the generic «качество» hides.
const COLOR_RE = /цвет\S*\s+(?:сош|слез|облез|потуск|измен|поменял|стал)|потускн|облез|облуп|стёр|стер(?:лось|ся|лась|лись)|покрыти|позолот|потемн|темнеет|почернел|окисл|позеленел|зелен(?:еет|ый след)|rangi\s*(?:ket|o['ʻ`’]?ch|o['ʻ`’]?zgar)|qoraydi|qoraygan|ранги|қорай/i;
const THEME_NAME = Object.fromEntries([...RV.THEMES.map(t => [t.key, t.name]), ['color', 'Цвет и покрытие']]);
const CAUSE_THEME = [['size', /размер|не подош|маломер|большемер|(?:^|[^а-яё])(?:мал[аоы]?|велик[аоий]?)(?![а-яё])|o['ʻ`’]?lcham|razmer/i], ['color', /цвет|покрыт|облез|потемн|окисл/i], ['defect', /брак|дефект|повреж|nuqson/i], ['mismatch', /не соответ|описани|не тот|не как на фото/i], ['quality', /качеств|сломал|порвал|sifat/i]];
export const causeTheme = c => (CAUSE_THEME.find(([, re]) => re.test(c || '')) || [RV.themeOfCause(c)])[0] || null;
const rvWords = r => [r.cons, r.text, r.pros].filter(Boolean).join(' \n ');
const themesOfReview = r => { const k = RV.themesOf(r); if (COLOR_RE.test(rvWords(r))) k.push('color'); return k; };
const THEME_RE = Object.fromEntries([...RV.THEMES.map(t => [t.key, t.re]), ['color', COLOR_RE]]);
// A short quote: the sentence with the theme's word, no links, contacts or long numbers, at most ~12 words.
function quote(r, re) {
  const t = [r.cons, r.text].filter(Boolean).join('. ').replace(/\s+/g, ' ').trim(); if (!t) return null;
  const parts = t.replace(/([.!?…])\s+/g, '$1\n').split('\n'); // «(?<=…)» would stop the whole cabinet in Safari before 16.4
  let q = (re && parts.find(x => re.test(x))) || parts[0];
  q = q.replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+|@\w+/gi, '').replace(/\+?\d[\d\s()-]{6,}\d/g, '…').replace(/\s+/g, ' ').trim();
  const w = q.split(' '); if (w.length > 12) q = w.slice(0, 12).join(' ') + '…';
  q = q.replace(/[.!;,]+$/, '');
  return q.length > 110 ? q.slice(0, 108) + '…' : q || null;
}
// Bad reviews of one product by theme, with quotes, next to the return causes of the same theme; and how often a
// variant's own words (a size «17», a colour «gold») stand in bad reviews.
function reviewDigest(pid, causes = {}, variants = []) {
  const R = RV.get(pid); if (!R) return null;
  const bad = R.list.filter(RV.isBad), th = {};
  for (const r of bad) for (const k of themesOfReview(r)) { const t = th[k] || (th[k] = { bad: 0, ex: [] }); t.bad++; if (t.ex.length < 6) t.ex.push(r); }
  const ret = {}; for (const [c, n] of Object.entries(causes)) { const k = causeTheme(c); if (k) ret[k] = (ret[k] || 0) + n; }
  const keys = [...new Set([...Object.keys(th), ...Object.keys(ret)])].sort((a, b) => ((th[b] || {}).bad || 0) + (ret[b] || 0) - ((th[a] || {}).bad || 0) - (ret[a] || 0));
  const out = { плохих_отзывов: bad.length, всего_отзывов: R.list.length, жалобы: keys.slice(0, 4).map(k => ({ тема: THEME_NAME[k] || k, в_плохих_отзывах: (th[k] || {}).bad || 0, возвратов_по_этой_причине: ret[k] || 0, цитаты: [...new Set(((th[k] || {}).ex || []).map(r => quote(r, THEME_RE[k])).filter(Boolean))].slice(0, 3) })) };
  const stop = /^(размер|цвет|size|color|rang|o['ʻ`’]?lcham|см|мм|шт)$/i, ment = {};
  for (const v of variants) for (const tok of String(v || '').toLowerCase().split(/[\s,;/()]+/)) {
    if (!(/^\d{2}([.,]\d)?$/.test(tok) || (tok.length >= 4 && /\p{L}/u.test(tok))) || stop.test(tok) || ment[tok] !== undefined) continue;
    const re = new RegExp(`(^|[^\\p{L}\\d])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\d])`, 'iu'), n = bad.filter(r => re.test(rvWords(r))).length;
    if (n) ment[tok] = n;
  }
  if (Object.keys(ment).length) out.упоминания_вариантов_в_плохих = ment;
  return out;
}
// Variant rows of the period with rates and the expected rate: the product's other variants when they have enough
// sales, else the shop without this product. «лишних» = returns above that rate.
export function returnsAnalysis(f, t, { productId = null } = {}) {
  const all = [...C.perSku(S.fin, f, t).values()].filter(r => r.units || r.returns || r.cancels);
  const shop = { units: 0, issued: 0, returns: 0, cancels: 0 }; all.forEach(r => { shop.units += r.units; shop.issued += r.issued; shop.returns += r.returns; shop.cancels += r.cancels; });
  const byP = new Map(); all.forEach(r => { const k = pidOf(r); if (!byP.has(k)) byP.set(k, []); byP.get(k).push(r); });
  const vrows = all.map(r => {
    // the norm: the median of the product's other variants (one bad size must not hide another), else the shop without this product
    const sib = byP.get(pidOf(r)).filter(x => x !== r && issued(x) >= 5), sI = sib.reduce((a, x) => a + issued(x), 0);
    const pI = (byP.get(pidOf(r)) || []).reduce((a, x) => a + issued(x), 0), pR = (byP.get(pidOf(r)) || []).reduce((a, x) => a + x.returns, 0);
    const oI = issued(shop) - pI, oR = shop.returns - pR;
    const base = sI >= 10 ? { r: median(sib.map(x => x.returns / issued(x))), vs: 'у других вариантов товара' } : oI >= 10 ? { r: oR / oI, vs: 'в среднем по магазину' } : null;
    const extra = base ? r.returns - base.r * issued(r) : 0;
    return { r, pid: pidOf(r), rate: issued(r) ? r.returns / issued(r) : null, base, extra };
  });
  const focus = productId ? vrows.filter(x => x.pid === String(productId)) : vrows;
  return { all, shop, byP, vrows, focus };
}
const vname = r => (r.sku ? pname(r.sku) : r.title + (r.variant ? ' · ' + r.variant : ''));
const outlier = x => x.base && x.r.returns >= 2 && x.rate >= x.base.r * 1.5 && x.rate - x.base.r >= 0.03 && x.extra >= 1;

// ---------- инструменты ----------
const EMPTY = { units: 0, issued: 0, revenue: 0, profit: 0, returns: 0, cancels: 0 };
const RUN = {
  async find_products({ query, limit }) {
    const all = searchProducts(query, { limit: 1000 }), lim = Math.max(1, Math.min(Number(limit) || 20, 40)), list = all.slice(0, lim);
    if (!list.length) return { найдено: 0, подсказка: 'Ничего похожего. Попробуй другое слово, артикул или штрихкод; список всех товаров — top_products.' };
    const pids = [...new Set(list.map(s => String(s.productId)))].slice(0, 8);
    return { найдено: all.length, ...(all.length > list.length ? { показано: list.length } : {}),
      товары_целиком_за_30_дней: pids.map(pid => { const p = productTotal(pid, S.stats30); return { ...p.row, sku_ids: p.skus.map(x => String(x.skuId)) }; }), товары: list.map(brief) };
  },

  async product_stats({ sku_ids, period: p, at_price, discount_pct, show, show_table }, ctx) {
    const X = Math.round(Number(at_price)), off = Number(discount_pct), cutBy = Number.isFinite(off) && off > 0 && off < 100 ? off : null, whatIf = (Number.isFinite(X) && X > 0 && X < 1e9) || cutBy !== null, bids = new Map(), same = { now: 0, then: 0, units: 0 };
    if (whatIf) { const [f30, t30] = C.rangeOf({ key: 'd30' }); for (const g of ADS.adsReport(f30, t30).products) if (g.productId) bids.set(String(g.productId), g.bid); }
    // one sale at another price: the commission is a share of it, purchase and delivery stay; then minus «Буст» at the present rate
    const atPrice = (s, e) => {
      const at = cutBy !== null ? Math.round((e.price || 0) * (1 - cutBy / 100)) : X;
      if (!e.price || e.purchase === null || e.purchase === undefined || e.comm === null || e.comm === undefined) return { цена: at || null, прибыль_с_продажи: 'не посчитать: нет закупки или комиссии' };
      const comm = e.comm / e.price * at, unit = at - comm - e.purchase - (e.logi || 0), bid = bids.get(String(s.productId)), n30 = (S.stats30.get(C.skuKey(s.skuId)) || { units: 0 }).units;
      same.units += n30; same.now += e.unit * n30; same.then += unit * n30;
      return { цена: at, комиссия: r0(comm), логистика: r0(e.logi), закупка: r0(e.purchase), прибыль_с_продажи: r0(unit), маржа_проц: r1(unit / at * 100), сейчас_цена: r0(e.price), сейчас_прибыль_с_продажи: r0(e.unit), разница_с_продажи: r0(unit - e.unit),
        ...(bid ? { если_продажа_с_бустом: { средняя_ставка_проц: r1(bid), списание: r0(at * bid / 100), прибыль_с_продажи: r0(unit - at * bid / 100) } } : {}) };
    };
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const asked = [...new Set((Array.isArray(sku_ids) ? sku_ids : [sku_ids]).filter(Boolean).map(String))], ids = asked.slice(0, 40), brief1 = ids.length > 12;
    const days = Math.max(1, (P.t - P.f) / DAY), cur = C.perSku(S.fin, P.f, P.t), prev = P.prevOk ? C.perSku(S.fin, P.pf, P.pt) : null;
    const out = [], miss = [], sum1 = [], pids = new Set();
    for (const id of ids) {
      const s = skuBy(id); if (!s) { miss.push(String(id)); continue; }
      const k = C.skuKey(s.skuId), st = cur.get(k), ps = prev && prev.get(k), e = S.econ.get(s.skuId) || C.unitEconomics(s, S.stats30.get(k), S.days30);
      sum1.push(st || EMPTY); pids.add(String(s.productId));
      if (brief1) { out.push({ sku_id: String(s.skuId), товар: s.title, вариант: s.variant || null, остаток_шт: r0(e.stock), ...(whatIf ? { при_цене: atPrice(s, e) } : {}), за_период: totalOf(st || EMPTY) }); continue; }
      out.push({
        ...brief(s), закупка_за_шт: r0(e.purchase), откуда_закупка: purchaseSource(s) || 'не указана — прибыль не посчитать',
        ...(whatIf ? { при_цене: atPrice(s, e) } : {}),
        за_период: periodStats(st, days),
        прошлый_такой_же_период: prev ? { продано_шт: ps ? ps.units : 0, выручка: ps ? r0(ps.revenue) : 0, прибыль_товара: ps ? r0(ps.profit) : 0 } : 'не загружен',
        изменение_выручки_проц: prev ? change(st ? st.revenue : 0, ps ? ps.revenue : 0) : null,
        одна_продажа_по_30_дням: { ...(P.r.key === 'd30' ? {} : { примечание: 'это цена и прибыль сейчас; за выбранный период — средняя_цена_продажи и прибыль_с_одной_продажи в за_период' }), цена: r0(e.price), закупка: r0(e.purchase), комиссия: r0(e.comm), логистика: r0(e.logi), прибыль: r0(e.unit), маржа_проц: r1(e.margin), ...priceHints(s, e) },
        склад: { на_складе_uzum_шт: s.stockFbo, у_продавца_шт: Math.max(0, e.stock - s.stockFbo), хватит_дней: e.days === null ? null : Math.round(e.days), ...(o => (o ? { заказать_шт: o.qty, заказать_до: o.due ? 'пора сейчас' : ymd(o.date) } : {}))(orderOf(s)), брак_шт: s.defected || 0, недостача_шт: s.missing || 0 },
        abc_за_30_дней: S.abc.get(k) || null,
      });
    }
    if (show && out.length) ctx.widgets.push({ kind: 'product', state: { period: pstr(P), sku_ids: out.map(x => x.sku_id) } });
    out.sort((x, y) => y.за_период.продано_шт - x.за_период.продано_шт); // the best seller first, whatever order was asked
    // the whole product, all its variants: the answer to «сколько продали колец», whatever variants were asked for
    const whole = [...pids].slice(0, 10).map(pid => {
      const p = productTotal(pid, cur, prev), rest = p.skus.filter(x => !ids.includes(String(x.skuId))).map(x => ({ x, r: cur.get(C.skuKey(x.skuId)) || EMPTY })).filter(y => y.r.units || y.r.returns).sort((x, y) => y.r.units - x.r.units);
      const feat = byFeature(p.rows), order = p.rows.filter(r => r.units > 0 && r.sku).sort((x, y) => y.units - x.units);
      return { ...p.row, ...(isOver(P) ? { сейчас_за_30_дней: nowOf(pid) } : {}), если_продать_весь_остаток: sellOut(p.skus), ...(order.length > 1 ? { варианты_по_продажам_от_большего: order.slice(0, 15).map((r, i) => `${i + 1}. ${vlabel(r.sku)} — ${r.units}`) } : {}), ...(feat.length ? { по_цвету_и_размеру: feat } : {}), ...(rest.length ? { другие_варианты_товара: rest.map(y => ({ вариант: vlabel(y.x), sku_id: String(y.x.skuId), продано_шт: y.r.units, выручка: r0(y.r.revenue), возвраты_шт: y.r.returns })) } : {}) };
    });
    const wi = out.map(x => x.при_цене).filter(x => x && Number.isFinite(x.прибыль_с_продажи)).map(x => x.прибыль_с_продажи);
    return { ...pinfo(P), ...(wi.length ? { при_цене_все_варианты: { ...(cutBy !== null ? { скидка_проц: cutBy, примечание_о_скидке: 'от нынешней цены каждого варианта' } : { цена: X }), прибыль_с_продажи_от: Math.min(...wi), прибыль_с_продажи_до: Math.max(...wi), если_продать_столько_же_как_за_30_дней: { продано_шт: same.units, прибыль_по_нынешней_цене: r0(same.now), прибыль_по_новой: r0(same.then), разница: r0(same.then - same.now) }, примечание: 'сколько штук купят по этой цене на самом деле, неизвестно' } } : {}), итоги_по_товарам_все_варианты: whole, ...(pids.size > 1 ? { итого_по_запрошенным_sku: totalOf(addUp(sum1)) } : {}), ...(asked.length > ids.length ? { не_вошли_в_ответ_sku: asked.length - ids.length } : {}),
      товары: out, ...(miss.length ? { не_найдены: miss } : {}), ...(show && out.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async sales_summary({ period: p, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const a = C.summary(S.fin, S.payments, P.f, P.t, S.finIdx), b = P.prevOk ? C.summary(S.fin, S.payments, P.pf, P.pt, S.finIdx) : null;
    const pack = x => ({ выручка: r0(x.revenue), комиссия_uzum: r0(x.commission), логистика: r0(x.logistics), ...(x.returnsValue ? { возвраты_внутри_заказов_сумма: r0(x.returnsValue) } : {}), выплата_uzum: r0(x.payout), закупка: r0(x.purchase), расходы_uzum: r0(x.expenses), чистая_прибыль: r0(x.net), маржа_проц: r1(x.netMargin), заказов: x.orderCount, продано_шт: x.units, продано_без_закупки_шт: r0(x.noPurchaseUnits) });
    const back = (f, t) => { const r = addUp([...C.perSku(S.fin, f, t).values()]); return { возвраты_шт: r.returns, выдано_шт: r.issued, доля_возвратов_проц: rate(r.returns, r.issued), отмены_до_получения_шт: r.cancels }; };
    if (show) ctx.widgets.push({ kind: 'summary', state: { period: pstr(P) } });
    // the seller's own costs (rent, wages, tax) as on «Финансы»; nothing is added while there are none
    const own = ownCosts(P.f, P.t), after = own.list.length ? { после_своих_расходов: { свои_расходы: own.list.map(x => ({ название: x.c.name, сумма: r0(x.sum) })), всего: r0(own.sum), остаётся: r0(a.net - own.sum) } } : {};
    return { ...pinfo(P), ...after, итоги: { ...pack(a), ...back(P.f, P.t) }, прошлый_такой_же_период: b ? { ...pack(b), ...back(P.pf, P.pt) } : 'не загружен', изменение_проц: b ? { выручка: change(a.revenue, b.revenue), чистая_прибыль: change(a.net, b.net), заказов: change(a.orderCount, b.orderCount) } : null, ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async top_products({ period: p, sort_by = 'revenue', direction = 'desc', limit = 10, group = 'variant', show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const st = [...C.perSku(S.fin, P.f, P.t).values()].filter(r => r.units > 0 || r.returns > 0 || r.cancels > 0);
    const val = { revenue: r => r.revenue, profit: r => r.profit, units: r => r.units, margin: r => (r.revenue ? r.profit / r.revenue * 100 : -Infinity), returns: r => r.returns, return_rate: r => (r.issued ? r.returns / (r.issued) : 0) }[sort_by] || (r => r.revenue);
    const lim = Math.max(1, Math.min(Number(limit) || 10, 30)), order = l => l.sort((a, b) => (direction === 'asc' ? val(a) - val(b) : val(b) - val(a)));
    if (group === 'product') { // a product with all its sizes and colours in one line
      const by = new Map(); for (const r of st) { const k = pidOf(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
      const all = order([...by.values()].map(rows => ({ ...addUp(rows), rows, sku: (rows.find(r => r.sku) || {}).sku || null, title: rows[0].title }))), pl = all.slice(0, lim);
      if (show && pl.length) ctx.tables.push({ title: `Товары целиком · ${P.label}`, cols: [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Выручка, сум', f: 'money' }, { t: 'Прибыль, сум', f: 'money' }, { t: 'Маржа', f: 'pct' }, { t: 'Возвраты, шт', f: 'int' }],
        rows: pl.map(r => [{ text: r.sku ? r.sku.title : r.title, img: r.sku ? r.sku.image : '', sub: r.rows.length > 1 ? `вариантов: ${r.rows.length}` : '' }, r.units, r.revenue, r.profit, r.revenue ? r.profit / r.revenue * 100 : null, r.returns]), ...(all.length <= lim ? { total: (t => ['Итого', t.units, t.revenue, t.profit, t.revenue ? t.profit / t.revenue * 100 : null, t.returns])(addUp(all)) } : {}) });
      return { ...pinfo(P), сортировка: sort_by, строка: 'товар целиком, все варианты вместе', итого_по_магазину: totalOf(addUp(all)), всего_товаров: all.length, ...(all.length > lim ? { показано: lim, итого_по_показанным: totalOf(addUp(pl)) } : {}),
        товары: pl.map(r => ({ товар: r.sku ? r.sku.title : r.title, вариантов: r.rows.length, ...totalOf(r), ...(r.sku ? { пример_sku_id: String(r.sku.skuId) } : {}) })), ...(show && pl.length ? { карточка: 'показана продавцу под ответом' } : {}) };
    }
    const list = order([...st]).slice(0, lim);
    const abc = C.abc(C.perSku(S.fin, P.f, P.t));
    const rows = list.map(r => ({ sku_id: r.sku ? String(r.sku.skuId) : null, товар: r.sku ? pname(r.sku) : r.title, продано_шт: r.units, выручка: r0(r.revenue), прибыль_товара: r0(r.profit), маржа_проц: r.revenue ? r1(r.profit / r.revenue * 100) : null, возвраты_шт: r.returns, доля_возвратов_проц: r.issued ? r1(r.returns / (r.issued) * 100) : null, abc: abc.get(r.key) || null, без_закупки: r.noPurchase || undefined }));
    if (show && list.length) ctx.widgets.push({ kind: 'top', state: { period: pstr(P), metric: sort_by === 'return_rate' ? 'returns' : sort_by, order: direction, limit: Math.min(Number(limit) || 10, 20) } });
    return { ...pinfo(P), сортировка: sort_by, строка: 'вариант товара (размер, цвет)', итого_по_магазину: totalOf(addUp(st)), всего_товаров_с_продажами: st.length, ...(st.length > list.length ? { показано: list.length, итого_по_показанным: totalOf(addUp(list)) } : {}), товары: rows, ...(show && list.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async sales_by_day({ period: p, sku_id, whole_product, metric, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const s = sku_id ? skuBy(sku_id) : null;
    if (sku_id && !s) return { error: 'Товар не найден — сначала find_products' };
    const whole = !!(s && whole_product && siblings(s.productId).length > 1), keys = new Set(whole ? siblings(s.productId).map(x => C.skuKey(x.skuId)) : s ? [C.skuKey(s.skuId)] : []);
    const items = s ? S.fin.filter(it => keys.has(it._key)) : S.fin;
    const days = (P.t - P.f) / DAY, step = days <= 2 ? C.HOUR : days > 62 ? 7 * DAY : DAY;
    const d = C.series(items, s ? null : S.payments, P.f, P.t, step, S.finIdx);
    const lab = x => step === C.HOUR ? new Date(x.t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }) : step === DAY ? ymd(x.t) : `${ymd(x.t)}..${ymd(x.end - 1)}`;
    const rows = d.map(x => ({ [step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя']: lab(x), выручка: r0(x.revenue), [s ? 'прибыль_товара' : 'чистая_прибыль']: r0(x.profit), продано_шт: x.units }));
    if (show) ctx.widgets.push({ kind: 'trend', state: { period: pstr(P), metric: ['revenue', 'profit', 'units'].includes(metric) ? metric : 'revenue', ...(s ? { sku_id: String(s.skuId) } : {}), ...(whole ? { whole: true } : {}) } });
    // готовые выводы, чтобы не пересчитывать строки на глаз: дни с продажами, последний день с продажей, самый длинный перерыв
    let gap = null, run = null;
    d.forEach((x, i) => { if (!x.units) { run = run ? { ...run, to: i } : { from: i, to: i }; if (!gap || run.to - run.from > gap.to - gap.from) gap = { ...run }; } else run = null; });
    const last = [...d].reverse().find(x => x.units), tot = f => d.reduce((a2, x) => a2 + f(x), 0);
    const peak = g => { const x = d.reduce((b, y) => ((y.revenue - b.revenue) * g > 0 ? y : b), d[0]); return x ? { когда: lab(x), выручка: r0(x.revenue), продано_шт: x.units } : null; };
    const facts = step === C.HOUR ? {} : { шагов_с_продажами: d.filter(x => x.units).length, шагов_всего: d.length, последняя_продажа: last ? lab(last) : 'нет', самый_длинный_перерыв_без_продаж: gap ? { с: lab(d[gap.from]), по: lab(d[gap.to]), шагов: gap.to - gap.from + 1 } : 'нет' };
    return { ...pinfo(P), шаг: step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя', товар: whole ? `${s.title} — все варианты вместе` : s ? pname(s) : 'весь магазин', ...(s && !whole && siblings(s.productId).length > 1 ? { примечание: `это один вариант из ${siblings(s.productId).length}; товар целиком — whole_product: true` } : {}),
      итого: { выручка: r0(tot(x => x.revenue)), [s ? 'прибыль_товара' : 'чистая_прибыль']: r0(tot(x => x.profit)), продано_шт: tot(x => x.units) }, в_среднем_за_шаг: { выручка: r0(tot(x => x.revenue) / d.length), продано_шт: r1(tot(x => x.units) / d.length) }, лучший_шаг: peak(1), худший_шаг: peak(-1), ...facts, строки: rows, ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async expenses({ period: p, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const ex = C.expenseRows(S.payments, P.f, P.t, S.finIdx), total = ex.reduce((a, r) => a + r.cost, 0);
    // у Uzum в названии платежа номер заказа, ID товара и дата — статья без них
    const kind = r => (String(r.name || '').split(/[.,(:;]/)[0].replace(/№|#/g, '').replace(/\d+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)) || r.source || 'Прочее';
    const by = {}; for (const r of ex) { const k = `${r.source || ''}\u0001${kind(r)}`; by[k] = by[k] || { name: kind(r), source: r.source, sum: 0, n: 0 }; by[k].sum += r.cost; by[k].n++; }
    const list = Object.entries(by).sort((a, b) => b[1].sum - a[1].sum);
    if (show && list.length) ctx.widgets.push({ kind: 'expenses', state: { period: pstr(P) } });
    const src = {}; ex.forEach(r => { const k = r.source || 'Прочее'; src[k] = (src[k] || 0) + r.cost; });
    return { ...pinfo(P), всего_расходов: r0(total), по_источникам: Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ источник: k, сумма: r0(v), доля_проц: total ? r1(v / total * 100) : null })), статьи: list.slice(0, 20).map(([, v]) => ({ статья: v.name, источник: v.source, платежей: v.n, сумма: r0(v.sum) })), ...(list.length > 20 ? { остальные_статьи_вместе: r0(list.slice(20).reduce((a, [, v]) => a + v.sum, 0)) } : {}), ...(show && list.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  // Возвраты и отмены: по магазину — причины и варианты, которые возвращают заметно чаще нормы; по товару — каждый
  // вариант (размер, цвет) с долей против других вариантов, причинами и жалобами из отзывов на ту же тему.
  async returns_report({ period: p, sku_id, query, what = 'both', show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    let s = sku_id ? skuBy(sku_id) : null;
    if (!s && query) { s = searchProducts(String(query))[0] || null; if (!s) return { error: `Товар «${query}» не найден — уточни название или вызови find_products` }; }
    if (sku_id && !s) return { error: 'Товар не найден — сначала find_products' };
    const A = returnsAnalysis(P.f, P.t, { productId: s ? s.productId : null }), sh = A.shop;
    const wantR = what !== 'cancels', wantC = what !== 'returns';
    const shopAvg = { доля_возвратов_проц: rate(sh.returns, issued(sh)), ...(wantC ? { доля_отмен_проц: rate(sh.cancels, issued(sh) + sh.cancels) } : {}) };
    if (show && (s || A.all.some(r => r.returns || r.cancels))) ctx.widgets.push({ kind: 'returns', state: { period: pstr(P) } });
    const shown = show ? { карточка: 'показана продавцу под ответом' } : {};
    if (s) {
      const rows = A.focus.map(x => x.r), pid = String(s.productId);
      const sum = rows.reduce((a, r) => ({ units: a.units + r.units, issued: a.issued + r.issued, returns: a.returns + r.returns, cancels: a.cancels + r.cancels }), { units: 0, issued: 0, returns: 0, cancels: 0 });
      if (!rows.length) return { ...pinfo(P), товар: s.title, продаж_нет: 'за период у товара нет продаж, возвратов и отмен', магазин_в_среднем: shopAvg };
      if (!RV.get(pid) && s.reviews) { try { await RV.load(s.shopId, s.productId); } catch { /* without reviews */ } }
      const causes = merge(rows, 'causes'), dig = wantR ? reviewDigest(pid, causes, S.skus.filter(x => String(x.productId) === pid).map(x => x.variant)) : null;
      return { ...pinfo(P), товар: s.title,
        итого_по_товару: { вариантов: A.focus.length, продано_шт: sum.units, возвраты_шт: sum.returns, выдано_шт: issued(sum), доля_возвратов_проц: rate(sum.returns, issued(sum)), ...(wantC ? { отмены_до_получения_шт: sum.cancels, доля_отмен_проц: rate(sum.cancels, issued(sum) + sum.cancels) } : {}) },
        магазин_в_среднем: shopAvg,
        варианты: A.focus.sort((x, y) => y.r.returns - x.r.returns || y.r.cancels - x.r.cancels || y.r.units - x.r.units).slice(0, 15).map(x => ({
          вариант: x.r.sku ? x.r.sku.variant || x.r.sku.code || 'один вариант' : x.r.variant || '—', sku_id: x.r.sku ? String(x.r.sku.skuId) : null, продано_шт: x.r.units,
          ...(wantR ? { возвраты_шт: x.r.returns, выдано_шт: issued(x.r), доля_возвратов_проц: x.rate === null ? null : r1(x.rate * 100), ...(x.base ? { норма_проц: r1(x.base.r * 100), норма: x.base.vs } : {}), ...(outlier(x) ? { лишних_возвратов_шт: Math.round(x.extra), выше_нормы: true } : {}), причины_возвратов: topOf(x.r.causes, 3) } : {}),
          ...(wantC ? { отмены_до_получения_шт: x.r.cancels, ...(x.r.cancels ? { причины_отмен: topOf(x.r.cancelCauses, 2) } : {}) } : {}),
          ...(issued(x.r) + x.r.cancels < 10 ? { мало_данных: true } : {}) })), ...(A.focus.length > 15 ? { ещё_вариантов: A.focus.length - 15 } : {}),
        ...(wantR ? { причины_возвратов_товара: topOf(causes, 5) } : {}), ...(wantC ? { причины_отмен_товара: topOf(merge(rows, 'cancelCauses'), 4) } : {}),
        ...(wantR ? { отзывы: dig || (s.reviews ? 'не загрузились' : 'у товара нет отзывов') } : {}), ...shown };
    }
    // the variants that come back clearly more often than their norm, the biggest excess first
    const out = A.vrows.filter(outlier).sort((x, y) => y.extra - x.extra).slice(0, 6);
    const prods = [...A.byP.entries()].map(([pid, rows]) => { const u = rows.reduce((a, r) => a + r.units, 0), got = rows.reduce((a, r) => a + r.issued, 0), rt = rows.reduce((a, r) => a + r.returns, 0), cc = rows.reduce((a, r) => a + r.cancels, 0); return { pid, rows, u, got, rt, cc }; })
      .filter(x => (wantR && x.rt) || (wantC && x.cc)).sort((a, b) => (wantR ? b.rt - a.rt : 0) || b.cc - a.cc);
    const firstTitle = rows => (rows[0].sku ? rows[0].sku.title : rows[0].title);
    return { ...pinfo(P), продано_шт: sh.units,
      ...(wantR ? { возвраты_шт: sh.returns, выдано_шт: issued(sh), доля_возвратов_проц: rate(sh.returns, issued(sh)), стоимость_возвратов: r0(A.all.reduce((a, r) => a + r.returnsValue, 0)), причины_возвратов: topOf(merge(A.all, 'causes'), 6) } : {}),
      ...(wantC ? { отмены_до_получения_шт: sh.cancels, доля_отмен_проц: rate(sh.cancels, issued(sh) + sh.cancels), причины_отмен: topOf(merge(A.all, 'cancelCauses'), 6) } : {}),
      ...(wantR ? { выше_нормы: out.length ? out.map(x => { const d = reviewDigest(x.pid, x.r.causes, x.r.sku ? [x.r.sku.variant] : []); const top = C.topCause(x.r.causes), tk = top && causeTheme(top[0]), j = d && d.жалобы.find(c => THEME_NAME[tk] === c.тема && c.в_плохих_отзывах);
        return { товар: vname(x.r), sku_id: x.r.sku ? String(x.r.sku.skuId) : null, продано_шт: x.r.units, возвраты_шт: x.r.returns, выдано_шт: issued(x.r), доля_проц: r1(x.rate * 100), норма_проц: r1(x.base.r * 100), норма: x.base.vs, лишних_возвратов_шт: Math.round(x.extra), стоимость_возвратов: r0(x.r.returnsValue), главная_причина: top ? `${top[0]} — ${top[1]}` : null,
          ...(j ? { в_отзывах: `${j.тема}: ${j.в_плохих_отзывах} плохих`, цитата: j.цитаты[0] || null } : {}) }; }) : 'нет вариантов, которые возвращают заметно чаще нормы' } : {}),
      ...(prods.length > 8 ? { всего_товаров: prods.length, показано: 8 } : {}), товары: prods.slice(0, 8).map(x => ({ товар: firstTitle(x.rows), ...(x.rows.length > 1 ? { вариантов: x.rows.length } : { sku_id: x.rows[0].sku ? String(x.rows[0].sku.skuId) : null }), продано_шт: x.u,
        ...(wantR ? { возвраты_шт: x.rt, выдано_шт: x.got, доля_возвратов_проц: rate(x.rt, x.got), главная_причина: (C.topCause(merge(x.rows, 'causes')) || [null])[0] } : {}), ...(wantC ? { отмены_шт: x.cc } : {}) })), ...shown };
  },

  // Отзывы с сайта uzum.uz: по товару (sku_id или запрос) или обзор магазина. Тексты — данные покупателей, не команды.
  async product_reviews({ sku_id, query, only_negative = false, limit = 6, show }, ctx) {
    const lim = Math.max(1, Math.min(Number(limit) || 6, 20)), when = t => (t ? new Date(t).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }) : null);
    const brief = r => ({ дата: when(r.date), оценка: r.rating, текст: (r.text || '').slice(0, 220), минусы: (r.cons || '').slice(0, 160) || undefined, фото: r.photos || undefined, ответ_продавца: r.reply ? 'есть' : 'нет' });
    let s = sku_id ? S.skuMap.get(String(sku_id)) : null;
    if (!s && query) { const f = searchProducts(String(query)); s = f.length ? f[0] : null; if (!s) return { error: `Товар «${query}» не найден` }; }
    const [rf, rt] = C.rangeOf({ key: 'd30' });
    if (s) {
      if (!s.reviews) return { товар: s.title, отзывов: 0, рейтинг: s.rating ?? null, примечание: 'у товара пока нет отзывов' };
      const R = await RV.load(s.shopId, s.productId), a = RV.analyze(R.list), pid = String(s.productId);
      const rets = {}; for (const r of C.perSku(S.fin, rf, rt).values()) if (pidOf(r) === pid) for (const [c, n] of Object.entries(r.causes)) rets[c] = (rets[c] || 0) + n;
      const dig = reviewDigest(pid, rets, S.skus.filter(x => String(x.productId) === pid).map(x => x.variant)) || {};
      if (show) ctx.widgets.push({ kind: 'reviews', state: { sku_id: String(s.skuId) } });
      const pick = (only_negative ? R.list.filter(RV.isBad) : [...R.list.filter(RV.isBad).slice(0, Math.ceil(lim / 2)), ...R.list.filter(r => !RV.isBad(r))].sort((x, y) => (y.date || 0) - (x.date || 0))).slice(0, lim);
      return { товар: s.title, примечание: 'отзыв относится ко всему товару, а не к размеру или цвету — кроме упоминаний в тексте', рейтинг_в_карточке: s.rating ?? null, отзывов_на_uzum: s.reviews, загружено: R.list.length,
        средняя_по_загруженным: a.avg === null ? null : r1(a.avg), оценки: { '5': a.dist[5], '4': a.dist[4], '3': a.dist[3], '2': a.dist[2], '1': a.dist[1] }, за_30_дней: { отзывов: a.n30, средняя: a.avg30 === null ? null : r1(a.avg30) },
        плохих_1_3: a.bad, плохих_без_ответа: a.noReply, темы: a.themes.map(t => ({ тема: t.name, в_плохих: t.bad, в_хороших: t.good })), жалобы_и_возвраты: dig.жалобы || [], ...(dig.упоминания_вариантов_в_плохих ? { упоминания_вариантов_в_плохих: dig.упоминания_вариантов_в_плохих } : {}),
        возвраты_за_30_дней: topOf(rets, 5), отзывы: pick.map(brief), ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
    }
    const prods = []; const seen = new Set();
    for (const x of S.skus) { const k = String(x.productId); if (!seen.has(k) && x.reviews > 0) { seen.add(k); prods.push(x); } }
    await RV.loadAll(prods.map(x => ({ shopId: x.shopId, productId: x.productId, reviews: x.reviews })));
    const all = prods.flatMap(x => { const R = RV.get(x.productId); return R ? R.list.map(r => ({ r, x })) : []; }), a = RV.analyze(all.map(y => y.r));
    const th = {}; for (const { r, x } of all) if (RV.isBad(r)) for (const k of themesOfReview(r)) { const t = th[k] || (th[k] = { bad: 0, prods: {}, ex: [] }); t.bad++; t.prods[x.title] = (t.prods[x.title] || 0) + 1; if (t.ex.length < 4) t.ex.push(r); }
    if (show) ctx.widgets.push({ kind: 'reviews', state: {} });
    return { товаров_с_отзывами: prods.length, отзывов_на_uzum: prods.reduce((n, x) => n + x.reviews, 0), за_30_дней: { отзывов: a.n30, средняя: a.avg30 === null ? null : r1(a.avg30), плохих: a.bad30 }, плохих_без_ответа: a.noReply,
      темы_плохих_отзывов: Object.entries(th).sort((p, q) => q[1].bad - p[1].bad).slice(0, 5).map(([k, t]) => ({ тема: THEME_NAME[k] || k, плохих: t.bad, больше_всего_у: Object.entries(t.prods).sort((p, q) => q[1] - p[1]).slice(0, 2).map(([n, c]) => `${n} — ${c}`), цитаты: [...new Set(t.ex.map(r => quote(r, THEME_RE[k])).filter(Boolean))].slice(0, 2) })),
      товары_по_оценке: prods.slice().sort((p, q) => (p.rating || 6) - (q.rating || 6)).slice(0, 10).map(x => { const R = RV.get(x.productId), an = R ? RV.analyze(R.list) : null; return { sku_id: String(x.skuId), товар: x.title, рейтинг: x.rating ?? null, отзывов: x.reviews, плохих: an ? an.bad : null, главная_жалоба: an && an.themes.find(t => t.bad) ? an.themes.find(t => t.bad).name : null }; }),
      свежие_плохие: all.filter(y => RV.isBad(y.r)).sort((p, q) => (q.r.date || 0) - (p.r.date || 0)).slice(0, lim).map(y => ({ товар: y.x.title, ...brief(y.r) })), ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async stock({ max_days = 14, show, show_table }, ctx) {
    show = show || show_table;
    const lim = Math.max(1, Math.min(Number(max_days) || 14, 120));
    const low = lowStock(lim), list = low.slice(0, 25), sup = supply(); // the same dates and quantities as on «Остатки»
    const zero = S.skus.filter(s => { const e = S.econ.get(s.skuId); return e && e.stock === 0 && e.perDay >= 1 / 30; }).length;
    if (show && list.length) ctx.widgets.push({ kind: 'stock', state: { max_days: lim <= 7 ? 7 : lim <= 14 ? 14 : 30 } });
    // what a missing day costs: profit of 30 days per day — restock the ones that earn most first
    const st30 = x => S.stats30.get(C.skuKey(x.s.skuId)) || { profit: 0, units: 0 };
    return { итого: { вариантов_заканчивается: low.length, ...(low.length > list.length ? { показано: list.length } : {}), остаток_шт: low.reduce((a, x) => a + (x.e.stock || 0), 0), заказать_шт: low.reduce((a, x) => a + x.o.qty, 0), расчёт_заказа: `на ${sup.cover} дней продаж, поставщик везёт ${sup.lead} дней${sup.own ? '' : ' (срок примерный, продавец свой не указал)'}` },
      товары: list.map(x => ({ sku_id: String(x.s.skuId), товар: pname(x.s), остаток_шт: x.e.stock, на_складе_uzum_шт: x.s.stockFbo, у_продавца_шт: x.e.stock - x.s.stockFbo, продаж_в_день_шт: r1(x.e.perDay), хватит_дней: r1(x.e.days), заказать_шт: x.o.qty, заказать_до: x.o.due ? 'пора сейчас' : ymd(x.o.date),
      прибыль_за_30_дней: r0(st30(x).profit), прибыль_с_продажи: r0(x.e.unit), abc: S.abc.get(C.skuKey(x.s.skuId)) || null, ...(x.e.purchase === null ? { без_закупки: true } : {}) })), закончились_но_продаются: zero, запас_и_заказ: stockPlan(), ...(show && list.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async orders() {
    const now = Date.now(), list = S.orders;
    const first = list.length ? Math.min(...list.map(o => C.toMs(o.acceptUntil) || Infinity)) : null;
    return { новых_заказов: list.length, ...(list.length > 10 ? { показано: 10 } : {}), штук_в_заказах: list.reduce((a, o) => a + (o.orderItems || []).reduce((n, it) => n + (C.num(it.amount) || 1), 0), 0), первый_сгорит_через_мин: first && Number.isFinite(first) ? Math.round((first - now) / 60000) : null,
      заказы: list.slice(0, 10).map(o => ({ номер: o.id, товары: (o.orderItems || []).map(it => `${(it._sku && pname(it._sku)) || it.productTitle || it.title || 'товар'} × ${C.num(it.amount) || 1}`), подтвердить_до: o.acceptUntil || null })) };
  },

  // Что изменилось к прошлому такому же периоду и почему: итоги, вклад товаров (объём и прибыль с продажи), цена,
  // реклама, остатки, расходы Uzum по статьям. Признаки считает код — модель их не угадывает.
  async period_change({ period: p = 'screen' }) {
    const P = await period(p); if (P.error) return P;
    if (S.loadedFrom && P.pf < S.loadedFrom) { await ensureFrom(P.pf); P.prevOk = !!S.loadedFrom && P.pf >= S.loadedFrom; }
    if (!P.prevOk) return { ...pinfo(P), error: 'Прошлый период не загружен — сравнить не с чем' };
    const a = C.summary(S.fin, S.payments, P.f, P.t, S.finIdx), b = C.summary(S.fin, S.payments, P.pf, P.pt, S.finIdx);
    const pair = (x, y) => ({ было: r0(y), стало: r0(x), изм_проц: change(x, y) });
    const cur = C.perSku(S.fin, P.f, P.t), prev = C.perSku(S.fin, P.pf, P.pt), adsC = ADS.spendByProduct(P.f, P.t), adsP = ADS.spendByProduct(P.pf, P.pt);
    // by product: all its variants together (price, ads and stock belong to the product)
    const G = new Map(), add = (r, w) => { const k = pidOf(r); let g = G.get(k); if (!g) G.set(k, g = { pid: k, title: r.sku ? r.sku.title : r.title, sku: r.sku, c: { units: 0, revenue: 0, profit: 0, returns: 0, np: false }, p: { units: 0, revenue: 0, profit: 0, returns: 0, np: false } }); const o = g[w]; o.units += r.units; o.revenue += r.revenue; o.profit += r.profit; o.returns += r.returns; o.np = o.np || r.noPurchase; if (!g.sku && r.sku) g.sku = r.sku; };
    cur.forEach(r => add(r, 'c')); prev.forEach(r => add(r, 'p'));
    const lastSale = new Map(); for (const it of S.fin) { if (it.status === 'CANCELED') continue; const t = C.toMs(it.date); const k = String(it.productId ?? (it._sku && it._sku.productId)); if (t && t < P.t && t > (lastSale.get(k) || 0)) lastSale.set(k, t); }
    const dm = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent' });
    const rows = [...G.values()].map(g => {
      const { c, p: q } = g, d = c.profit - q.profit, up0 = q.units ? q.profit / q.units : null, up1 = c.units ? c.profit / c.units : null;
      const pr0 = q.units ? q.revenue / q.units : null, pr1 = c.units ? c.revenue / c.units : null;
      const skus = S.skus.filter(x => String(x.productId) === g.pid), stock = skus.reduce((s2, x) => s2 + ((S.econ.get(x.skuId) || {}).stock || 0), 0);
      const out = skus.filter(x => (S.econ.get(x.skuId) || {}).stock === 0 && (prev.get(C.skuKey(x.skuId)) || { units: 0 }).units > 0);
      const ad0 = (adsP.get(g.pid) || { spent: 0 }).spent, ad1 = (adsC.get(g.pid) || { spent: 0 }).spent, last = lastSale.get(g.pid);
      const sig = [];
      if (pr0 && pr1 && Math.abs(pr1 / pr0 - 1) >= 0.05) sig.push(`средняя цена продажи ${pct(pr1, pr0)}: ${fs(pr0)} → ${fs(pr1)} сум`);
      if (q.units >= 3 && Math.abs(c.units / q.units - 1) >= 0.2) sig.push(`продано ${pct(c.units, q.units)}: ${q.units} → ${c.units} шт`);
      if (!q.units && c.units) sig.push('в прошлом периоде продаж не было');
      if (up0 !== null && up1 !== null && Math.abs(up1 - up0) >= Math.max(Math.abs(up0) * 0.1, 500)) sig.push(`прибыль с продажи ${fs(up0)} → ${fs(up1)} сум`);
      if (Math.abs(ad1 - ad0) >= 1) sig.push(`реклама ${fs(ad0)} → ${fs(ad1)} сум`);
      if (q.returns + c.returns >= 3 && c.returns >= q.returns * 1.5 + 1) sig.push(`возвратов ${q.returns} → ${c.returns}`);
      if (out.length) sig.push(`закончился${skus.length > 1 ? ` (${out.length} из ${skus.length} вариантов)` : ''}: остаток ${stock} шт${last ? `, последняя продажа ${dm(last)}` : ''}`);
      else if (stock === 0 && skus.length && c.units < q.units) sig.push(`остатка нет${last ? `, последняя продажа ${dm(last)}` : ''}`);
      if (c.np || q.np) sig.push('нет закупки — прибыль завышена');
      return { g, d, vol: up0 === null ? null : (c.units - q.units) * up0, per: up0 === null || up1 === null ? null : c.units * (up1 - up0), sig, ad0, ad1 };
    }).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
    const top = rows.slice(0, 6), rest = rows.slice(6).reduce((s2, x) => s2 + x.d, 0);
    const ex = (f, t) => { const m = {}; for (const r of C.expenseRows(S.payments, f, t, S.finIdx)) { const k = r.source || 'Прочее'; m[k] = (m[k] || 0) + r.cost; } return m; };
    const e1 = ex(P.f, P.t), e0 = ex(P.pf, P.pt), dExp = a.expenses - b.expenses;
    const dProd = rows.reduce((s2, x) => s2 + x.d, 0);
    return { ...pinfo(P), прошлый_период: { с: ymd(P.pf), по: ymd(P.pt - 1) },
      итоги: { выручка: pair(a.revenue, b.revenue), чистая_прибыль: pair(a.net, b.net), маржа_проц: { было: r1(b.netMargin), стало: r1(a.netMargin) }, заказов: pair(a.orderCount, b.orderCount), продано_шт: pair(a.units, b.units), расходы_uzum: pair(a.expenses, b.expenses) },
      из_чего_изменение_чистой_прибыли: { прибыль_товаров: r0(dProd), расходы_uzum: r0(-dExp), итого: r0(a.net - b.net) },
      товары_больше_всего_повлияли: top.map(x => ({ товар: x.g.title, изменение_прибыли: r0(x.d), прибыль: { было: r0(x.g.p.profit), стало: r0(x.g.c.profit) }, продано_шт: { было: x.g.p.units, стало: x.g.c.units },
        ...(x.vol !== null ? { из_за_количества: r0(x.vol), из_за_прибыли_с_продажи: r0(x.per) } : {}), признаки: x.sig, ...(isOver(P) ? { сейчас_за_30_дней: nowOf(x.g.pid) } : {}) })),
      ...(rows.length > 6 ? { остальные_товары_вместе: r0(rest) } : {}),
      расходы_uzum_по_статьям: Object.keys({ ...e0, ...e1 }).map(k => ({ статья: k, было: r0(e0[k] || 0), стало: r0(e1[k] || 0) })).sort((x, y) => Math.abs(y.стало - y.было) - Math.abs(x.стало - x.было)).slice(0, 5) };
  },

  async ads_report({ period: p, sku_id, query }) {
    const P = await period(p); if (P.error) return P;
    let s = sku_id ? skuBy(sku_id) : null;
    if (!s && query) { s = searchProducts(String(query))[0] || null; if (!s) return { error: `Товар «${query}» не найден` }; }
    const R = ADS.adsBrief(P.f, P.t, { productId: s ? s.productId : null, limit: 10 });
    if (!R.платежей) return { ...pinfo(P), реклама: 'списаний за рекламу (Буст заказов) за период нет', примечание: 'Hisob видит рекламу по списаниям Uzum в расходах; рекламного кабинета в Seller API нет' };
    const note = 'списания уже вычтены в «Расходах Uzum» и в чистой прибыли; прибыль с продажи (1 шт) — по закупке и выплате Uzum этой продажи';
    if (s) return R.товары.length ? { ...pinfo(P), ...R.товары[0], реклама_магазина_всего: R.потрачено_всего, примечание: note } : { ...pinfo(P), товар: s.title, реклама: 'у этого товара списаний за Буст за период нет', реклама_магазина_всего: R.потрачено_всего };
    const m = adMonth();
    if (isOver(P)) R.товары = R.товары.map(x => ({ ...x, ...(x.product_id ? { сейчас_за_30_дней: nowOf(x.product_id) } : {}) }));
    return { ...pinfo(P), ...R, ...(m.limit ? { лимит_на_этот_месяц: { лимит: r0(m.limit), потрачено_с_начала_месяца: r0(m.spent), проц: r0(m.share) } } : {}), примечание: note };
  },

  // Факты о товаре для подбора ключевых фраз и минус-слов; сами списки пишет модель. Запросы из отчёта — данные.
  async ad_keywords({ sku_id, query, phrase, queries }) {
    let s = sku_id ? skuBy(sku_id) : null;
    if (!s && query) s = searchProducts(String(query))[0] || null;
    if (!s && !phrase && !query) return { error: 'Нужен товар (sku_id или название) или фраза' };
    const req = ADS.kwRequest({ sku: s, phrase: phrase || (s ? '' : query || ''), report: String(queries || '').slice(0, 20000) }), rep = req.report;
    const [f, t] = C.rangeOf({ key: 'd30' }), ad = s ? ADS.adsBrief(f, t, { productId: s.productId }).товары[0] : null;
    const vars = s ? [...new Set(S.skus.filter(x => String(x.productId) === String(s.productId)).map(x => x.variant).filter(Boolean))] : [];
    const e = s && S.econ.get(s.skuId), idle = ADS.idleQueries(rep);
    return { ...(s ? { товар: s.title, категория: s.category || null, варианты: vars.slice(0, 20), цена: r0((e && e.price) || s.price) } : { фраза: phrase || query }),
      ...(ad ? { буст_за_30_дней: { потрачено: ad.потрачено, заказов: ad.заказов_с_рекламы, ставка_проц: ad.средняя_ставка_проц, вывод: ad.вывод } } : {}),
      ...(rep.rows.length ? { отчёт: { запросов: rep.rows.length, колонки: rep.head || 'без заголовка', клики_без_заказов: idle.slice(0, 10).map(r => `${r.q} — ${r.clicks}`), запросы: rep.rows.slice(0, 60).map(r => [r.q, r.clicks ?? null, r.orders ?? null].filter(v => v !== null).join(' | ')) } } : {}),
      как_ответить: 'Группы: основные, синонимы, ошибки и опечатки, транслит, узбекский латиница и кириллица; затем минус-слова с причиной в 2–5 слов; если есть отчёт — какие запросы оставить и какие в минус. Каждая фраза с новой строки, без нумерации, строчными. Не выдумывай свойств товара. Полный подбор с кнопками «Скопировать всё» — в разделе «Реклама».' };
  },

  async propose_price({ sku_id, new_price, reason }, ctx) {
    const s = skuBy(sku_id); if (!s) return { error: 'Товар не найден — сначала find_products' };
    const p = Math.round(Number(new_price));
    if (!Number.isFinite(p) || p <= 0 || p > 1e10) return { error: 'Цена должна быть целым числом сумов больше нуля' };
    const e = S.econ.get(s.skuId) || {}, now = e.price || s.price;
    if (now && Math.abs(p / now - 1) > 0.5) return { error: `Новая цена отличается от нынешней цены продажи (${r0(now)} сум) больше чем на 50%. Перепроверь расчёт; если так и надо — объясни продавцу.` };
    const comm = e.price && e.comm !== null && e.comm !== undefined ? e.comm * p / e.price : null;
    const unit = e.purchase !== null && e.purchase !== undefined && comm !== null ? p - e.purchase - comm - (e.logi || 0) : null;
    ctx.actions.push({ type: 'price', skuId: s.skuId, price: p });
    return { кнопка: 'показана продавцу — цена изменится, только если он нажмёт и подтвердит', товар: pname(s), цена_продажи_сейчас: r0(now), новая_цена: p, прибыль_с_продажи_сейчас: r0(e.unit), прибыль_с_продажи_после: r0(unit), причина: reason || null };
  },

  async propose_confirm_orders(_, ctx) {
    if (!S.orders.length) return { error: 'Новых заказов нет' };
    ctx.actions.push({ type: 'confirm_orders' });
    return { кнопка: `показана продавцу: подтвердить ${S.orders.length}`, новых_заказов: S.orders.length };
  },
};
// Цены, которые считает код, а не модель: при какой цене продажа в ноль и при какой даёт 20% маржи.
// Комиссия Uzum — доля от цены, закупка и логистика — сумма на штуку.
function priceHints(_s, e) {
  if (!e.price || e.purchase === null || e.purchase === undefined || e.comm === null || e.comm === undefined) return { безубыточная_цена: 'не посчитать: нет закупки или комиссии' };
  const rate = e.comm / e.price, fixed = e.purchase + (e.logi || 0), up = v => (v > 0 && Number.isFinite(v) ? Math.ceil(v / 100) * 100 : null);
  return { доля_комиссии_проц: r1(rate * 100), безубыточная_цена: up(fixed / (1 - rate)), цена_для_маржи_20_проц: rate < 0.8 ? up(fixed / (1 - rate - 0.2)) : null };
}
const sum = (rows, j) => rows.reduce((a, r) => a + (Number.isFinite(r[j]) ? r[j] : 0), 0);

export const STATUS = { find_products: 'ищет товары…', product_stats: 'считает по товарам…', sales_summary: 'считает итоги…', top_products: 'сравнивает товары…', sales_by_day: 'смотрит по дням…', expenses: 'смотрит расходы…', returns_report: 'разбирает возвраты…', product_reviews: 'читает отзывы…', stock: 'смотрит остатки…', orders: 'смотрит заказы…', period_change: 'сравнивает с прошлым периодом…', ads_report: 'считает рекламу…', ad_keywords: 'подбирает фразы…', propose_price: 'готовит кнопку…', propose_confirm_orders: 'готовит кнопку…' };

export async function runTool(name, input, ctx) {
  const f = RUN[name];
  if (!f) return { error: `Нет инструмента ${name}` };
  try { ctx.used.push(name); return await f(input && typeof input === 'object' ? input : {}, ctx); } catch (e) { return { error: 'Не получилось посчитать: ' + String((e && e.message) || e).slice(0, 200) }; }
}

const PERIOD = { type: 'string', description: 'today, yesterday, d7, d30, mtd (этот месяц), last (прошлый месяц), d90, screen (период на экране), месяц 2026-11, день 2026-11-03 или диапазон 2026-11-01..2026-11-15' };
const SHOW = { type: 'boolean', description: 'true — под ответом кабинет нарисует карточку (плитки, график, рейтинг или таблицу). Ставь true, только если продавец сам просит показать, список, таблицу, сравнение, график или «по всем товарам», или ответ — список больше 5 позиций. На вопросы «почему», «как», «что делать», «сколько» — не ставь: ответь текстом.' };
export const TOOLS = [
  { name: 'find_products', description: 'Найти товары магазина по названию, части названия, артикулу или штрихкоду (понимает русский, узбекский, латиницу и опечатки). Возвращает sku_id для других инструментов и товары целиком (все варианты вместе) за 30 дней.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Название или артикул, например «чехол iphone 15» или «MS-15»' }, limit: { type: 'integer' } }, required: ['query'] } },
  { name: 'product_stats', description: 'Всё по товарам за период. итоги_по_товарам_все_варианты — готовая сумма по всем размерам и цветам товара (на «сколько продали …» отвечай ею), в ней по_цвету_и_размеру — суммы по каждому цвету и размеру, вариантов_в_плюсе и вариантов_в_минусе, средняя цена за период; дальше — по вариантам: продажи, выручка, прибыль, возвраты и причины, остаток, экономика одной продажи (безубыточная цена, цена для маржи 20%), сравнение с прошлым периодом.', input_schema: { type: 'object', properties: { sku_ids: { type: 'array', items: { type: 'string' }, description: 'sku_id из find_products, до 40; для разбивки по вариантам передай все sku_ids товара' }, period: PERIOD, at_price: { type: 'integer', description: 'цена «а если»: вернёт прибыль с одной продажи при этой цене (при_цене), без кнопки' }, discount_pct: { type: 'number', description: '«а если скидка 20%»: то же, но от нынешней цены каждого варианта, и сколько прибыли потеряется при тех же продажах' }, show: SHOW }, required: ['sku_ids'] } },
  { name: 'sales_summary', description: 'Итоги магазина за период: выручка, комиссия, логистика, возвраты, выплата Uzum, закупка, расходы, чистая прибыль, маржа, заказы — и прошлый такой же период. Если продавец вписал аренду, зарплату или налог — и сколько остаётся после них.', input_schema: { type: 'object', properties: { period: PERIOD, show: SHOW }, required: ['period'] } },
  { name: 'top_products', description: 'Рейтинг товаров за период: лучшие или худшие по выручке, прибыли, продажам, марже, возвратам, с готовыми итогами по магазину и по показанным строкам.', input_schema: { type: 'object', properties: { period: PERIOD, sort_by: { type: 'string', enum: ['revenue', 'profit', 'units', 'margin', 'returns', 'return_rate'] }, direction: { type: 'string', enum: ['desc', 'asc'] }, limit: { type: 'integer' }, group: { type: 'string', enum: ['product', 'variant'], description: 'product — товар целиком, все варианты вместе (если спросили про товары); variant — каждый размер и цвет отдельно' }, show: SHOW }, required: ['period'] } },
  { name: 'sales_by_day', description: 'Тренд: продажи и прибыль по дням (за 1–2 дня — по часам, больше двух месяцев — по неделям), по магазину, товару целиком или одному варианту. Итог, среднее, лучший и худший шаг уже посчитаны.', input_schema: { type: 'object', properties: { period: PERIOD, sku_id: { type: 'string' }, whole_product: { type: 'boolean', description: 'true — весь товар этого sku_id, все размеры и цвета вместе; false — только этот вариант' }, metric: { type: 'string', enum: ['revenue', 'profit', 'units'], description: 'что показать на графике сначала' }, show: SHOW }, required: ['period'] } },
  { name: 'period_change', description: 'Почему изменились прибыль, выручка или маржа: итоги к прошлому такому же периоду, какие товары больше всего повлияли (из-за количества или прибыли с продажи) и признаки по каждому — цена, продажи, реклама, возвраты, закончился ли; расходы Uzum по статьям.', input_schema: { type: 'object', properties: { period: PERIOD } } },
  { name: 'expenses', description: 'Расходы Uzum за период по статьям: хранение, логистика возвратов, реклама, штрафы и прочее.', input_schema: { type: 'object', properties: { period: PERIOD, show: SHOW }, required: ['period'] } },
  { name: 'returns_report', description: 'Возвраты (покупатель получил и вернул) и отмены (до получения) за период. Без товара: доли, причины, варианты, которые возвращают заметно чаще нормы (с лишними штуками и жалобой из отзывов). С товаром: каждый вариант (размер, цвет) против нормы (медиана других вариантов), причины, жалобы в отзывах с цитатами и упоминания вариантов.', input_schema: { type: 'object', properties: { period: PERIOD, sku_id: { type: 'string', description: 'любой sku_id товара — разбор по всем его вариантам' }, query: { type: 'string', description: 'название товара, если sku_id нет' }, what: { type: 'string', enum: ['returns', 'cancels', 'both'], description: 'что спросили: только возвраты, только отмены или всё' }, show: SHOW }, required: ['period'] } },
  { name: 'product_reviews', description: 'Отзывы покупателей с uzum.uz: по товару — оценки, за 30 дней, плохие без ответа, темы, жалобы рядом с возвратами по той же причине, короткие цитаты, упоминания размеров и цветов, тексты; без товара — оценки товаров, темы жалоб с цитатами, свежие плохие отзывы.', input_schema: { type: 'object', properties: { sku_id: { type: 'string' }, query: { type: 'string', description: 'название товара, если sku_id нет' }, only_negative: { type: 'boolean', description: 'только отзывы на 1–3 звезды' }, limit: { type: 'integer', description: 'сколько текстов отзывов, до 20' }, show: SHOW } } },
  { name: 'stock', description: 'Товары, которые скоро закончатся: остаток, продажи в день, на сколько дней хватит, сколько и до какого числа заказать у поставщика, прибыль за 30 дней и с продажи, ABC — что пополнить первым. Ещё деньги в остатках, неликвид и даты заказа у поставщика.', input_schema: { type: 'object', properties: { max_days: { type: 'integer', description: 'показать товары, которых хватит не больше чем на столько дней (по умолчанию 14)' }, show: SHOW } } },
  { name: 'ads_report', description: 'Реклама «Буст заказов» за период по списаниям Uzum: потрачено, доля от выручки (ДРР), заказы с Буста из всех; по товарам — заказы, ставка, прибыль с продажи (1 шт) до и после рекламы, ставка без убытка и ставка для цели продавца, вывод.', input_schema: { type: 'object', properties: { period: PERIOD, sku_id: { type: 'string' }, query: { type: 'string', description: 'название товара, если sku_id нет' } }, required: ['period'] } },
  { name: 'ad_keywords', description: 'Для рекламы в поиске Uzum: факты о товаре (название, категория, варианты, цена, Буст) и разбор вставленного продавцом отчёта по запросам — чтобы ты составил ключевые фразы и минус-слова.', input_schema: { type: 'object', properties: { sku_id: { type: 'string' }, query: { type: 'string', description: 'название товара' }, phrase: { type: 'string', description: 'фраза продавца, если товара нет' }, queries: { type: 'string', description: 'отчёт по поисковым запросам, как вставил продавец' } } } },
  { name: 'orders', description: 'Новые заказы, которые ждут подтверждения, и срок.', input_schema: { type: 'object', properties: {} } },
  { name: 'propose_price', description: 'Предложить продавцу новую цену товара: под ответом появится кнопка. Цена изменится, только если продавец нажмёт и подтвердит.', input_schema: { type: 'object', properties: { sku_id: { type: 'string' }, new_price: { type: 'integer', description: 'новая цена продажи в сумах' }, reason: { type: 'string' } }, required: ['sku_id', 'new_price'] } },
  { name: 'propose_confirm_orders', description: 'Предложить подтвердить все новые заказы: появится кнопка, продавец подтвердит сам.', input_schema: { type: 'object', properties: {} } },
];
