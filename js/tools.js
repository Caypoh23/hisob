// Инструменты помощника. Модель просит данные — браузер считает их по загруженным данным Uzum теми же функциями,
// что и страницы кабинета. Поэтому цифры в ответе совпадают с кабинетом, а таблицы в чате строит код, не модель.
import { S, ensureFrom, rangeLabel } from './app.js?v=10';
import * as C from './calc.js?v=10';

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
const T = (title, cols, rows, total, note) => ({ title, cols, rows, total: total || null, note: note || null });
const prodCell = s => ({ text: pname(s), img: s.image || null, sub: s.code || null });

// ---------- инструменты ----------
const RUN = {
  async find_products({ query, limit }) {
    const list = searchProducts(query, { limit: Math.min(Number(limit) || 10, 20) });
    return list.length ? { найдено: list.length, товары: list.map(brief) } : { найдено: 0, подсказка: 'Ничего похожего. Попробуй другое слово, артикул или штрихкод; список всех товаров — top_products.' };
  },

  async product_stats({ sku_ids, period: p, show_table }, ctx) {
    const P = await period(p); if (P.error) return P;
    const ids = (Array.isArray(sku_ids) ? sku_ids : [sku_ids]).filter(Boolean).slice(0, 12);
    const days = Math.max(1, (P.t - P.f) / DAY), cur = C.perSku(S.fin, P.f, P.t), prev = P.prevOk ? C.perSku(S.fin, P.pf, P.pt) : null;
    const out = [], miss = [];
    for (const id of ids) {
      const s = skuBy(id); if (!s) { miss.push(String(id)); continue; }
      const k = C.skuKey(s.skuId), st = cur.get(k), ps = prev && prev.get(k), e = S.econ.get(s.skuId) || C.unitEconomics(s, S.stats30.get(k));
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
    if (show_table && out.length) {
      const rows = ids.map(skuBy).filter(Boolean).map(s => { const st = cur.get(C.skuKey(s.skuId)), e = S.econ.get(s.skuId) || {}; return [prodCell(s), st ? st.units : 0, st ? st.revenue : 0, st ? st.profit : 0, st && st.revenue ? st.profit / st.revenue * 100 : null, st ? st.returns : 0, e.stock, e.days]; });
      ctx.tables.push(T(`Товары · ${P.label}`, [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Выручка, сум', f: 'money' }, { t: 'Прибыль, сум', f: 'money' }, { t: 'Маржа', f: 'pct' }, { t: 'Возвраты, шт', f: 'int' }, { t: 'Остаток, шт', f: 'int' }, { t: 'Хватит, дн', f: 'days' }], rows,
        rows.length > 1 ? ['Итого', sum(rows, 1), sum(rows, 2), sum(rows, 3), sum(rows, 2) ? sum(rows, 3) / sum(rows, 2) * 100 : null, sum(rows, 5), sum(rows, 6), null] : null, 'Прибыль товара — без общих расходов Uzum на хранение и т.п.'));
    }
    return { ...pinfo(P), товары: out, ...(miss.length ? { не_найдены: miss } : {}), ...(show_table && out.length ? { таблица: 'показана продавцу' } : {}) };
  },

  async sales_summary({ period: p, show_table }, ctx) {
    const P = await period(p); if (P.error) return P;
    const a = C.summary(S.fin, S.payments, P.f, P.t, S.finIdx), b = P.prevOk ? C.summary(S.fin, S.payments, P.pf, P.pt, S.finIdx) : null;
    const pack = x => ({ выручка: r0(x.revenue), комиссия_uzum: r0(x.commission), логистика: r0(x.logistics), возвраты_сумма: r0(x.returnsValue), выплата_uzum: r0(x.payout), закупка: r0(x.purchase), расходы_uzum: r0(x.expenses), чистая_прибыль: r0(x.net), маржа_проц: r1(x.netMargin), заказов: x.orderCount, продано_шт: x.units, возвратов_шт: x.returns, продано_без_закупки_шт: r0(x.noPurchaseUnits) });
    if (show_table) {
      const L = [['Выручка', 'revenue'], ['Комиссия Uzum', 'commission', -1], ['Логистика', 'logistics', -1], ['Возвраты', 'returnsValue', -1], ['Выплата от Uzum', 'payout'], ['Закупка', 'purchase', -1], ['Расходы Uzum', 'expenses', -1], ['Чистая прибыль', 'net'], ['Маржа', 'netMargin', 1, 'pct'], ['Заказы', 'orderCount', 1, 'int']];
      ctx.tables.push(T(`Итоги · ${P.label}`, [{ t: 'Показатель', f: 'text' }, { t: P.label, f: 'mixed' }, ...(b ? [{ t: 'Прошлый период', f: 'mixed' }, { t: 'Изменение', f: 'chg' }] : [])],
        L.map(([n, k, sign = 1, f = 'money']) => [n, { v: a[k] * (f === 'money' ? sign : 1), f }, ...(b ? [{ v: b[k] * (f === 'money' ? sign : 1), f }, f === 'pct' ? { v: a[k] !== null && b[k] !== null ? a[k] - b[k] : null, f: 'pp' } : { v: change(a[k], b[k]), f: 'chg' }] : [])]), null,
        'Чистая прибыль = выплата Uzum − закупка − расходы Uzum.'));
    }
    return { ...pinfo(P), итоги: pack(a), прошлый_такой_же_период: b ? pack(b) : 'не загружен', изменение_проц: b ? { выручка: change(a.revenue, b.revenue), чистая_прибыль: change(a.net, b.net), заказов: change(a.orderCount, b.orderCount) } : null, ...(show_table ? { таблица: 'показана продавцу' } : {}) };
  },

  async top_products({ period: p, sort_by = 'revenue', direction = 'desc', limit = 10, show_table }, ctx) {
    const P = await period(p); if (P.error) return P;
    const st = [...C.perSku(S.fin, P.f, P.t).values()].filter(r => r.units > 0 || r.returns > 0 || r.cancels > 0);
    const val = { revenue: r => r.revenue, profit: r => r.profit, units: r => r.units, margin: r => (r.revenue ? r.profit / r.revenue * 100 : -Infinity), returns: r => r.returns, return_rate: r => (r.units + r.returns ? r.returns / (r.units + r.returns) : 0) }[sort_by] || (r => r.revenue);
    const list = st.sort((a, b) => (direction === 'asc' ? val(a) - val(b) : val(b) - val(a))).slice(0, Math.min(Number(limit) || 10, 30));
    const abc = C.abc(C.perSku(S.fin, P.f, P.t));
    const rows = list.map(r => ({ sku_id: r.sku ? String(r.sku.skuId) : null, товар: r.sku ? pname(r.sku) : r.title, продано_шт: r.units, выручка: r0(r.revenue), прибыль_товара: r0(r.profit), маржа_проц: r.revenue ? r1(r.profit / r.revenue * 100) : null, возвраты_шт: r.returns, доля_возвратов_проц: r.units + r.returns ? r1(r.returns / (r.units + r.returns) * 100) : null, abc: abc.get(r.key) || null, без_закупки: r.noPurchase || undefined }));
    if (show_table && list.length) {
      const tr = list.map(r => [r.sku ? prodCell(r.sku) : { text: r.title, img: r.img }, r.units, r.revenue, r.profit, r.revenue ? r.profit / r.revenue * 100 : null, r.returns, abc.get(r.key) || '']);
      const name = { revenue: 'по выручке', profit: 'по прибыли', units: 'по продажам', margin: 'по марже', returns: 'по возвратам', return_rate: 'по доле возвратов' }[sort_by] || '';
      ctx.tables.push(T(`${direction === 'asc' ? 'Худшие' : 'Лучшие'} товары ${name} · ${P.label}`, [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Выручка, сум', f: 'money' }, { t: 'Прибыль, сум', f: 'money' }, { t: 'Маржа', f: 'pct' }, { t: 'Возвраты, шт', f: 'int' }, { t: 'ABC', f: 'text' }], tr,
        tr.length > 1 ? ['Итого', sum(tr, 1), sum(tr, 2), sum(tr, 3), sum(tr, 2) ? sum(tr, 3) / sum(tr, 2) * 100 : null, sum(tr, 5), ''] : null, 'Прибыль товара — без общих расходов Uzum.'));
    }
    return { ...pinfo(P), сортировка: sort_by, всего_товаров_с_продажами: st.length, товары: rows, ...(show_table && list.length ? { таблица: 'показана продавцу' } : {}) };
  },

  async sales_by_day({ period: p, sku_id, show_table }, ctx) {
    const P = await period(p); if (P.error) return P;
    const s = sku_id ? skuBy(sku_id) : null;
    if (sku_id && !s) return { error: 'Товар не найден — сначала find_products' };
    const items = s ? S.fin.filter(it => it._key === C.skuKey(s.skuId)) : S.fin;
    const days = (P.t - P.f) / DAY, step = days <= 2 ? C.HOUR : days > 62 ? 7 * DAY : DAY;
    const d = C.series(items, s ? null : S.payments, P.f, P.t, step, S.finIdx);
    const lab = x => step === C.HOUR ? new Date(x.t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }) : step === DAY ? ymd(x.t) : `${ymd(x.t)}..${ymd(x.end - 1)}`;
    const rows = d.map(x => ({ [step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя']: lab(x), выручка: r0(x.revenue), [s ? 'прибыль_товара' : 'чистая_прибыль']: r0(x.profit), продано_шт: x.units }));
    if (show_table) {
      ctx.tables.push(T(`${s ? pname(s) + ' · ' : ''}${step === C.HOUR ? 'по часам' : step === DAY ? 'по дням' : 'по неделям'} · ${P.label}`, [{ t: step === C.HOUR ? 'Час' : step === DAY ? 'День' : 'Неделя', f: 'text' }, { t: 'Выручка, сум', f: 'money' }, { t: s ? 'Прибыль, сум' : 'Чистая прибыль, сум', f: 'money' }, { t: 'Продано, шт', f: 'int' }],
        d.map(x => [step === DAY ? new Date(x.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'Asia/Tashkent' }) : lab(x), x.revenue, x.profit, x.units]),
        ['Итого', d.reduce((a, x) => a + x.revenue, 0), d.reduce((a, x) => a + x.profit, 0), d.reduce((a, x) => a + x.units, 0)]));
    }
    return { ...pinfo(P), шаг: step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя', товар: s ? pname(s) : 'весь магазин', строки: rows, ...(show_table ? { таблица: 'показана продавцу' } : {}) };
  },

  async expenses({ period: p, show_table }, ctx) {
    const P = await period(p); if (P.error) return P;
    const ex = C.expenseRows(S.payments, P.f, P.t, S.finIdx), total = ex.reduce((a, r) => a + r.cost, 0);
    // у Uzum в названии платежа номер заказа, ID товара и дата — статья без них
    const kind = r => (String(r.name || '').split(/[.,(:;]/)[0].replace(/№|#/g, '').replace(/\d+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)) || r.source || 'Прочее';
    const by = {}; for (const r of ex) { const k = `${r.source || ''}\u0001${kind(r)}`; by[k] = by[k] || { name: kind(r), source: r.source, sum: 0, n: 0 }; by[k].sum += r.cost; by[k].n++; }
    const list = Object.entries(by).sort((a, b) => b[1].sum - a[1].sum);
    if (show_table && list.length) ctx.tables.push(T(`Расходы Uzum · ${P.label}`, [{ t: 'Статья', f: 'text' }, { t: 'Источник', f: 'text' }, { t: 'Платежей', f: 'int' }, { t: 'Сумма, сум', f: 'money' }, { t: 'Доля', f: 'pct' }],
      list.map(([, v]) => [v.name, v.source || '', v.n, v.sum, total ? v.sum / total * 100 : null]), ['Итого', '', ex.length, total, 100], 'Логистика проданных заказов уже вычтена из выплаты, здесь её нет.'));
    return { ...pinfo(P), всего_расходов: r0(total), статьи: list.slice(0, 20).map(([, v]) => ({ статья: v.name, источник: v.source, платежей: v.n, сумма: r0(v.sum) })), ...(show_table && list.length ? { таблица: 'показана продавцу' } : {}) };
  },

  async returns_report({ period: p, show_table }, ctx) {
    const P = await period(p); if (P.error) return P;
    const all = [...C.perSku(S.fin, P.f, P.t).values()];
    const merge = key => { const m = {}; all.forEach(r => Object.entries(r[key]).forEach(([c, n]) => { m[c] = (m[c] || 0) + n; })); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const units = all.reduce((a, r) => a + r.units, 0), rets = all.reduce((a, r) => a + r.returns, 0), canc = all.reduce((a, r) => a + r.cancels, 0);
    const top = all.filter(r => r.returns || r.cancels).sort((a, b) => b.returns - a.returns || b.cancels - a.cancels).slice(0, 12);
    if (show_table && top.length) ctx.tables.push(T(`Возвраты и отмены · ${P.label}`, [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Возвраты, шт', f: 'int' }, { t: 'Доля возвратов', f: 'pct' }, { t: 'Отмены, шт', f: 'int' }, { t: 'Главная причина', f: 'text' }],
      top.map(r => { const c = Object.entries({ ...r.cancelCauses, ...r.causes }).sort((a, b) => b[1] - a[1])[0]; return [r.sku ? prodCell(r.sku) : { text: r.title, img: r.img }, r.units, r.returns, r.units + r.returns ? r.returns / (r.units + r.returns) * 100 : null, r.cancels, c ? c[0] : '—']; }),
      ['Итого', units, rets, units + rets ? rets / (units + rets) * 100 : null, canc, ''], 'Возврат — покупатель вернул после получения; отмена — не забрал или отменил до получения.'));
    return { ...pinfo(P), продано_шт: units, возвраты_шт: rets, доля_возвратов_проц: units + rets ? r1(rets / (units + rets) * 100) : null, отмены_до_получения_шт: canc, стоимость_возвратов: r0(all.reduce((a, r) => a + r.returnsValue, 0)),
      причины_возвратов: merge('causes').slice(0, 8).map(([c, n]) => `${c} — ${n}`), причины_отмен: merge('cancelCauses').slice(0, 8).map(([c, n]) => `${c} — ${n}`),
      товары: top.map(r => ({ sku_id: r.sku ? String(r.sku.skuId) : null, товар: r.sku ? pname(r.sku) : r.title, продано_шт: r.units, возвраты_шт: r.returns, отмены_шт: r.cancels })), ...(show_table && top.length ? { таблица: 'показана продавцу' } : {}) };
  },

  async stock({ max_days = 14, show_table }, ctx) {
    const lim = Math.max(1, Math.min(Number(max_days) || 14, 120));
    const list = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e && x.e.perDay > 0 && x.e.days !== null && x.e.days <= lim).sort((a, b) => a.e.days - b.e.days).slice(0, 25);
    const zero = S.skus.filter(s => { const e = S.econ.get(s.skuId); return e && e.stock === 0 && e.perDay > 0; }).length;
    const order = x => Math.max(0, Math.ceil(x.e.perDay * 30 - x.e.stock));
    if (show_table && list.length) ctx.tables.push(T(`Скоро закончатся · до ${lim} дн.`, [{ t: 'Товар', f: 'prod' }, { t: 'Остаток, шт', f: 'int' }, { t: 'Продаж в день, шт', f: 'dec' }, { t: 'Хватит, дн', f: 'days' }, { t: 'Заказать на 30 дн, шт', f: 'int' }],
      list.map(x => [prodCell(x.s), x.e.stock, x.e.perDay, x.e.days, order(x)]), null, 'Продажи в день — по данным Uzum за последние дни; заказ — чтобы хватило на 30 дней.'));
    return { товары: list.map(x => ({ sku_id: String(x.s.skuId), товар: pname(x.s), остаток_шт: x.e.stock, fbo_шт: x.s.stockFbo, fbs_шт: x.s.stockFbs, продаж_в_день_шт: r1(x.e.perDay), хватит_дней: r1(x.e.days), заказать_на_30_дней_шт: order(x) })), закончились_но_продаются: zero, ...(show_table && list.length ? { таблица: 'показана продавцу' } : {}) };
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

export const STATUS = { find_products: 'ищет товары…', product_stats: 'считает по товарам…', sales_summary: 'считает итоги…', top_products: 'сравнивает товары…', sales_by_day: 'смотрит по дням…', expenses: 'смотрит расходы…', returns_report: 'смотрит возвраты…', stock: 'смотрит остатки…', orders: 'смотрит заказы…', propose_price: 'готовит кнопку…', propose_confirm_orders: 'готовит кнопку…' };

export async function runTool(name, input, ctx) {
  const f = RUN[name];
  if (!f) return { error: `Нет инструмента ${name}` };
  try { ctx.used.push(name); return await f(input && typeof input === 'object' ? input : {}, ctx); } catch (e) { return { error: 'Не получилось посчитать: ' + String((e && e.message) || e).slice(0, 200) }; }
}

const PERIOD = { type: 'string', description: 'today, yesterday, d7, d30, mtd (этот месяц), last (прошлый месяц), d90, screen (период на экране), месяц 2026-11, день 2026-11-03 или диапазон 2026-11-01..2026-11-15' };
const SHOW = { type: 'boolean', description: 'true — показать продавцу таблицу из этих данных (её рисует кабинет). Для списков, сравнений и разбивок ставь true.' };
export const TOOLS = [
  { name: 'find_products', description: 'Найти товары магазина по названию, части названия, артикулу или штрихкоду (понимает русский, узбекский, латиницу и опечатки). Возвращает sku_id для других инструментов.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Название или артикул, например «чехол iphone 15» или «MS-15»' }, limit: { type: 'integer' } }, required: ['query'] } },
  { name: 'product_stats', description: 'Всё по товарам за период: продажи, выручка, прибыль, возвраты и причины, остаток, экономика одной продажи, сравнение с прошлым периодом.', input_schema: { type: 'object', properties: { sku_ids: { type: 'array', items: { type: 'string' }, description: 'sku_id из find_products, до 12' }, period: PERIOD, show_table: SHOW }, required: ['sku_ids'] } },
  { name: 'sales_summary', description: 'Итоги магазина за период: выручка, комиссия, логистика, возвраты, выплата Uzum, закупка, расходы, чистая прибыль, маржа, заказы — и прошлый такой же период.', input_schema: { type: 'object', properties: { period: PERIOD, show_table: SHOW }, required: ['period'] } },
  { name: 'top_products', description: 'Рейтинг товаров за период: лучшие или худшие по выручке, прибыли, продажам, марже, возвратам.', input_schema: { type: 'object', properties: { period: PERIOD, sort_by: { type: 'string', enum: ['revenue', 'profit', 'units', 'margin', 'returns', 'return_rate'] }, direction: { type: 'string', enum: ['desc', 'asc'] }, limit: { type: 'integer' }, show_table: SHOW }, required: ['period'] } },
  { name: 'sales_by_day', description: 'Продажи и прибыль по дням (за 1–2 дня — по часам, больше двух месяцев — по неделям), по магазину или по одному товару.', input_schema: { type: 'object', properties: { period: PERIOD, sku_id: { type: 'string' }, show_table: SHOW }, required: ['period'] } },
  { name: 'expenses', description: 'Расходы Uzum за период по статьям: хранение, логистика возвратов, реклама, штрафы и прочее.', input_schema: { type: 'object', properties: { period: PERIOD, show_table: SHOW }, required: ['period'] } },
  { name: 'returns_report', description: 'Возвраты и отмены за период: сколько, доля, причины, какие товары.', input_schema: { type: 'object', properties: { period: PERIOD, show_table: SHOW }, required: ['period'] } },
  { name: 'stock', description: 'Товары, которые скоро закончатся: остаток, продажи в день, на сколько дней хватит, сколько заказать на 30 дней.', input_schema: { type: 'object', properties: { max_days: { type: 'integer', description: 'показать товары, которых хватит не больше чем на столько дней (по умолчанию 14)' }, show_table: SHOW } } },
  { name: 'orders', description: 'Новые заказы, которые ждут подтверждения, и срок.', input_schema: { type: 'object', properties: {} } },
  { name: 'propose_price', description: 'Предложить продавцу новую цену товара: под ответом появится кнопка. Цена изменится, только если продавец нажмёт и подтвердит.', input_schema: { type: 'object', properties: { sku_id: { type: 'string' }, new_price: { type: 'integer', description: 'новая цена продажи в сумах' }, reason: { type: 'string' } }, required: ['sku_id', 'new_price'] } },
  { name: 'propose_confirm_orders', description: 'Предложить подтвердить все новые заказы: появится кнопка, продавец подтвердит сам.', input_schema: { type: 'object', properties: {} } },
];
