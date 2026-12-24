// Наглядные карточки в ответах помощника: плитки с изменениями, тренды, рейтинги полосками, остатки шкалой.
// Карточку строит кабинет по данным Uzum, а не модель. Фильтры (период, показатель, лучшие/худшие) и переключатель
// «график / таблица» пересчитывают её на месте, без нового вопроса.
// Цвета по правилам визуализации: величина — один синий, знак — синий/красный, состояние (остатки) — зелёный,
// жёлтый, красный и всегда с подписью, изменение — стрелкой и знаком, не только цветом.
import { S } from './app.js?v=55';
import * as C from './calc.js?v=55';
import { parsePeriod } from './tools.js?v=55';
import { esc, fs, fp, thumb, ico, plural } from './ui.js?v=55';
import * as RV from './reviews.js?v=55';

const DAY = C.DAY;
const pname = s => s.title + (s.variant ? ' · ' + s.variant : '');
// 7 640 000 → «7,64 млн»: в плитке читается сразу, точное число — в подсказке и в таблице
export function compact(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v), sign = v < 0 ? '−' : '';
  const f = (x, d) => x.toLocaleString('ru-RU', { maximumFractionDigits: d });
  if (a >= 1e9) return sign + f(a / 1e9, 2) + ' млрд';
  if (a >= 1e6) return sign + f(a / 1e6, a >= 1e7 ? 1 : 2) + ' млн';
  if (a >= 1e4) return sign + f(a / 1e3, 0) + ' тыс';
  return fs(v);
}
const chg = (a, b) => (b ? (a - b) / Math.abs(b) * 100 : null);
// изменение: стрелка, знак и цвет по смыслу (рост расходов — плохо)
function delta(v, goodUp = true, unit = '%') {
  if (v === null || v === undefined || !Number.isFinite(v)) return '<span class="w-d muted">нет сравнения</span>';
  const up = v > 0.05, down = v < -0.05, cls = !up && !down ? 'flat' : (up === goodUp ? 'good' : 'bad');
  const n = Math.abs(v).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  return `<span class="w-d ${cls}">${up ? '↑' : down ? '↓' : '→'} ${up ? '+' : down ? '−' : ''}${n}${unit}</span>`;
}
const PREV = { today: 'ко вчера', yesterday: 'к позавчера', d7: 'к прошлым 7 дням', d30: 'к прошлым 30 дням', d90: 'к прошлым 90 дням', mtd: 'к тем же дням прошлого месяца', last: 'к позапрошлому месяцу' };

// ---------- периоды и фильтры ----------
const PERIODS = [['today', 'Сегодня'], ['d7', '7 дн'], ['d30', '30 дн'], ['mtd', 'Месяц'], ['last', 'Прошлый']];
const seg = (key, opts, val, label) => `<div class="w-seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button data-wset="${key}" data-v="${v}" aria-pressed="${String(val) === String(v)}">${t}</button>`).join('')}</div>`;
const viewBtn = st => `<button class="w-view" data-wset="view" data-v="${st.view === 'table' ? 'chart' : 'table'}" aria-label="${st.view === 'table' ? 'Показать графиком' : 'Показать таблицей'}">${ico(st.view === 'table' ? 'chart' : 'table', 16)}<span>${st.view === 'table' ? 'График' : 'Таблица'}</span></button>`;
const periodSeg = st => seg('period', PERIODS.concat(PERIODS.some(p => p[0] === st.period) || !st.period ? [] : [[st.period, parsePeriod(st.period).label || st.period]]), st.period || 'd30', 'Период');
// нужные дни догружаются до перерисовки
export async function prepare(st) {
  const P = parsePeriod(st.period || 'd30');
  if (!P.error && S.loadedFrom && P.f < S.loadedFrom) { const { ensureFrom } = await import('./app.js?v=55'); await ensureFrom(P.f); }
}
function per(st) { const P = parsePeriod(st.period || 'd30'); return P.error ? parsePeriod('d30') : P; }
const prevOk = P => !!S.loadedFrom && P.pf >= S.loadedFrom;

// ---------- маленькие формы ----------
function bars(d, val, { tip, signed = false } = {}) {
  if (!d.length || !d.some(x => val(x))) return '<div class="chart-empty muted">За этот период продаж нет</div>';
  const maxP = Math.max(0, ...d.map(val)), maxN = signed ? Math.max(0, ...d.map(x => -val(x))) : 0, tot = (maxP + maxN) || 1, zero = maxN / tot * 100;
  const cols = d.map(x => { const v = val(x), h = Math.abs(v) / tot * 100; return `<span class="c" data-tip="${esc(tip(x))}">${v ? `<i class="${v < 0 ? 'neg' : ''}" style="${v < 0 ? `top:${(100 - zero).toFixed(2)}%` : `bottom:${zero.toFixed(2)}%`};height:max(2px, ${h.toFixed(2)}%)"></i>` : ''}</span>`; }).join('');
  const mid = d[Math.floor((d.length - 1) / 2)];
  return `<div class="chartwrap"><div class="plot" style="max-width:${d.length * 60}px"><div class="chart" role="img"><span class="zero" style="bottom:${zero.toFixed(2)}%"></span>${cols}</div>
