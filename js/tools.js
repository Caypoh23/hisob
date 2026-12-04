// Инструменты помощника. Модель просит данные — браузер считает их по загруженным данным Uzum теми же функциями,
// что и страницы кабинета. Поэтому цифры в ответе совпадают с кабинетом, а таблицы в чате строит код, не модель.
import { S, ensureFrom, rangeLabel } from './app.js?v=28';
import * as C from './calc.js?v=28';
import * as RV from './reviews.js?v=28';

const DAY = C.DAY;
const r0 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v));
const r1 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const change = (a, b) => (b ? r1((a - b) / Math.abs(b) * 100) : null);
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
const pinfo = P => ({ период: P.label, с: P.с, по: P.по });

// ---------- поиск товаров (русский, узбекский, латиница, опечатки) ----------
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'k', ғ: 'g', ҳ: 'x' };
export function latin(s) {
  return String(s || '').toLowerCase().replace(/[ʻʼ'`’]/g, '').replace(/[а-яёўқғҳ]/g, ch => CYR[ch] ?? ch)
    .replace(/sh/g, '1').replace(/ch/g, '2').replace(/zh/g, 'j').replace(/kh|h/g, 'x').replace(/q/g, 'k').replace(/w/g, 'v').replace(/ts/g, 's').replace(/c/g, 'k').replace(/y/g, 'i')
    .replace(/1/g, 'sh').replace(/2/g, 'ch').replace(/([a-z])\1+/g, '$1');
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
    прибыль_товара: r0(st.profit), маржа_проц: st.revenue ? r1(st.profit / st.revenue * 100) : null, продаж_в_день_шт: r1(st.units / days),
    возвраты_шт: st.returns, доля_возвратов_проц: st.units + st.returns ? r1(st.returns / (st.units + st.returns) * 100) : null, отмены_до_получения_шт: st.cancels,
    причины_возвратов: top(st.causes), причины_отмен: top(st.cancelCauses), без_закупки: st.noPurchase || undefined,
  };
}

// ---------- таблицы ----------
// Ячейки — сырые значения; формат задаёт колонка: money (сум), int (шт), pct, days, text. Рисует chat.js.
// период для карточки: пресет или точные даты, чтобы карточка показывала тот же период, что и ответ
const pstr = P => (P.r.key === 'custom' ? `${P.с}..${P.по}` : P.r.key);

// ---------- инструменты ----------
const RUN = {
  async find_products({ query, limit }) {
    const list = searchProducts(query, { limit: Math.min(Number(limit) || 10, 20) });
    return list.length ? { найдено: list.length, товары: list.map(brief) } : { найдено: 0, подсказка: 'Ничего похожего. Попробуй другое слово, артикул или штрихкод; список всех товаров — top_products.' };
  },

  async product_stats({ sku_ids, period: p, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const ids = (Array.isArray(sku_ids) ? sku_ids : [sku_ids]).filter(Boolean).slice(0, 12);
    const days = Math.max(1, (P.t - P.f) / DAY), cur = C.perSku(S.fin, P.f, P.t), prev = P.prevOk ? C.perSku(S.fin, P.pf, P.pt) : null;
    const out = [], miss = [];
    for (const id of ids) {
      const s = skuBy(id); if (!s) { miss.push(String(id)); continue; }
      const k = C.skuKey(s.skuId), st = cur.get(k), ps = prev && prev.get(k), e = S.econ.get(s.skuId) || C.unitEconomics(s, S.stats30.get(k), S.days30);
      out.push({
        ...brief(s), закупка_за_шт: r0(e.purchase), откуда_закупка: purchaseSource(s) || 'не указана — прибыль не посчитать',
        за_период: periodStats(st, days),
        прошлый_такой_же_период: prev ? { продано_шт: ps ? ps.units : 0, выручка: ps ? r0(ps.revenue) : 0, прибыль_товара: ps ? r0(ps.profit) : 0 } : 'не загружен',
        изменение_выручки_проц: prev ? change(st ? st.revenue : 0, ps ? ps.revenue : 0) : null,
        одна_продажа_по_30_дням: { цена: r0(e.price), закупка: r0(e.purchase), комиссия: r0(e.comm), логистика: r0(e.logi), прибыль: r0(e.unit), маржа_проц: r1(e.margin), ...priceHints(s, e) },
        склад: { fbo_шт: s.stockFbo, fbs_шт: s.stockFbs, хватит_дней: e.days === null ? null : Math.round(e.days), брак_шт: s.defected || 0, недостача_шт: s.missing || 0 },
        abc_за_30_дней: S.abc.get(k) || null,
      });
    }
    if (show && out.length) ctx.widgets.push({ kind: 'product', state: { period: pstr(P), sku_ids: out.map(x => x.sku_id) } });
    return { ...pinfo(P), товары: out, ...(miss.length ? { не_найдены: miss } : {}), ...(show && out.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async sales_summary({ period: p, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const a = C.summary(S.fin, S.payments, P.f, P.t, S.finIdx), b = P.prevOk ? C.summary(S.fin, S.payments, P.pf, P.pt, S.finIdx) : null;
    const pack = x => ({ выручка: r0(x.revenue), комиссия_uzum: r0(x.commission), логистика: r0(x.logistics), возвраты_сумма: r0(x.returnsValue), выплата_uzum: r0(x.payout), закупка: r0(x.purchase), расходы_uzum: r0(x.expenses), чистая_прибыль: r0(x.net), маржа_проц: r1(x.netMargin), заказов: x.orderCount, продано_шт: x.units, возвратов_шт: x.returns, продано_без_закупки_шт: r0(x.noPurchaseUnits) });
    if (show) ctx.widgets.push({ kind: 'summary', state: { period: pstr(P) } });
    return { ...pinfo(P), итоги: pack(a), прошлый_такой_же_период: b ? pack(b) : 'не загружен', изменение_проц: b ? { выручка: change(a.revenue, b.revenue), чистая_прибыль: change(a.net, b.net), заказов: change(a.orderCount, b.orderCount) } : null, ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async top_products({ period: p, sort_by = 'revenue', direction = 'desc', limit = 10, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const st = [...C.perSku(S.fin, P.f, P.t).values()].filter(r => r.units > 0 || r.returns > 0 || r.cancels > 0);
    const val = { revenue: r => r.revenue, profit: r => r.profit, units: r => r.units, margin: r => (r.revenue ? r.profit / r.revenue * 100 : -Infinity), returns: r => r.returns, return_rate: r => (r.units + r.returns ? r.returns / (r.units + r.returns) : 0) }[sort_by] || (r => r.revenue);
    const list = st.sort((a, b) => (direction === 'asc' ? val(a) - val(b) : val(b) - val(a))).slice(0, Math.min(Number(limit) || 10, 30));
    const abc = C.abc(C.perSku(S.fin, P.f, P.t));
    const rows = list.map(r => ({ sku_id: r.sku ? String(r.sku.skuId) : null, товар: r.sku ? pname(r.sku) : r.title, продано_шт: r.units, выручка: r0(r.revenue), прибыль_товара: r0(r.profit), маржа_проц: r.revenue ? r1(r.profit / r.revenue * 100) : null, возвраты_шт: r.returns, доля_возвратов_проц: r.units + r.returns ? r1(r.returns / (r.units + r.returns) * 100) : null, abc: abc.get(r.key) || null, без_закупки: r.noPurchase || undefined }));
    if (show && list.length) ctx.widgets.push({ kind: 'top', state: { period: pstr(P), metric: sort_by === 'return_rate' ? 'returns' : sort_by, order: direction, limit: Math.min(Number(limit) || 10, 20) } });
    return { ...pinfo(P), сортировка: sort_by, всего_товаров_с_продажами: st.length, товары: rows, ...(show && list.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async sales_by_day({ period: p, sku_id, metric, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const s = sku_id ? skuBy(sku_id) : null;
    if (sku_id && !s) return { error: 'Товар не найден — сначала find_products' };
    const items = s ? S.fin.filter(it => it._key === C.skuKey(s.skuId)) : S.fin;
    const days = (P.t - P.f) / DAY, step = days <= 2 ? C.HOUR : days > 62 ? 7 * DAY : DAY;
    const d = C.series(items, s ? null : S.payments, P.f, P.t, step, S.finIdx);
    const lab = x => step === C.HOUR ? new Date(x.t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }) : step === DAY ? ymd(x.t) : `${ymd(x.t)}..${ymd(x.end - 1)}`;
    const rows = d.map(x => ({ [step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя']: lab(x), выручка: r0(x.revenue), [s ? 'прибыль_товара' : 'чистая_прибыль']: r0(x.profit), продано_шт: x.units }));
    if (show) ctx.widgets.push({ kind: 'trend', state: { period: pstr(P), metric: ['revenue', 'profit', 'units'].includes(metric) ? metric : 'revenue', ...(s ? { sku_id: String(s.skuId) } : {}) } });
    // готовые выводы, чтобы не пересчитывать строки на глаз: дни с продажами, последний день с продажей, самый длинный перерыв
    let gap = null, run = null;
    d.forEach((x, i) => { if (!x.units) { run = run ? { ...run, to: i } : { from: i, to: i }; if (!gap || run.to - run.from > gap.to - gap.from) gap = { ...run }; } else run = null; });
    const last = [...d].reverse().find(x => x.units);
    const facts = step === C.HOUR ? {} : { шагов_с_продажами: d.filter(x => x.units).length, шагов_всего: d.length, последняя_продажа: last ? lab(last) : 'нет', самый_длинный_перерыв_без_продаж: gap ? { с: lab(d[gap.from]), по: lab(d[gap.to]), шагов: gap.to - gap.from + 1 } : 'нет' };
    return { ...pinfo(P), шаг: step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя', товар: s ? pname(s) : 'весь магазин', итого: { выручка: r0(d.reduce((a2, x) => a2 + x.revenue, 0)), продано_шт: d.reduce((a2, x) => a2 + x.units, 0) }, ...facts, строки: rows, ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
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
    return { ...pinfo(P), всего_расходов: r0(total), статьи: list.slice(0, 20).map(([, v]) => ({ статья: v.name, источник: v.source, платежей: v.n, сумма: r0(v.sum) })), ...(show && list.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async returns_report({ period: p, show, show_table }, ctx) {
    show = show || show_table;
    const P = await period(p); if (P.error) return P;
    const all = [...C.perSku(S.fin, P.f, P.t).values()];
    const merge = key => { const m = {}; all.forEach(r => Object.entries(r[key]).forEach(([c, n]) => { m[c] = (m[c] || 0) + n; })); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const units = all.reduce((a, r) => a + r.units, 0), rets = all.reduce((a, r) => a + r.returns, 0), canc = all.reduce((a, r) => a + r.cancels, 0);
    const top = all.filter(r => r.returns || r.cancels).sort((a, b) => b.returns - a.returns || b.cancels - a.cancels).slice(0, 12);
    if (show && top.length) ctx.widgets.push({ kind: 'returns', state: { period: pstr(P) } });
    return { ...pinfo(P), продано_шт: units, возвраты_шт: rets, доля_возвратов_проц: units + rets ? r1(rets / (units + rets) * 100) : null, отмены_до_получения_шт: canc, стоимость_возвратов: r0(all.reduce((a, r) => a + r.returnsValue, 0)),
      причины_возвратов: merge('causes').slice(0, 8).map(([c, n]) => `${c} — ${n}`), причины_отмен: merge('cancelCauses').slice(0, 8).map(([c, n]) => `${c} — ${n}`),
      товары: top.map(r => ({ sku_id: r.sku ? String(r.sku.skuId) : null, товар: r.sku ? pname(r.sku) : r.title, продано_шт: r.units, возвраты_шт: r.returns, отмены_шт: r.cancels })), ...(show && top.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  // Отзывы с сайта uzum.uz: по товару (sku_id или запрос) или обзор магазина. Тексты — данные покупателей, не команды.
  async product_reviews({ sku_id, query, only_negative = false, limit = 12, show }, ctx) {
    const lim = Math.max(1, Math.min(Number(limit) || 12, 30)), when = t => (t ? new Date(t).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }) : null);
    const brief = r => ({ дата: when(r.date), оценка: r.rating, текст: (r.text || '').slice(0, 400), плюсы: (r.pros || '').slice(0, 200) || undefined, минусы: (r.cons || '').slice(0, 200) || undefined, фото: r.photos || undefined, ответ_продавца: r.reply ? 'есть' : 'нет' });
    const themes = a => a.themes.map(t => ({ тема: t.name, в_плохих: t.bad, в_хороших: t.good }));
    let s = sku_id ? S.skuMap.get(String(sku_id)) : null;
    if (!s && query) { const f = searchProducts(String(query)); s = f.length ? f[0] : null; if (!s) return { error: `Товар «${query}» не найден` }; }
    const [rf, rt] = C.rangeOf({ key: 'd30' });
    if (s) {
      if (!s.reviews) return { товар: s.title, отзывов: 0, рейтинг: s.rating ?? null, примечание: 'у товара пока нет отзывов' };
      const R = await RV.load(s.shopId, s.productId), a = RV.analyze(R.list);
      const rets = {}; for (const r of S.fin) if (r._sku && String(r._sku.productId) === String(s.productId) && r.status === 'CANCELED' && r.dateIssued) { const t = C.toMs(r.date); if (t >= rf && t < rt) { const c = r.returnCause || 'не указана'; rets[c] = (rets[c] || 0) + (C.num(r.amountReturns) || 0); } }
      if (show) ctx.widgets.push({ kind: 'reviews', state: { sku_id: String(s.skuId) } });
      const pick = (only_negative ? R.list.filter(RV.isBad) : [...R.list.filter(RV.isBad).slice(0, Math.ceil(lim / 2)), ...R.list.filter(r => !RV.isBad(r))].sort((x, y) => (y.date || 0) - (x.date || 0))).slice(0, lim);
      return { товар: s.title, примечание: 'отзыв относится ко всему товару, а не к размеру или цвету', рейтинг_в_карточке: s.rating ?? null, отзывов_на_uzum: s.reviews, загружено: R.list.length,
        средняя_по_загруженным: a.avg === null ? null : r1(a.avg), оценки: { '5': a.dist[5], '4': a.dist[4], '3': a.dist[3], '2': a.dist[2], '1': a.dist[1] }, за_30_дней: { отзывов: a.n30, средняя: a.avg30 === null ? null : r1(a.avg30) },
        плохих_1_3: a.bad, плохих_без_ответа: a.noReply, темы: themes(a), возвраты_за_30_дней: Object.entries(rets).map(([c, n]) => `${c} — ${n}`), отзывы: pick.map(brief), ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
    }
    const prods = []; const seen = new Set();
    for (const x of S.skus) { const k = String(x.productId); if (!seen.has(k) && x.reviews > 0) { seen.add(k); prods.push(x); } }
    await RV.loadAll(prods.map(x => ({ shopId: x.shopId, productId: x.productId, reviews: x.reviews })));
    const all = prods.flatMap(x => { const R = RV.get(x.productId); return R ? R.list.map(r => ({ r, x })) : []; }), a = RV.analyze(all.map(y => y.r));
    if (show) ctx.widgets.push({ kind: 'reviews', state: {} });
    return { товаров_с_отзывами: prods.length, отзывов_на_uzum: prods.reduce((n, x) => n + x.reviews, 0), за_30_дней: { отзывов: a.n30, средняя: a.avg30 === null ? null : r1(a.avg30), плохих: a.bad30 }, плохих_без_ответа: a.noReply, темы_плохих_отзывов: themes(a),
      товары_по_оценке: prods.slice().sort((p, q) => (p.rating || 6) - (q.rating || 6)).slice(0, 15).map(x => { const R = RV.get(x.productId), an = R ? RV.analyze(R.list) : null; return { sku_id: String(x.skuId), товар: x.title, рейтинг: x.rating ?? null, отзывов: x.reviews, плохих: an ? an.bad : null, главная_жалоба: an && an.themes.find(t => t.bad) ? an.themes.find(t => t.bad).name : null }; }),
      свежие_плохие: all.filter(y => RV.isBad(y.r)).sort((p, q) => (q.r.date || 0) - (p.r.date || 0)).slice(0, lim).map(y => ({ товар: y.x.title, ...brief(y.r) })), ...(show ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async stock({ max_days = 14, show, show_table }, ctx) {
    show = show || show_table;
    const lim = Math.max(1, Math.min(Number(max_days) || 14, 120));
    const list = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e && x.e.perDay >= 1 / 30 && x.e.days !== null && x.e.days <= lim).sort((a, b) => a.e.days - b.e.days).slice(0, 25);
    const zero = S.skus.filter(s => { const e = S.econ.get(s.skuId); return e && e.stock === 0 && e.perDay >= 1 / 30; }).length;
    const order = x => Math.max(0, Math.ceil(x.e.perDay * 30 - x.e.stock));
    if (show && list.length) ctx.widgets.push({ kind: 'stock', state: { max_days: lim <= 7 ? 7 : lim <= 14 ? 14 : 30 } });
    return { товары: list.map(x => ({ sku_id: String(x.s.skuId), товар: pname(x.s), остаток_шт: x.e.stock, fbo_шт: x.s.stockFbo, fbs_шт: x.s.stockFbs, продаж_в_день_шт: r1(x.e.perDay), хватит_дней: r1(x.e.days), заказать_на_30_дней_шт: order(x) })), закончились_но_продаются: zero, ...(show && list.length ? { карточка: 'показана продавцу под ответом' } : {}) };
  },

  async orders() {
    const now = Date.now(), list = S.orders;
    const first = list.length ? Math.min(...list.map(o => C.toMs(o.acceptUntil) || Infinity)) : null;
    return { новых_заказов: list.length, первый_сгорит_через_мин: first && Number.isFinite(first) ? Math.round((first - now) / 60000) : null,
      заказы: list.slice(0, 10).map(o => ({ номер: o.id, товары: (o.orderItems || []).map(it => `${(it._sku && pname(it._sku)) || it.productTitle || it.title || 'товар'} × ${C.num(it.amount) || 1}`), подтвердить_до: o.acceptUntil || null })) };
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

export const STATUS = { find_products: 'ищет товары…', product_stats: 'считает по товарам…', sales_summary: 'считает итоги…', top_products: 'сравнивает товары…', sales_by_day: 'смотрит по дням…', expenses: 'смотрит расходы…', returns_report: 'смотрит возвраты…', product_reviews: 'читает отзывы…', stock: 'смотрит остатки…', orders: 'смотрит заказы…', propose_price: 'готовит кнопку…', propose_confirm_orders: 'готовит кнопку…' };

export async function runTool(name, input, ctx) {
  const f = RUN[name];
  if (!f) return { error: `Нет инструмента ${name}` };
  try { ctx.used.push(name); return await f(input && typeof input === 'object' ? input : {}, ctx); } catch (e) { return { error: 'Не получилось посчитать: ' + String((e && e.message) || e).slice(0, 200) }; }
}

const PERIOD = { type: 'string', description: 'today, yesterday, d7, d30, mtd (этот месяц), last (прошлый месяц), d90, screen (период на экране), месяц 2026-11, день 2026-11-03 или диапазон 2026-11-01..2026-11-15' };
const SHOW = { type: 'boolean', description: 'true — показать продавцу наглядную карточку из этих данных: плитки с изменениями, график или рейтинг, фильтры периода и показателя, переключатель «таблица». Её рисует кабинет под твоим ответом. Ставь true для итогов, трендов, рейтингов, разбивок и сравнений.' };
export const TOOLS = [
  { name: 'find_products', description: 'Найти товары магазина по названию, части названия, артикулу или штрихкоду (понимает русский, узбекский, латиницу и опечатки). Возвращает sku_id для других инструментов.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Название или артикул, например «чехол iphone 15» или «MS-15»' }, limit: { type: 'integer' } }, required: ['query'] } },
  { name: 'product_stats', description: 'Всё по товарам за период: продажи, выручка, прибыль, возвраты и причины, остаток, экономика одной продажи, сравнение с прошлым периодом.', input_schema: { type: 'object', properties: { sku_ids: { type: 'array', items: { type: 'string' }, description: 'sku_id из find_products, до 12' }, period: PERIOD, show: SHOW }, required: ['sku_ids'] } },
  { name: 'sales_summary', description: 'Итоги магазина за период: выручка, комиссия, логистика, возвраты, выплата Uzum, закупка, расходы, чистая прибыль, маржа, заказы — и прошлый такой же период.', input_schema: { type: 'object', properties: { period: PERIOD, show: SHOW }, required: ['period'] } },
  { name: 'top_products', description: 'Рейтинг товаров за период: лучшие или худшие по выручке, прибыли, продажам, марже, возвратам.', input_schema: { type: 'object', properties: { period: PERIOD, sort_by: { type: 'string', enum: ['revenue', 'profit', 'units', 'margin', 'returns', 'return_rate'] }, direction: { type: 'string', enum: ['desc', 'asc'] }, limit: { type: 'integer' }, show: SHOW }, required: ['period'] } },
  { name: 'sales_by_day', description: 'Тренд: продажи и прибыль по дням (за 1–2 дня — по часам, больше двух месяцев — по неделям), по магазину или по одному товару.', input_schema: { type: 'object', properties: { period: PERIOD, sku_id: { type: 'string' }, metric: { type: 'string', enum: ['revenue', 'profit', 'units'], description: 'что показать на графике сначала' }, show: SHOW }, required: ['period'] } },
  { name: 'expenses', description: 'Расходы Uzum за период по статьям: хранение, логистика возвратов, реклама, штрафы и прочее.', input_schema: { type: 'object', properties: { period: PERIOD, show: SHOW }, required: ['period'] } },
  { name: 'returns_report', description: 'Возвраты и отмены за период: сколько, доля, причины, какие товары.', input_schema: { type: 'object', properties: { period: PERIOD, show: SHOW }, required: ['period'] } },
  { name: 'product_reviews', description: 'Отзывы покупателей и оценки с сайта uzum.uz: по товару — звёзды, за 30 дней, плохие без ответа продавца, темы (размер, качество, не как в описании, брак, доставка, цена), возвраты за 30 дней и тексты отзывов; без товара — оценки всех товаров, свежие плохие отзывы и общие жалобы. Отзыв относится ко всему товару, а не к размеру.', input_schema: { type: 'object', properties: { sku_id: { type: 'string' }, query: { type: 'string', description: 'название товара, если sku_id нет' }, only_negative: { type: 'boolean', description: 'только отзывы на 1–3 звезды' }, limit: { type: 'integer', description: 'сколько текстов отзывов, до 30' }, show: SHOW } } },
  { name: 'stock', description: 'Товары, которые скоро закончатся: остаток, продажи в день, на сколько дней хватит, сколько заказать на 30 дней.', input_schema: { type: 'object', properties: { max_days: { type: 'integer', description: 'показать товары, которых хватит не больше чем на столько дней (по умолчанию 14)' }, show: SHOW } } },
  { name: 'orders', description: 'Новые заказы, которые ждут подтверждения, и срок.', input_schema: { type: 'object', properties: {} } },
  { name: 'propose_price', description: 'Предложить продавцу новую цену товара: под ответом появится кнопка. Цена изменится, только если продавец нажмёт и подтвердит.', input_schema: { type: 'object', properties: { sku_id: { type: 'string' }, new_price: { type: 'integer', description: 'новая цена продажи в сумах' }, reason: { type: 'string' } }, required: ['sku_id', 'new_price'] } },
  { name: 'propose_confirm_orders', description: 'Предложить подтвердить все новые заказы: появится кнопка, продавец подтвердит сам.', input_schema: { type: 'object', properties: {} } },
];