<div class="axis muted"><span>${esc(d[0].lab)}</span>${d.length > 2 ? `<span>${esc(mid.lab)}</span>` : ''}${d.length > 1 ? `<span>${esc(d[d.length - 1].lab)}</span>` : ''}</div></div><div class="ctip" hidden></div></div>`;
}
// рейтинг: название, полоска от нуля, значение; отрицательное — красным
function ranks(rows, { fmt = compact, exact = fs, refund = false } = {}) {
  // refund: a negative value is money back (an expense list), shown as «+N» without the red of a loss
  const bad = v => v < 0 && !refund, show = v => (refund && v < 0 ? '+' + fmt(-v) : fmt(v));
  const max = Math.max(1, ...rows.map(r => Math.abs(r.v)));
  return `<div class="w-ranks">${rows.map((r, i) => `<div class="w-rank${r.img !== undefined ? ' img' : ''}" title="${esc(r.name)}: ${esc(refund && r.v < 0 ? '+' + exact(-r.v) : exact(r.v))}">
<span class="w-n">${i + 1}</span>${r.img !== undefined ? thumb(r.img, 36) : ''}<span class="w-rn">${r.href ? `<a class="w-name plink" href="${esc(r.href)}">${esc(r.name)}</a>` : `<span class="w-name">${esc(r.name)}</span>`}${r.sub ? `<span class="w-sub">${r.subHtml || esc(r.sub)}</span>` : ''}</span>
<b class="w-rv ${bad(r.v) ? 'bad' : refund && r.v < 0 ? 'gain' : ''}">${esc(show(r.v))}</b><span class="w-track"><i class="${bad(r.v) ? 'neg' : ''}" style="width:${Math.max(2, Math.abs(r.v) / max * 100).toFixed(1)}%"></i></span></div>`).join('')}</div>`;
}
// «~2,5 в день» или «~1 шт за 6 дн» — без «~0 в день» у редких товаров
const rate = d => (d >= 1 ? `продаётся ~${d.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} в день` : `продаётся ~1 шт за ${Math.round(1 / d)} дн`);
const tile = (label, value, d, title) => `<div class="w-tile" title="${esc(title || '')}"><span class="w-tl">${label}</span><b class="w-tv">${value}</b>${d}</div>`;
const steps = P => { const days = (P.t - P.f) / DAY; return days <= 2 ? C.HOUR : days > 62 ? 7 * DAY : DAY; };
const lab = (t, step) => step === C.HOUR ? new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }) : new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent' }).replace('.', '');

// ---------- карточки ----------
const KINDS = {
  // Итоги: 4 плитки, куда ушли деньги, тренд чистой прибыли
  summary(st) {
    const P = per(st), a = C.summary(S.fin, S.payments, P.f, P.t, S.finIdx), b = prevOk(P) ? C.summary(S.fin, S.payments, P.pf, P.pt, S.finIdx) : null, vs = PREV[P.r.key] || 'к прошлому периоду';
    const tiles = [tile('Выручка', compact(a.revenue), delta(b && chg(a.revenue, b.revenue)), `${fs(a.revenue)} сум`), tile('Чистая прибыль', `<span class="${a.net < 0 ? 'bad' : ''}">${compact(a.net)}</span>`, delta(b && chg(a.net, b.net)), `${fs(a.net)} сум`),
      tile('Маржа', fp(a.netMargin, 1), delta(b && a.netMargin !== null && b.netMargin !== null ? a.netMargin - b.netMargin : null, true, ' п.п.')), tile('Заказы', fs(a.orderCount), delta(b && chg(a.orderCount, b.orderCount)), `${fs(a.units)} шт`)];
    const parts = [['Комиссия Uzum', a.commission], ['Логистика', a.logistics], ['Возвраты', a.returnsValue], ['Закупка', a.purchase], ['Расходы Uzum', a.expenses]].filter(x => x[1]);
    // whatever Uzum kept beyond commission and logistics, so that the parts and the profit add up to the revenue
    const other = a.revenue - parts.reduce((x, p) => x + p[1], 0) - a.net; if (Math.abs(other) >= 1) parts.push(['Прочие удержания Uzum', other]);
    // whole percents that add up to exactly 100 (largest remainder) when nothing is negative
    const vals = [...parts.map(x => x[1]), a.net], pc = a.revenue > 0 && vals.every(v => v >= 0) ? C.pctRound(vals) : vals.map(v => Math.round(v / a.revenue * 100));
    const money = a.revenue ? `<div class="w-sub-h">Куда ушла выручка</div><div class="w-split">${parts.map(([n, v], i) => `<div class="w-row"><span>${n}</span><span class="w-track"><i class="cost" style="width:${Math.max(0, Math.min(100, v / a.revenue * 100)).toFixed(1)}%"></i></span><b>${fp(pc[i], 0)}</b></div>`).join('')}<div class="w-row"><span><b>Чистая прибыль</b></span><span class="w-track"><i class="${a.net < 0 ? 'neg' : 'good'}" style="width:${Math.min(100, Math.abs(a.net) / a.revenue * 100).toFixed(1)}%"></i></span><b class="${a.net < 0 ? 'bad' : 'good'}">${fp(pc[pc.length - 1], 0)}</b></div></div>` : '';
    const step = steps(P), d = C.series(S.fin, S.payments, P.f, P.t, step, S.finIdx).map(x => ({ ...x, lab: lab(x.t, step) }));
    return { title: `Итоги · ${P.label}`, sub: b ? `изменения ${vs}` : '', controls: periodSeg(st),
      chart: `<div class="w-tiles">${tiles.join('')}</div>${money}<div class="w-sub-h">Чистая прибыль ${step === C.HOUR ? 'по часам' : step === DAY ? 'по дням' : 'по неделям'}</div>${bars(d, x => x.profit, { signed: true, tip: x => `${x.lab}|${fs(x.profit)} сум прибыли|${fs(x.revenue)} сум выручки` })}`,
      table: { cols: [{ t: 'Показатель', f: 'text' }, { t: P.label, f: 'mixed' }, ...(b ? [{ t: 'Прошлый период', f: 'mixed' }, { t: 'Изменение', f: 'mixed' }] : [])],
        rows: [['Выручка', 'revenue', 1], ['Комиссия Uzum', 'commission', -1], ['Логистика', 'logistics', -1], ['Возвраты', 'returnsValue', -1], ['Выплата от Uzum', 'payout', 1], ['Закупка', 'purchase', -1], ['Расходы Uzum', 'expenses', -1], ['Чистая прибыль', 'net', 1], ['Маржа', 'netMargin', 0], ['Заказы', 'orderCount', 2]]
          .map(([n, k, sg]) => [n, { v: sg === 0 || sg === 2 ? a[k] : a[k] * sg, f: sg === 0 ? 'pct' : sg === 2 ? 'int' : 'money' }, ...(b ? [{ v: sg === 0 || sg === 2 ? b[k] : b[k] * sg, f: sg === 0 ? 'pct' : sg === 2 ? 'int' : 'money' }, sg === 0 ? { v: a[k] !== null && b[k] !== null ? a[k] - b[k] : null, f: 'pp' } : { v: chg(a[k], b[k]), f: sg === -1 ? 'chginv' : 'chg' }] : [])]) } };
  },

  // Тренд: столбцы по дням с выбором показателя; итог, среднее, лучший день, сравнение
  trend(st) {
    const P = per(st), metric = st.metric || 'revenue', s = st.sku_id ? S.skuMap.get(String(st.sku_id)) : null;
    const keys = s ? new Set((st.whole ? S.skus.filter(x => String(x.productId) === String(s.productId)) : [s]).map(x => C.skuKey(x.skuId))) : null;
    const items = s ? S.fin.filter(it => keys.has(it._key)) : S.fin, step = steps(P);
    const d = C.series(items, s ? null : S.payments, P.f, P.t, step, S.finIdx).map(x => ({ ...x, lab: lab(x.t, step) }));
    const val = { revenue: x => x.revenue, profit: x => x.profit, units: x => x.units }[metric] || (x => x.revenue);
    const total = d.reduce((a, x) => a + val(x), 0), best = d.reduce((b, x) => (val(x) > val(b) ? x : b), d[0]);
    let prev = null;
    if (prevOk(P)) { const pd = C.series(items, s ? null : S.payments, P.pf, P.pt, step, S.finIdx); prev = pd.reduce((a, x) => a + val(x), 0); }
    const unit = metric === 'units' ? 'шт' : 'сум', name = { revenue: 'Выручка', profit: s ? 'Прибыль товара' : 'Чистая прибыль', units: 'Продано' }[metric];
    const by = step === C.HOUR ? 'в час' : step === DAY ? 'в день' : 'в неделю';
    return { title: `${s ? (st.whole ? s.title + ' (все варианты)' : pname(s)) + ' · ' : ''}Тренд · ${P.label}`, controls: periodSeg(st) + seg('metric', [['revenue', 'Выручка'], ['profit', 'Прибыль'], ['units', 'Продажи']], metric, 'Показатель'),
      chart: `<div class="w-tiles">${tile(`${name}, всего`, metric === 'units' ? fs(total) : compact(total), delta(prev === null ? null : chg(total, prev)), `${fs(total)} ${unit}`)}${tile(`В среднем ${by}`, metric === 'units' ? (total / d.length).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : compact(total / d.length), '')}${tile('Лучший ' + (step === C.HOUR ? 'час' : step === DAY ? 'день' : 'неделя'), best && val(best) ? esc(best.lab) : '—', best && val(best) ? `<span class="w-d flat">${metric === 'units' ? fs(val(best)) + ' шт' : compact(val(best))}</span>` : '')}</div>
${bars(d, val, { signed: metric === 'profit', tip: x => `${x.lab}|${metric === 'units' ? fs(val(x)) + ' шт' : fs(val(x)) + ' сум'}|${metric === 'revenue' ? fs(x.units) + ' шт' : fs(x.revenue) + ' сум выручки'}` })}`,
      table: { cols: [{ t: step === C.HOUR ? 'Час' : step === DAY ? 'День' : 'Неделя', f: 'text' }, { t: 'Выручка, сум', f: 'money' }, { t: s ? 'Прибыль, сум' : 'Чистая прибыль, сум', f: 'money' }, { t: 'Продано, шт', f: 'int' }], rows: d.map(x => [x.lab, x.revenue, x.profit, x.units]), total: ['Итого', d.reduce((a, x) => a + x.revenue, 0), d.reduce((a, x) => a + x.profit, 0), d.reduce((a, x) => a + x.units, 0)] } };
  },

  // Рейтинг товаров полосками: показатель, лучшие/худшие
  top(st) {
    const P = per(st), metric = st.metric || 'profit', order = st.order || 'desc', lim = Math.min(Number(st.limit) || 10, 20);
    const all = [...C.perSku(S.fin, P.f, P.t).values()].filter(r => r.units > 0 || r.returns > 0);
    const val = { revenue: r => r.revenue, profit: r => r.profit, units: r => r.units, margin: r => (r.revenue ? r.profit / r.revenue * 100 : null), returns: r => r.returns }[metric] || (r => r.profit);
    let list = all.filter(r => val(r) !== null);
    if (st.only === 'loss') list = list.filter(r => r.profit < 0);
    const isRet = metric === 'returns', ord = isRet ? 'desc' : order; // returns: the most returned first, items without returns are left out
    if (isRet) list = list.filter(r => r.returns > 0);
    list = list.sort((a, b) => (ord === 'asc' ? val(a) - val(b) : val(b) - val(a))).slice(0, lim);
    const fmt = metric === 'margin' ? v => fp(v, 0) : metric === 'units' || metric === 'returns' ? v => fs(v) + ' шт' : compact;
    const exact = metric === 'margin' ? v => fp(v, 1) : metric === 'units' || metric === 'returns' ? v => fs(v) + ' шт' : v => fs(v) + ' сум';
    const title = isRet ? `Больше всего возвратов · ${P.label}` : `${order === 'asc' ? 'Худшие' : 'Лучшие'} товары · ${P.label}`;
    const subTxt = [st.only === 'loss' ? 'только товары в минус' : '', metric === 'profit' || metric === 'margin' ? 'прибыль товара — без общих расходов Uzum' : ''].filter(Boolean).join(' · ');
    return { title, sub: subTxt, controls: periodSeg(st) + seg('metric', [['profit', 'Прибыль'], ['revenue', 'Выручка'], ['units', 'Продажи'], ['margin', 'Маржа'], ['returns', 'Возвраты']], metric, 'Показатель') + (isRet ? '' : seg('order', [['desc', 'Лучшие'], ['asc', 'Худшие']], order, 'Порядок')),
      chart: list.length ? ranks(list.map(r => { const sub = r.sku ? r.sku.variant || r.sku.code : r.variant; const np = r.noPurchase && (metric === 'profit' || metric === 'margin'); return { name: r.sku ? r.sku.title : r.title, href: r.sku ? '#product/' + r.sku.skuId : null, sub: [sub, np ? 'нет закупки — прибыль завышена' : ''].filter(Boolean).join(' · '), subHtml: np ? `${esc(sub || '')}${sub ? ' · ' : ''}<span class="bad">нет закупки — прибыль завышена</span>` : null, img: (r.sku && r.sku.image) || r.img || null, v: val(r) }; }), { fmt, exact }) : `<div class="chart-empty muted">${st.only === 'loss' ? 'Товаров в минус за этот период нет' : isRet ? 'Возвратов за этот период нет' : 'Продаж за этот период нет'}</div>`,
      table: { cols: [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Выручка, сум', f: 'money' }, { t: 'Прибыль, сум', f: 'money' }, { t: 'Маржа', f: 'pct' }, { t: 'Возвраты, шт', f: 'int' }],
        rows: list.map(r => [r.sku ? { text: pname(r.sku), img: r.sku.image, sub: r.sku.code } : { text: r.title, img: r.img }, r.units, r.revenue, r.profit, r.revenue ? r.profit / r.revenue * 100 : null, r.returns]) } };
  },

  // Карточки товаров: главное за период и спарклайн продаж
  product(st) {
    const P = per(st), cur = C.perSku(S.fin, P.f, P.t), prev = prevOk(P) ? C.perSku(S.fin, P.pf, P.pt) : null, step = steps(P);
    const list = (st.sku_ids || []).map(id => S.skuMap.get(String(id))).filter(Boolean).slice(0, 40), stat = s => cur.get(C.skuKey(s.skuId)) || { units: 0, revenue: 0, profit: 0, returns: 0 };
    const all = list.reduce((a, s) => { const r = stat(s); return { units: a.units + r.units, revenue: a.revenue + r.revenue, profit: a.profit + r.profit, returns: a.returns + r.returns, stock: a.stock + ((S.econ.get(s.skuId) || {}).stock || 0) }; }, { units: 0, revenue: 0, profit: 0, returns: 0, stock: 0 });
    const oneName = new Set(list.map(s => s.title)).size === 1;
    // more than four variants: one ranking with the total, every variant in it, instead of a pile of cards
    const cards = list.length > 4 ? `<div class="w-tiles">${tile('Продано, всего', fs(all.units) + ' шт', '')}${tile('Выручка', compact(all.revenue), '', fs(all.revenue) + ' сум')}${tile('Прибыль', `<span class="${all.profit < 0 ? 'bad' : ''}">${compact(all.profit)}</span>`, '', fs(all.profit) + ' сум')}${tile('Возвраты', fs(all.returns) + ' шт', '')}</div><div class="w-sub-h">${oneName ? 'Продано по вариантам' : 'Продано по товарам'}</div>${ranks(list.slice().sort((a, b) => stat(b).units - stat(a).units).map(s => { const r = stat(s); return { name: oneName ? s.variant || s.code || s.title : s.title, href: '#product/' + s.skuId, sub: [oneName ? '' : s.variant, `выручка ${fs(r.revenue)} сум`, r.returns ? `возвратов ${fs(r.returns)}` : ''].filter(Boolean).join(' · '), v: r.units, img: s.image }; }), { fmt: v => fs(v) + ' шт', exact: v => fs(v) + ' шт' })}` : list.map(s => {
      const k = C.skuKey(s.skuId), r = cur.get(k) || { units: 0, revenue: 0, profit: 0, returns: 0 }, p = prev && prev.get(k), e = S.econ.get(s.skuId) || {};
      const d = C.series(S.fin.filter(it => it._key === k), null, P.f, P.t, step, null), mx = Math.max(1, ...d.map(x => x.units));
      const days = e.days, lvl = days === null || days === undefined ? '' : Math.round(days) <= 7 ? 'crit' : Math.round(days) <= 14 ? 'warn' : 'ok';
      return `<div class="w-prod"><a class="w-ph plink" href="#product/${esc(s.skuId)}" title="Открыть карточку товара">${thumb(s.image, 36)}<span class="col" style="min-width:0"><b class="ellipsis">${esc(s.title)}</b><span class="w-sub ellipsis">${esc([s.variant, s.code].filter(Boolean).join(' · '))}</span></span></a>
<div class="w-tiles sm">${tile('Продано', fs(r.units) + ' шт', delta(p ? chg(r.units, p.units) : null))}${tile('Выручка', compact(r.revenue), delta(p ? chg(r.revenue, p.revenue) : null), fs(r.revenue) + ' сум')}${tile('Прибыль', `<span class="${r.profit < 0 ? 'bad' : ''}">${compact(r.profit)}</span>`, `<span class="w-d flat">маржа ${fp(r.revenue ? r.profit / r.revenue * 100 : null, 0)}</span>`, fs(r.profit) + ' сум')}${tile('Остаток', fs(e.stock) + ' шт', days === null || days === undefined ? '' : `<span class="w-d ${lvl}">хватит ~${Math.round(days)} дн</span>`)}</div>
<div class="w-spark" title="Продажи ${step === DAY ? 'по дням' : step === C.HOUR ? 'по часам' : 'по неделям'}">${d.map(x => `<i style="height:${Math.max(x.units ? 8 : 2, x.units / mx * 100).toFixed(0)}%" title="${esc(lab(x.t, step))}: ${x.units} шт"></i>`).join('')}</div></div>`;
    }).join('');
    return { title: `${list.length > 4 && oneName ? `По вариантам (${list.length})` : list.length > 1 ? 'Товары' : 'Товар'} · ${P.label}`, sub: list.length > 4 && oneName ? list[0].title : '', controls: periodSeg(st), chart: cards || '<div class="chart-empty muted">Товар не найден</div>',
      table: { cols: [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Выручка, сум', f: 'money' }, { t: 'Прибыль, сум', f: 'money' }, { t: 'Маржа', f: 'pct' }, { t: 'Возвраты, шт', f: 'int' }, { t: 'Остаток, шт', f: 'int' }, { t: 'Хватит, дн', f: 'days' }],
        rows: list.map(s => { const r = cur.get(C.skuKey(s.skuId)) || { units: 0, revenue: 0, profit: 0, returns: 0 }, e = S.econ.get(s.skuId) || {}; return [{ text: pname(s), img: s.image, sub: s.code }, r.units, r.revenue, r.profit, r.revenue ? r.profit / r.revenue * 100 : null, r.returns, e.stock, e.days]; }),
        ...(list.length > 1 ? { total: ['Итого', all.units, all.revenue, all.profit, all.revenue ? all.profit / all.revenue * 100 : null, all.returns, all.stock, null] } : {}) } };
  },

  // Расходы Uzum по статьям
  expenses(st) {
    const P = per(st), ex = C.expenseRows(S.payments, P.f, P.t, S.finIdx), total = ex.reduce((a, r) => a + r.cost, 0);
    const prevT = prevOk(P) ? C.expensesIn(S.payments, P.pf, P.pt, S.finIdx) : null;
    const kind = r => (String(r.name || '').split(/[.,(:;]/)[0].replace(/№|#/g, '').replace(/\d+/g, '').replace(/\[\s*\]|\(\s*\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)) || r.source || 'Прочее';
    const by = {}; for (const r of ex) { const k = kind(r); by[k] = by[k] || { name: k, source: r.source, v: 0, n: 0 }; by[k].v += r.cost; by[k].n++; }
    const list = Object.values(by).sort((a, b) => b.v - a.v);
    return { title: `Расходы Uzum · ${P.label}`, controls: periodSeg(st),
      chart: `<div class="w-tiles">${tile('Всего расходов', compact(total), delta(prevT === null ? null : chg(total, prevT), false), fs(total) + ' сум')}${tile('Платежей', fs(ex.length), '')}</div>${list.length ? ranks(list.slice(0, 8).map(x => ({ name: x.name, sub: `${x.source || ''} · ${x.n} ${plural(x.n, 'платёж', 'платежа', 'платежей')}`, v: x.v })), { refund: true }) : '<div class="chart-empty muted">Расходов за этот период нет</div>'}`,
      table: { cols: [{ t: 'Статья', f: 'text' }, { t: 'Источник', f: 'text' }, { t: 'Платежей', f: 'int' }, { t: 'Сумма, сум', f: 'money' }, { t: 'Доля', f: 'pct' }], rows: list.map(x => [x.name, x.source || '', x.n, x.v, total ? x.v / total * 100 : null]), total: ['Итого', '', ex.length, total, 100] } };
  },

  // Возвраты: доля, причины, товары
  returns(st) {
    const P = per(st), all = [...C.perSku(S.fin, P.f, P.t).values()];
    const units = all.reduce((a, r) => a + r.units, 0), rets = all.reduce((a, r) => a + r.returns, 0), canc = all.reduce((a, r) => a + r.cancels, 0), rate = units + rets ? rets / (units + rets) * 100 : null;
    let prate = null; if (prevOk(P)) { const pa = [...C.perSku(S.fin, P.pf, P.pt).values()], pu = pa.reduce((a, r) => a + r.units, 0), pr = pa.reduce((a, r) => a + r.returns, 0); prate = pu + pr ? pr / (pu + pr) * 100 : null; }
    const merge = key => { const m = {}; all.forEach(r => Object.entries(r[key]).forEach(([c, n]) => { m[c] = (m[c] || 0) + n; })); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6); };
    const rc = merge('causes'), cc = merge('cancelCauses'), pcs = v => fs(v) + ' шт';
    const top = all.filter(r => r.returns || r.cancels).sort((a, b) => b.returns + b.cancels - a.returns - a.cancels).slice(0, 8);
    return { title: `Возвраты и отмены · ${P.label}`, controls: periodSeg(st),
      chart: `<div class="w-tiles">${tile('Доля возвратов', fp(rate, 1), delta(rate !== null && prate !== null ? rate - prate : null, false, ' п.п.'))}${tile('Возвраты', fs(rets) + ' шт', '')}${tile('Отмены до получения', fs(canc) + ' шт', '')}</div>
${rc.length ? `<div class="w-sub-h">Почему возвращают после получения</div>${ranks(rc.map(([c, n]) => ({ name: c, v: n })), { fmt: pcs, exact: pcs })}` : ''}
${cc.length ? `<div class="w-sub-h">Почему отменяют до получения</div>${ranks(cc.map(([c, n]) => ({ name: c, v: n })), { fmt: pcs, exact: pcs })}` : ''}
${top.length ? `<div class="w-sub-h">Товары с возвратами и отменами</div>${ranks(top.map(r => ({ name: r.sku ? r.sku.title : r.title, sub: r.sku ? r.sku.variant || r.sku.code : '', img: (r.sku && r.sku.image) || r.img || null, v: r.returns + r.cancels })), { fmt: v => fs(v) + ' шт', exact: v => fs(v) + ' шт' })}` : '<div class="chart-empty muted">Возвратов и отмен нет</div>'}`,
      table: { cols: [{ t: 'Товар', f: 'prod' }, { t: 'Продано, шт', f: 'int' }, { t: 'Возвраты, шт', f: 'int' }, { t: 'Доля возвратов', f: 'pct' }, { t: 'Отмены, шт', f: 'int' }], rows: top.map(r => [r.sku ? { text: pname(r.sku), img: r.sku.image, sub: r.sku.code } : { text: r.title, img: r.img }, r.units, r.returns, r.units + r.returns ? r.returns / (r.units + r.returns) * 100 : null, r.cancels]), total: ['Итого', units, rets, rate, canc] } };
  },

  // Остатки: шкала «на сколько дней хватит» — красная до 7, жёлтая до 14, зелёная дальше
  stock(st) {
    const lim = Number(st.max_days) || 14;
    // товары, которые продаются хотя бы раз в месяц; закончившиеся — первыми, самые ходовые из них выше
    const list = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e && x.e.perDay >= 1 / 30 && x.e.days !== null && x.e.days <= lim)
      .sort((a, b) => (Math.round(a.e.days) <= 0 && Math.round(b.e.days) <= 0 ? b.e.perDay - a.e.perDay : a.e.days - b.e.days)).slice(0, 15);
    const order = x => Math.max(0, Math.ceil(x.e.perDay * 30 - x.e.stock));
    return { title: `Остатки · хватит до ${lim} дн`, controls: seg('max_days', [[7, 'до 7 дн'], [14, 'до 14 дн'], [30, 'до 30 дн']], lim, 'Срок'),
      chart: list.length ? `<div class="w-ranks">${list.map((x, i) => { const d = x.e.days, rd = Math.round(d), lvl = rd <= 7 ? 'crit' : rd <= 14 ? 'warn' : 'ok'; return `<div class="w-rank img"><span class="w-n">${i + 1}</span>${thumb(x.s.image, 36)}<span class="w-rn"><a class="w-name plink" href="#product/${esc(x.s.skuId)}">${esc(x.s.title)}</a><span class="w-sub">${esc(x.s.variant ? x.s.variant + ' · ' : '')}остаток ${fs(x.e.stock)} шт · ${rate(x.e.perDay)} · заказать ${fs(order(x))} шт</span></span><b class="w-rv ${lvl}">${rd <= 0 ? 'закончился' : '~' + rd + ' дн'}</b><span class="w-track meter ${lvl}${rd <= 0 ? ' out' : ''}"><i style="width:${rd <= 0 ? 0 : Math.max(3, Math.min(100, d / lim * 100)).toFixed(1)}%"></i></span></div>`; }).join('')}</div><span class="w-note">Полоска — на сколько дней хватит остатка при нынешних продажах: красная — меньше недели, жёлтая — до двух. «Заказать» — чтобы хватило на 30 дней.</span>` : `<div class="chart-empty muted">Товаров, которых хватит меньше чем на ${lim} дн, нет</div>`,
      table: { cols: [{ t: 'Товар', f: 'prod' }, { t: 'Остаток, шт', f: 'int' }, { t: 'Продаж в день, шт (30 дн)', f: 'dec' }, { t: 'Хватит, дн', f: 'days' }, { t: 'Заказать на 30 дн, шт', f: 'int' }], rows: list.map(x => [{ text: pname(x.s), img: x.s.image, sub: x.s.code }, x.e.stock, x.e.perDay, x.e.days, order(x)]) } };
  },

  // Отзывы: товар — звёзды, о чём пишут, свежие плохие; без товара — оценки всех товаров и общие жалобы
  reviews(st) {
    const s = st.sku_id ? S.skuMap.get(String(st.sku_id)) : null, fr = v => (v === null || v === undefined ? '—' : (+v).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
    const starTxt = n => '★'.repeat(n) + '☆'.repeat(5 - n), cut = t => (t.length > 180 ? t.slice(0, 177) + '…' : t);
    const badList = list => list.length ? `<div class="w-sub-h">Свежие плохие отзывы</div>${list.map(x => `<div class="w-review"><span class="stars">${starTxt(x.r.rating)}</span> <span class="w-sub">${x.r.date ? new Date(x.r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent', ...(new Date(x.r.date).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }) : ''}${x.p ? ' · ' + esc(x.p.title) : ''}${x.r.reply ? ' · есть ответ' : ' · без ответа'}</span><div>${esc(cut([x.r.text, x.r.cons && 'Минусы: ' + x.r.cons].filter(Boolean).join(' ')))}</div></div>`).join('')}` : '';
    const themes = a => (a.themes.some(t => t.bad) ? `<div class="w-sub-h">О чём пишут в плохих отзывах</div>${ranks(a.themes.filter(t => t.bad).slice(0, 6).map(t => ({ name: t.name, sub: t.good ? `в хороших — ${fs(t.good)}` : '', v: t.bad })), { fmt: v => fs(v), exact: v => fs(v) + ' отз.' })}` : '');
    if (s) {
      const R = RV.get(s.productId);
      if (!R) { RV.load(s.shopId, s.productId).catch(() => { }); return { title: `Отзывы · ${pname(s)}`, chart: '<div class="chart-empty muted">Загружаем отзывы с Uzum…</div>' }; }
      const a = RV.analyze(R.list);
      return { title: `Отзывы · ${s.title}`, sub: `★ ${fr(s.rating ?? a.avg)} · ${fs(s.reviews || a.n)} ${plural(s.reviews || a.n, 'отзыв', 'отзыва', 'отзывов')} на Uzum`,
        chart: `<div class="w-tiles">${tile('Средняя оценка', '★ ' + fr(a.avg), '', `по ${fs(a.n)} отзывам`)}${tile('За 30 дней', fs(a.n30), a.avg30 !== null ? `<span class="w-d flat">средняя ${fr(a.avg30)}</span>` : '')}${tile('Плохих (1–3 ★)', `<span class="${a.bad ? 'bad' : ''}">${fs(a.bad)}</span>`, '')}${tile('Без ответа', `<span class="${a.noReply ? 'bad' : ''}">${fs(a.noReply)}</span>`, '')}</div>
<div class="w-sub-h">Сколько каких оценок</div>${ranks([5, 4, 3, 2, 1].map(k => ({ name: k + ' ★', v: a.dist[k] })), { fmt: v => fs(v), exact: v => fs(v) + ' отз.' })}${themes(a)}${badList(a.latestBad.slice(0, 3).map(r => ({ r })))}`,
        table: { cols: [{ t: 'Дата', f: 'text' }, { t: 'Оценка', f: 'int' }, { t: 'Отзыв', f: 'text' }, { t: 'Ответ продавца', f: 'text' }], rows: R.list.slice(0, 40).map(r => [r.date ? new Date(r.date).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }) : '', r.rating, cut([r.text, r.pros && 'Плюсы: ' + r.pros, r.cons && 'Минусы: ' + r.cons].filter(Boolean).join(' · ')), r.reply ? 'есть' : 'нет']) } };
    }
    const prods = []; const seen = new Set();
    for (const x of S.skus) { const k = String(x.productId); if (!seen.has(k) && x.reviews > 0) { seen.add(k); prods.push(x); } }
    const loaded = prods.filter(x => RV.get(x.productId)), all = loaded.flatMap(x => RV.get(x.productId).list.map(r => ({ r, p: x })));
    const a = RV.analyze(all.map(x => x.r)), stA = RV.state.all;
    const low = prods.slice().sort((x, y) => (x.rating || 6) - (y.rating || 6)).slice(0, 8);
    return { title: 'Отзывы и оценки товаров', sub: stA && stA.running ? `загружаем отзывы: ${stA.done} из ${stA.total} товаров…` : (n => `${fs(n)} ${plural(n, 'отзыв', 'отзыва', 'отзывов')} на Uzum`)(prods.reduce((x, p) => x + p.reviews, 0)),
      chart: `<div class="w-sub-h">Товары с самой низкой оценкой</div>${ranks(low.map(x => ({ name: x.title, href: '#product/' + x.skuId, sub: `${fs(x.reviews)} ${plural(x.reviews, 'отзыв', 'отзыва', 'отзывов')}`, img: x.image, v: x.rating || 0 })), { fmt: v => '★ ' + fr(v), exact: v => fr(v) + ' из 5' })}
${loaded.length ? `<div class="w-tiles">${tile('Новых за 30 дней', fs(a.n30), '')}${tile('Плохих за 30 дней', `<span class="${a.bad30 ? 'bad' : ''}">${fs(a.bad30)}</span>`, '')}${tile('Плохих без ответа', `<span class="${a.noReply ? 'bad' : ''}">${fs(a.noReply)}</span>`, '')}</div>${themes(a)}${badList(all.filter(x => RV.isBad(x.r)).sort((x, y) => (y.r.date || 0) - (x.r.date || 0)).slice(0, 3))}` : ''}`,
      table: { cols: [{ t: 'Товар', f: 'prod' }, { t: 'Оценка', f: 'dec' }, { t: 'Отзывов', f: 'int' }, { t: 'Плохих', f: 'int' }, { t: 'Без ответа', f: 'int' }], rows: prods.slice().sort((x, y) => (x.rating || 6) - (y.rating || 6)).map(x => { const R = RV.get(x.productId), an = R ? RV.analyze(R.list) : null; return [{ text: x.title, img: x.image }, x.rating, x.reviews, an ? an.bad : null, an ? an.noReply : null]; }) } };
  },
};
export const KIND_NAMES = Object.keys(KINDS);

// Карточка целиком. key — «номер сообщения:номер карточки», по нему фильтры находят своё состояние.
export function widgetHtml(w, key, tableHtml) {
  const f = KINDS[w.kind]; if (!f) return '';
  let v; try { v = f(w.state || {}); } catch (e) { return `<div class="w"><span class="muted">Не получилось построить карточку: ${esc(String(e.message || e))}</span></div>`; }
  const st = w.state || {};
  return `<div class="w" data-w="${key}"><div class="w-head"><span class="col" style="min-width:0;gap:1px"><b class="w-title">${esc(v.title)}</b>${v.sub ? `<span class="w-sub">${esc(v.sub)}</span>` : ''}</span>${v.table && v.table.rows.length ? viewBtn(st) : ''}</div>
<div class="w-ctrl">${v.controls || ''}</div><div class="w-body">${st.view === 'table' && v.table ? tableHtml({ title: '', cols: v.table.cols, rows: v.table.rows, total: v.table.total || null }) : v.chart}</div></div>`;
}
export function widgetTable(w) { const f = KINDS[w.kind]; if (!f) return null; const v = f(w.state || {}); return v.table ? { title: v.title, ...v.table } : null; }
export const widgetTitle = w => { try { return KINDS[w.kind](w.state || {}).title; } catch { return w.kind; } };
