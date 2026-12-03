import { api, auth, ApiError } from './api.js';
import * as C from './calc.js';
import { esc, fs, fm, fp, plural, timeHM, dateDM, ico, orb, wordmark, thumb, delta, table, toast, ask } from './ui.js';
import { renderChat, bindChat } from './chat.js';

const DAY = C.DAY;
export const S = {
  shops: [], shopSel: localStorage.getItem('hisob.shop') || 'all', cards: [], skus: [], skuMap: new Map(), fin: [], orders: [], payments: [],
  err: {}, loading: false, loadedAt: null, page: 'home', ordersTab: 'CREATED', ordersCache: {}, prodFilter: 'all', prodQuery: '', finRange: 'mtd',
  sample: {},
};
const app = document.getElementById('app');
const theme = { get: () => localStorage.getItem('hisob.theme') || 'dark', set(v) { localStorage.setItem('hisob.theme', v); document.documentElement.dataset.theme = v; } };
theme.set(theme.get());

export const shopIds = () => S.shopSel === 'all' ? S.shops.map(s => s.id) : [Number(S.shopSel)];
const shopLabel = () => S.shopSel === 'all' ? (S.shops.length > 1 ? `Все магазины (${S.shops.length})` : (S.shops[0] && S.shops[0].name) || '') : ((S.shops.find(s => String(s.id) === String(S.shopSel)) || {}).name || '');
const errText = e => e instanceof ApiError ? (e.status === 0 ? 'Нет связи с сервером Hisob. Он запущен? (python3 server.py)' : e.status === 401 || e.status === 403 ? 'Uzum не принял ключ: нет доступа' : `Uzum ответил ошибкой ${e.message}`) : String(e && e.message || e);

// ---------------- data ----------------
export async function loadAll() {
  S.loading = true; S.err = {}; render();
  try {
    S.shops = await api.shops();
    if (!S.shops.length) throw new Error('У этого ключа нет магазинов');
    if (S.shopSel !== 'all' && !S.shops.some(s => String(s.id) === String(S.shopSel))) S.shopSel = 'all';
  } catch (e) { S.loading = false; S.err.shops = errText(e); render(); return; }
  const ids = shopIds(), now = Date.now(), from = C.monthStart(now, -1);
  const [cards, fin, orders, pays] = await Promise.allSettled([
    Promise.all(ids.map(id => api.products(id))).then(a => a.flat()),
    api.finance(ids, from, now),
    api.fbsOrders(ids, 'CREATED'),
    api.expenses(ids, from, now),
  ]);
  S.cards = cards.status === 'fulfilled' ? cards.value : []; if (cards.status === 'rejected') S.err.products = errText(cards.reason);
  S.fin = fin.status === 'fulfilled' ? fin.value : []; if (fin.status === 'rejected') S.err.finance = errText(fin.reason);
  S.orders = orders.status === 'fulfilled' ? orders.value : []; if (orders.status === 'rejected') S.err.orders = errText(orders.reason);
  S.payments = pays.status === 'fulfilled' ? pays.value : []; if (pays.status === 'rejected') S.err.expenses = errText(pays.reason);
  S.ordersCache = { CREATED: S.orders };
  S.skus = C.normSkus(S.cards); S.skuMap = new Map(S.skus.map(s => [s.skuId, s]));
  S.sample = { sku: S.cards[0] && S.cards[0].skuList && S.cards[0].skuList[0], finance: S.fin[0], order: S.orders[0], expense: S.payments[0] };
  S.loading = false; S.loadedAt = Date.now();
  derive(); render();
}

export function derive() {
  const now = Date.now();
  S.periods = C.periods(S.fin, S.skuMap, S.payments, now);
  S.stats30 = C.perSku(S.fin, S.skuMap, now - 30 * DAY, now + 1);
  S.abc = C.abc(S.stats30);
  S.econ = new Map(S.skus.map(s => [s.skuId, C.unitEconomics(s, S.stats30.get(s.skuId))]));
}

// ---------------- shell ----------------
const PAGES = [['home', 'home', 'Сводка'], ['orders', 'bag', 'Заказы'], ['products', 'box', 'Товары'], ['finance', 'chart', 'Финансы'], ['returns', 'undo', 'Возвраты']];
function rail() {
  const items = PAGES.map(([k, i, t]) => `<a class="ritem" href="#${k}" ${S.page === k ? 'aria-current="page"' : ''}>${ico(i, 20)}<span class="lbl">${t}</span>${k === 'orders' && S.orders.length ? `<span class="badge">${S.orders.length}</span>` : ''}</a>`).join('');
  const shops = S.shops.length > 1 ? `<option value="all" ${S.shopSel === 'all' ? 'selected' : ''}>Все магазины</option>` : '';
  return `<aside class="rail"><div style="padding:0 10px">${wordmark()}</div>
<nav aria-label="Разделы">${items}<a class="ritem ai" href="#ai" ${S.page === 'ai' ? 'aria-current="page"' : ''}>${ico('bolt', 20)}<span class="lbl">Помощник</span></a>
<span class="sep"></span><a class="ritem" href="#settings" ${S.page === 'settings' ? 'aria-current="page"' : ''}>${ico('plug', 20)}<span class="lbl">Подключения</span></a></nav>
<div class="col" style="margin-top:auto;gap:8px">
<label class="shopbtn"><span class="thumb" style="width:36px;height:36px;font-weight:800;font-size:13px">${esc((shopLabel() || '?').slice(0, 2).toUpperCase())}</span><span class="lbl grow"><select data-act="shop" aria-label="Магазин" style="width:100%;border:0;background:transparent;font-weight:700;font-size:14px;cursor:pointer">${shops}${S.shops.map(s => `<option value="${s.id}" ${String(S.shopSel) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></span></label>
<div class="row" style="gap:6px"><button class="ritem grow" data-act="theme" style="justify-content:center">${ico(theme.get() === 'dark' ? 'sun' : 'moon', 18)}<span class="lbl">${theme.get() === 'dark' ? 'Светлая' : 'Тёмная'}</span></button><button class="ritem" data-act="logout" title="Выйти" aria-label="Выйти">${ico('logout', 18)}</button></div></div></aside>`;
}

function head(title, sub, right = '') {
  return `<header class="phead"><div class="col" style="gap:6px"><h1>${title}</h1><span class="sub">${sub}</span></div><div class="row wrap" style="gap:10px">${right}
<a class="btn ghost" href="#ai" style="border:1px solid var(--ai-line)">${orb(28)}<span>Спросить помощника</span></a>
<button class="btn ghost" data-act="reload" title="Обновить данные">${ico('refresh', 18)}</button></div></header>`;
}
const updated = () => `${esc(shopLabel())}${S.loadedAt ? ' · данные Uzum на ' + timeHM(S.loadedAt) : ''}`;
const errBanner = keys => keys.filter(k => S.err[k]).map(k => `<div class="banner"><b>${{ products: 'Товары', finance: 'Финансы', orders: 'Заказы', expenses: 'Расходы' }[k]}:</b> ${esc(S.err[k])}</div>`).join('');

function note(text, actions = '') {
  return `<section class="note">${orb(36)}<span class="txt"><b class="ai">Помощник:</b> ${text}</span><span class="row wrap" style="gap:10px">${actions}</span></section>`;
}
const askBtn = q => `<a class="btn ghost sm" href="#ai" data-q="${esc(q)}">Спросить</a>`;

// ---------------- pages ----------------
function insight() {
  const neg = S.skus.map(s => ({ s, e: S.econ.get(s.skuId), st: S.stats30.get(s.skuId) })).filter(x => x.e.unit !== null && x.e.unit < 0 && x.st && x.st.units > 0).sort((a, b) => a.e.unit - b.e.unit)[0];
  if (neg) return note(`«${esc(neg.s.title)}» продаётся в минус: ${fs(neg.e.unit)} сум с каждой продажи (продано ${neg.st.units} шт за 30 дней).`, `<button class="btn pri sm" data-act="price" data-sku="${neg.s.skuId}">Изменить цену</button>${askBtn(`Что делать с товаром «${neg.s.title}»? Он продаётся в минус.`)}`);
  const [, , mtd, , last] = S.periods;
  if (mtd.v.margin !== null && last.v.margin !== null && mtd.v.margin < last.v.margin - 1) return note(`маржа в этом месяце ${fp(mtd.v.margin)} — ниже, чем в прошлом (${fp(last.v.margin)}).`, askBtn('Почему упала маржа?'));
  const low = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e.days !== null && x.e.days <= 7).sort((a, b) => a.e.days - b.e.days)[0];
  if (low) return note(`«${esc(low.s.title)}» закончится примерно через ${Math.max(1, Math.round(low.e.days))} ${plural(Math.round(low.e.days), 'день', 'дня', 'дней')}.`, askBtn('Что скоро закончится и сколько заказать?'));
  return note('всё спокойно. Спросите, что улучшить в магазине.', askBtn('Что можно улучшить в магазине?'));
}

function periodsTable() {
  const P = S.periods, cols = [{ t: 'Показатель' }, ...P.map(p => ({ t: `<span class="col" style="align-items:flex-end;gap:2px"><span style="font-size:14px;font-weight:700;color:${p.key === 'today' ? 'var(--t1)' : 'var(--t2)'}">${p.name}</span><span>${p.sub}</span></span>`, r: 1 }))];
  const row = (label, f, opts = {}) => [`<span class="${opts.muted ? 't2' : ''}" style="font-weight:${opts.bold ? 700 : 500}">${label}</span>`, ...P.map(p => `<span class="${p.forecast ? 't2' : ''}" style="font-weight:${opts.bold ? 700 : 600}">${f(p.v)}</span>`)];
  const rows = [row('Заказы', v => fs(v.orderCount)), row('Выручка', v => fs(v.revenue), { bold: 1 }), row('Закупка', v => fs(-v.purchase), { muted: 1 }), row('Комиссия Uzum', v => fs(-v.commission), { muted: 1 }),
    row('Логистика', v => fs(-v.logistics), { muted: 1 }), row('Возвраты', v => fs(-v.returnsValue), { muted: 1 }), row('Расходы Uzum (хранение и др.)', v => fs(-v.expenses), { muted: 1 })];
  const total = ['<span class="gain" style="font-weight:800">Чистая прибыль</span>', ...P.map(p => `<span class="col" style="align-items:flex-end;gap:2px"><span class="gain" style="font-weight:800">${fs(p.v.net)}</span><span class="muted" style="font-size:13px;font-weight:600">маржа ${fp(p.v.revenue ? p.v.net / p.v.revenue * 100 : null)}</span></span>`)];
  const np = P[4].v.noPurchaseUnits + P[2].v.noPurchaseUnits;
  return `<section class="card"><div class="chead"><h2>Сравнение периодов</h2><span class="muted">сум</span></div>${table(cols, rows, { total })}
<span class="foot">Сегодня — по ${timeHM(Date.now())}. Прогноз — по темпу с начала месяца. Чистая прибыль = выплата Uzum − закупка − расходы Uzum.${np ? ` <b class="apr">У ${np} проданных единиц нет закупки — прибыль по ним завышена.</b> <a href="#products" data-filter="nopurchase">Указать закупку</a>` : ''}</span></section>`;
}

function chartCard() {
  const now = Date.now(), from = C.monthStart(now), days = C.daysInMonth(now);
  const d = C.daily(S.fin, S.skuMap, from, days), max = Math.max(1, ...d.map(x => x.profit));
  const today = new Date(now).getDate() - 1;
  const best = d.slice(0, today + 1).reduce((b, x, i) => x.profit > d[b].profit ? i : b, 0);
  const bars = d.map((x, i) => `<span class="${i === best ? 'peak' : ''}" title="${dateDM(x.t)}: ${fs(x.profit)} сум" style="height:${i > today ? 0 : Math.max(3, Math.round(Math.max(0, x.profit) / max * 120))}px;${i > today ? 'background:transparent;border:1px dashed var(--line2);height:20px' : ''}"></span>`).join('');
  const mtd = S.periods[2].v, last = S.periods[4].v;
  return `<section class="card"><div class="chead"><span class="col" style="gap:4px"><span class="muted" style="font-weight:600">Чистая прибыль · ${S.periods[2].name.toLowerCase()}</span><span class="row" style="gap:12px"><span style="font-size:40px;font-weight:800;letter-spacing:-0.03em" class="num">${fs(mtd.net)}</span><span class="muted">сум</span></span></span>
<span class="col" style="align-items:flex-end;gap:4px"><span class="muted" style="font-size:13px">Прогноз на месяц</span><b class="num" style="font-size:20px">${fs(S.periods[3].v.net)}</b>${last.net ? delta((S.periods[3].v.net - last.net) / Math.abs(last.net) * 100) + '<span class="muted" style="font-size:12px">к прошлому месяцу</span>' : ''}</span></div>
<div class="bars" role="img" aria-label="Прибыль по дням">${bars}</div><div class="row muted" style="justify-content:space-between;font-size:12px"><span>1</span><span>8</span><span>15</span><span>22</span><span>${days}</span></div></section>`;
}

function todoCard() {
  const items = [];
  if (S.orders.length) {
    const t = Math.min(...S.orders.map(o => C.toMs(o.acceptUntil) || Infinity));
    const left = Number.isFinite(t) ? Math.round((t - Date.now()) / 60000) : null;
    items.push([ico('clock', 20, 'var(--apr)'), `${S.orders.length} ${plural(S.orders.length, 'заказ ждёт', 'заказа ждут', 'заказов ждут')} подтверждения`, left !== null ? (left > 0 ? `первый сгорит через ${left >= 60 ? Math.floor(left / 60) + ' ч ' : ''}${left % 60} мин` : 'срок подтверждения прошёл') : '', '#orders']);
  }
  const low = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e.days !== null && x.e.days <= 7).sort((a, b) => a.e.days - b.e.days);
  if (low.length) items.push([ico('box', 20, 'var(--gain)'), `${low.length} ${plural(low.length, 'товар скоро закончится', 'товара скоро закончатся', 'товаров скоро закончатся')}`, low.slice(0, 2).map(x => `${esc(x.s.title)} — ${Math.max(0, Math.round(x.e.days))} дн.`).join(', '), '#products']);
  const neg = S.skus.filter(s => { const e = S.econ.get(s.skuId); return e.unit !== null && e.unit < 0; });
  if (neg.length) items.push([ico('down', 20, 'var(--apr)'), `${neg.length} ${plural(neg.length, 'товар продаётся', 'товара продаются', 'товаров продаются')} в минус`, neg.slice(0, 2).map(s => esc(s.title)).join(', '), '#products']);
  const np = S.skus.filter(s => C.purchaseOf(s, null) === null);
  if (np.length) items.push([ico('tag', 20, 'var(--ai)'), `Нет закупки у ${np.length} ${plural(np.length, 'товара', 'товаров', 'товаров')}`, 'без неё прибыль не посчитать', '#settings']);
  const def = S.skus.filter(s => s.defected + s.missing > 0);
  if (def.length) items.push([ico('info', 20, 'var(--apr)'), `Брак или недостача у ${def.length} ${plural(def.length, 'товара', 'товаров', 'товаров')}`, 'по данным склада Uzum', '#returns']);
  const body = items.length ? items.map(([i, t, s, h], k) => `<a href="${h}" class="row" style="gap:14px;padding:14px 0;text-decoration:none;${k ? 'border-top:1px solid var(--line)' : ''}"><span class="thumb" style="width:42px;height:42px;border-radius:14px">${i}</span><span class="col grow" style="gap:2px"><b>${t}</b><span class="muted ellipsis" style="font-size:14px">${s}</span></span>${ico('down', 16, 'var(--t3)')}</a>`).join('') : '<div class="empty">Всё сделано</div>';
  return `<section class="card"><h2>Нужно сделать</h2><div class="col">${body}</div></section>`;
}

function topCard() {
  const rows = [...S.stats30.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  if (!rows.length) return `<section class="card"><h2>Товары за 30 дней</h2><div class="empty">Продаж за 30 дней нет</div></section>`;
  const t = rows.map(r => { const s = S.skuMap.get(r.skuId); return [`<span class="pname">${thumb(s && s.image)}<span class="col" style="min-width:0"><b class="ellipsis">${esc(s ? s.title : r.title)}</b><span class="muted" style="font-size:13px">${esc(s ? s.variant || s.code : r.variant)}</span></span></span>`, fs(r.units), fs(r.revenue), `<span class="${r.profit < 0 ? 'apr' : 'gain'}" style="font-weight:700">${fs(r.profit)}</span>`, `<span class="${r.profit < 0 ? 'apr' : ''}">${fp(r.revenue ? r.profit / r.revenue * 100 : null, 0)}</span>`, S.abc.get(r.skuId) || '']; });
  return `<section class="card"><div class="chead"><h2>Лучшие товары · 30 дней</h2><a href="#products" class="btn ghost sm">Все товары</a></div>${table([{ t: 'Товар' }, { t: 'Продано', r: 1 }, { t: 'Выручка, сум', r: 1 }, { t: 'Прибыль, сум', r: 1 }, { t: 'Маржа', r: 1 }, { t: 'ABC', r: 1 }], t, { hl: i => rows[i].profit < 0 })}</section>`;
}

const WIDGETS = { tip: ['Совет помощника', insight], periods: ['Сравнение периодов', periodsTable], chart: ['Прибыль по дням', chartCard], todo: ['Нужно сделать', todoCard], top: ['Лучшие товары', topCard] };
const widgetPrefs = () => { try { const w = JSON.parse(localStorage.getItem('hisob.widgets')); if (Array.isArray(w)) return w.filter(x => WIDGETS[x.k]); } catch { } return Object.keys(WIDGETS).map(k => ({ k, on: true })); };

function pageHome() {
  const w = widgetPrefs().filter(x => x.on).map(x => x.k);
  const pair = w.includes('chart') && w.includes('todo') ? `<div class="grid2">${chartCard()}${todoCard()}</div>` : null;
  const html = []; let pairDone = false;
  for (const k of w) {
    if ((k === 'chart' || k === 'todo') && pair) { if (!pairDone) { html.push(pair); pairDone = true; } continue; }
    html.push(WIDGETS[k][1]());
  }
  return `${head('Сводка', updated(), `<button class="btn ghost" data-act="widgets">${ico('grid', 18)}Настроить</button>`)}${errBanner(['finance', 'products', 'orders', 'expenses'])}${html.join('')}`;
}

const OSTAT = [['CREATED', 'Новые'], ['PACKING', 'Сборка'], ['PENDING_DELIVERY', 'Ждут отгрузки'], ['DELIVERING', 'В пути'], ['COMPLETED', 'Выполнены'], ['CANCELED', 'Отменены']];
function pageOrders() {
  const list = S.ordersCache[S.ordersTab];
  const seg = `<div class="seg" role="group" aria-label="Статус">${OSTAT.map(([k, t]) => `<button data-act="otab" data-v="${k}" aria-pressed="${S.ordersTab === k}">${t}${k === 'CREATED' && S.orders.length ? ' · ' + S.orders.length : ''}</button>`).join('')}</div>`;
  let body;
  if (!list) body = `<div class="empty"><span class="spin" style="display:inline-block"></span></div>`;
  else if (!list.length) body = `<div class="empty">Заказов нет</div>`;
  else {
    const rows = list.map(o => {
      const items = (o.orderItems || []).map(it => { const s = S.skuMap.get(it.skuId); return `<span class="pname">${thumb(s && s.image, 36)}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:340px">${esc(it.productTitle || (s && s.title) || it.skuTitle || 'Товар')}</b><span class="muted" style="font-size:13px">${esc(it.skuTitle || '')} · ${it.amount || 1} шт</span></span></span>`; }).join('<span style="height:8px;display:block"></span>');
      const au = C.toMs(o.acceptUntil), left = au ? Math.round((au - Date.now()) / 60000) : null;
      const until = S.ordersTab === 'CREATED' && left !== null ? `<span class="${left < 60 ? 'apr' : ''}" style="font-weight:700">${left <= 0 ? 'срок вышел' : (left >= 60 ? Math.floor(left / 60) + ' ч ' : '') + (left % 60) + ' мин'}</span>` : `<span class="muted">${C.toMs(o.dateCreated) ? dateDM(C.toMs(o.dateCreated)) + ', ' + timeHM(C.toMs(o.dateCreated)) : '—'}</span>`;
      return [`<b class="num">№ ${o.id}</b>`, items, fs(o.price), `<span class="pill idle">${esc(o.scheme || 'FBS')}</span>`, until, S.ordersTab === 'CREATED' ? `<button class="btn pri sm" data-act="confirm" data-id="${o.id}">${ico('check', 16)}Подтвердить</button>` : ''];
    });
    body = table([{ t: 'Заказ' }, { t: 'Товары' }, { t: 'Сумма, сум', r: 1 }, { t: 'Схема' }, { t: S.ordersTab === 'CREATED' ? 'Осталось' : 'Создан', r: 1 }, { t: '', r: 1 }], rows);
  }
  const all = S.ordersTab === 'CREATED' && list && list.length > 1 ? `<button class="btn pri" data-act="confirmAll">${ico('check', 18)}Подтвердить все ${list.length}</button>` : '';
  return `${head('Заказы', 'FBS и DBS · ' + updated(), all)}${errBanner(['orders'])}${S.ordersTab === 'CREATED' && list && list.length ? note('каждый новый FBS-заказ нужно подтвердить, иначе Uzum его отменит. Подтверждение уходит в Uzum сразу.') : ''}
<section class="card"><div class="chead">${seg}</div>${body}</section>`;
}

function pageProducts() {
  const q = S.prodQuery.trim().toLowerCase();
  let list = S.skus.map(s => ({ s, e: S.econ.get(s.skuId), st: S.stats30.get(s.skuId) }));
  if (q) list = list.filter(x => (x.s.title + ' ' + x.s.variant + ' ' + x.s.code + ' ' + x.s.barcode).toLowerCase().includes(q));
  const F = { all: () => true, neg: x => x.e.unit !== null && x.e.unit < 0, low: x => x.e.days !== null && x.e.days <= 14, nopurchase: x => x.e.purchase === null };
  list = list.filter(F[S.prodFilter] || F.all).sort((a, b) => ((b.st && b.st.revenue) || 0) - ((a.st && a.st.revenue) || 0));
  const counts = Object.fromEntries(Object.entries(F).map(([k, f]) => [k, S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(f).length]));
  const seg = `<div class="seg" role="group" aria-label="Фильтр">${[['all', 'Все'], ['neg', 'В минусе'], ['low', 'Кончаются'], ['nopurchase', 'Без закупки']].map(([k, t]) => `<button data-act="pfilter" data-v="${k}" aria-pressed="${S.prodFilter === k}">${t} · ${counts[k]}</button>`).join('')}</div>`;
  const rows = list.slice(0, 300).map(({ s, e, st }) => [
    `<span class="pname">${thumb(s.image)}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:210px">${esc(s.title)}</b><span class="muted" style="font-size:13px">${esc(s.variant ? s.variant + ' · ' : '')}${esc(s.code)}</span></span></span>`,
    fs(s.price),
    `<button class="btn ghost sm" data-act="purchase" data-sku="${s.skuId}" style="min-width:96px;justify-content:flex-end">${e.purchase === null ? '<span class="apr">указать</span>' : fs(e.purchase)}</button>`,
    fs(e.comm), e.logi === null ? '<span class="muted">—</span>' : fs(e.logi),
    e.unit === null ? '<span class="muted">—</span>' : `<b class="${e.unit < 0 ? 'apr' : 'gain'}">${e.unit > 0 ? '+' : ''}${fs(e.unit)}</b>`,
    e.margin === null ? '—' : `<span class="${e.margin < 0 ? 'apr' : ''}">${fp(e.margin, 0)}</span>`,
    fs(st ? st.units : 0), fs(e.stock),
    e.days === null ? '<span class="muted">—</span>' : `<span class="${e.days <= 7 ? 'apr' : ''}" style="font-weight:700">${Math.round(e.days)} дн.</span>`,
    S.abc.get(s.skuId) || '<span class="muted">—</span>',
    `<button class="btn ghost sm" data-act="price" data-sku="${s.skuId}">Цена</button>`]);
  const body = S.skus.length ? (rows.length ? table([{ t: 'Товар' }, { t: 'Цена', r: 1 }, { t: 'Закупка', r: 1 }, { t: 'Комиссия', r: 1 }, { t: 'Логистика', r: 1 }, { t: 'С продажи', r: 1 }, { t: 'Маржа', r: 1 }, { t: 'Продано 30 дн', r: 1 }, { t: 'Остаток', r: 1 }, { t: 'Хватит', r: 1 }, { t: 'ABC', r: 1 }, { t: '', r: 1 }], rows, { hl: i => list[i].e.unit !== null && list[i].e.unit < 0, cls: 'wide' }) : '<div class="empty">Ничего не нашли</div>') : '<div class="empty">Товаров нет</div>';
  return `${head('Товары', `${S.skus.length} SKU · ${updated()}`)}${errBanner(['products'])}
<section class="card"><div class="chead">${seg}<label class="row" style="gap:8px;flex:1 1 260px;max-width:360px;background:var(--s2);border-radius:22px;padding:0 14px;min-height:44px">${ico('search', 18, 'var(--t3)')}<input data-act="pquery" value="${esc(S.prodQuery)}" placeholder="Название, артикул или штрихкод" style="border:0;background:transparent;outline:none;flex:1;min-width:0"></label></div>${body}
<span class="foot">«С продажи» = цена − закупка − комиссия − логистика (средние за 30 дней по данным Uzum). «Хватит» = остаток FBO + FBS ÷ продажи в день.</span></section>`;
}

function finRange() {
  const now = Date.now();
  return { mtd: [C.monthStart(now), now + 1, 'Этот месяц'], last: [C.monthStart(now, -1), C.monthStart(now), 'Прошлый месяц'], d30: [C.startOfDay(now) - 29 * DAY, now + 1, '30 дней'], d7: [C.startOfDay(now) - 6 * DAY, now + 1, '7 дней'] }[S.finRange];
}
function pageFinance() {
  const [from, to] = finRange();
  const a = C.aggregate(S.fin, S.skuMap, from, to), exp = C.expensesIn(S.payments, from, to), net = a.payout - a.purchase - exp;
  const seg = `<div class="seg" role="group" aria-label="Период">${[['mtd', 'Этот месяц'], ['last', 'Прошлый месяц'], ['d30', '30 дней'], ['d7', '7 дней']].map(([k, t]) => `<button data-act="frange" data-v="${k}" aria-pressed="${S.finRange === k}">${t}</button>`).join('')}</div>`;
  const kept = a.revenue - a.payout;
  const lines = [['Выручка', a.revenue, 'var(--cost)', 1], ['Удержал Uzum', -kept, 'var(--apr)'], ['  в т.ч. комиссия', -a.commission, null, 0, 1], ['  в т.ч. логистика', -a.logistics, null, 0, 1], ['Выплата от Uzum', a.payout, 'var(--cost)', 1], ['Закупка', -a.purchase, 'var(--apr)'], ['Расходы Uzum (хранение и др.)', -exp, 'var(--apr)'], ['Чистая прибыль', net, 'var(--gain)', 1]];
  const rows = lines.map(([n, v, c, b, sub]) => [`<span style="font-weight:${b ? 800 : 500};${sub ? 'color:var(--t3);padding-left:14px' : ''};${n === 'Чистая прибыль' ? 'color:var(--gain)' : ''}">${n.trim()}</span>`, `<b class="${n === 'Чистая прибыль' ? 'gain' : ''}" style="font-weight:${b ? 800 : 600}">${fs(v)}</b>`, sub ? '' : `<span class="row" style="gap:10px;justify-content:flex-end"><span class="hbar" style="width:180px"><i style="width:${a.revenue ? Math.min(100, Math.abs(v) / a.revenue * 100) : 0}%;background:${c}"></i></span><span class="muted" style="width:52px;text-align:right">${fp(a.revenue ? Math.abs(v) / a.revenue * 100 : null, 1)}</span></span>`]);
  const days = Math.max(1, Math.round((Math.min(to, Date.now()) - from) / DAY));
  const d = C.daily(S.fin, S.skuMap, C.startOfDay(from), Math.min(days, 62)), max = Math.max(1, ...d.map(x => Math.abs(x.profit)));
  const bars = d.map(x => `<span title="${dateDM(x.t)}: ${fs(x.profit)} сум" style="height:${Math.max(3, Math.round(Math.abs(x.profit) / max * 120))}px;background:${x.profit < 0 ? 'var(--apr)' : 'var(--bar)'}"></span>`).join('');
  const prow = (S.payments || []).filter(p => { const t = C.toMs(p.dateService ?? p.dateCreated); return t >= from && t < to; }).slice(0, 50).map(p => [dateDM(C.toMs(p.dateService ?? p.dateCreated)), esc(p.name || p.type || '—'), `<span class="muted">${esc(p.source || '')}</span>`, fs(-Math.abs(p.paymentPrice ?? p.amount ?? 0))]);
  return `${head('Финансы', updated(), seg)}${errBanner(['finance', 'expenses'])}
<div class="kpis">${[['Выручка', fs(a.revenue)], ['Чистая прибыль', `<span class="gain">${fs(net)}</span>`], ['Маржа', fp(a.revenue ? net / a.revenue * 100 : null)], ['Заказы', fs(a.orderCount)]].map(([l, v]) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span></div>`).join('')}</div>
<section class="card"><div class="chead"><h2>Отчёт о прибыли</h2><span class="muted">сум · доля от выручки</span></div>${table([{ t: 'Статья' }, { t: 'Сумма', r: 1 }, { t: 'Доля выручки', r: 1 }], rows)}
<span class="foot">«Удержал Uzum» = выручка − выплата продавцу по данным Uzum (комиссия, логистика, возвраты и прочее).${a.noPurchaseUnits ? ` <b class="apr">У ${a.noPurchaseUnits} единиц нет закупки.</b>` : ''}</span></section>
<section class="card"><h2>Прибыль по дням</h2><div class="bars" role="img" aria-label="Прибыль по дням">${bars}</div></section>
<section class="card"><div class="chead"><h2>Расходы Uzum</h2><b class="num">${fs(-exp)} сум</b></div>${prow.length ? table([{ t: 'Дата' }, { t: 'Что' }, { t: 'Источник' }, { t: 'Сумма, сум', r: 1 }], prow) : '<div class="empty">Расходов за период нет</div>'}</section>`;
}

function pageReturns() {
  const now = Date.now(), st = C.perSku(S.fin, S.skuMap, now - 30 * DAY, now + 1), rows = [...st.values()].filter(r => r.returns > 0).sort((a, b) => b.returns / b.units - a.returns / a.units);
  const units = [...st.values()].reduce((s, r) => s + r.units, 0), rets = rows.reduce((s, r) => s + r.returns, 0);
  const causes = {}; rows.forEach(r => Object.entries(r.causes).forEach(([c, n]) => { causes[c] = (causes[c] || 0) + n; }));
  const ce = Object.entries(causes).sort((a, b) => b[1] - a[1]), cp = C.pctRound(ce.map(x => x[1]));
  const retVal = C.aggregate(S.fin, S.skuMap, now - 30 * DAY, now + 1).returnsValue;
  const def = S.skus.filter(s => s.defected + s.missing > 0);
  const t1 = rows.length ? table([{ t: 'Товар' }, { t: 'Продано', r: 1 }, { t: 'Возвраты', r: 1 }, { t: 'Доля', r: 1 }, { t: 'Главная причина' }], rows.map(r => { const s = S.skuMap.get(r.skuId); const top = Object.entries(r.causes).sort((a, b) => b[1] - a[1])[0]; const p = r.returns / r.units * 100; return [`<span class="pname">${thumb(s && s.image)}<b class="ellipsis" style="max-width:300px">${esc(s ? s.title : r.title)}</b></span>`, fs(r.units), fs(r.returns), `<b class="${p > 5 ? 'apr' : ''}">${fp(p)}</b>`, top ? esc(top[0]) : '<span class="muted">не указана</span>']; }), { hl: i => rows[i].returns / rows[i].units > 0.05 }) : '<div class="empty">Возвратов за 30 дней нет</div>';
  const t2 = def.length ? table([{ t: 'Товар' }, { t: 'Брак', r: 1 }, { t: 'Недостача', r: 1 }, { t: 'Закупка, сум', r: 1 }, { t: 'Потеряно, сум', r: 1 }], def.map(s => { const p = C.purchaseOf(s, null); return [`<span class="pname">${thumb(s.image)}<b class="ellipsis" style="max-width:300px">${esc(s.title)}</b></span>`, fs(s.defected), fs(s.missing), fs(p), p === null ? '—' : `<b class="apr">${fs(-(s.defected + s.missing) * p)}</b>`]; })) : '<div class="empty">Брака и недостачи нет</div>';
  return `${head('Возвраты и потери', '30 дней · ' + updated())}${errBanner(['finance', 'products'])}
<div class="kpis">${[['Возвращено', `${fs(rets)} шт`, units ? fp(rets / units * 100) + ' проданных' : ''], ['Стоимость возвратов', fs(retVal), 'сум'], ['Брак и недостача', `${fs(def.reduce((s, x) => s + x.defected + x.missing, 0))} шт`, 'на складе Uzum'], ['Главная причина', ce[0] ? esc(ce[0][0]) : '—', ce[0] ? cp[0] + '% возвратов' : '']].map(([l, v, s]) => `<div class="kpi"><span class="l">${l}</span><span class="v" style="font-size:24px">${v}</span><span class="muted" style="font-size:14px">${s}</span></div>`).join('')}</div>
<section class="card"><h2>Возвраты по товарам</h2>${t1}</section>
${ce.length ? `<section class="card"><h2>Причины</h2><div class="col" style="gap:12px">${ce.map(([c, n], i) => `<div class="row" style="gap:12px"><span style="flex:0 0 220px" class="ellipsis">${esc(c)}</span><span class="hbar grow"><i style="width:${cp[i]}%"></i></span><b class="num" style="width:40px;text-align:right">${n}</b><span class="muted" style="width:44px;text-align:right">${cp[i]}%</span></div>`).join('')}</div></section>` : ''}
<section class="card"><h2>Брак и недостача на складе Uzum</h2>${t2}</section>`;
}

function pageSettings() {
  const checks = S.checks || [];
  const np = S.skus.filter(s => C.purchaseOf(s, null) === null).length, fromUzum = S.skus.filter(s => s.purchaseUzum).length, own = Object.keys(C.purchaseOverrides.all()).length;
  return `${head('Подключения', updated())}
<section class="card"><div class="chead"><h2>Ключ Uzum Seller API</h2><span class="row" style="gap:10px"><span class="pill ${S.shops.length ? 'ok' : 'bad'}">${S.shops.length ? 'Подключено' : 'Нет доступа'}</span><button class="btn ghost sm" data-act="check">Проверить</button><button class="btn ghost sm" data-act="logout">Сменить ключ</button></span></div>
<span class="muted">Ключ хранится только в этом браузере: ${esc(auth.token.slice(0, 6))}…${esc(auth.token.slice(-4))}</span>
${checks.length ? table([{ t: 'Что проверили' }, { t: 'Ответ Uzum' }, { t: 'Для чего' }], checks.map(c => [`<b>${c.name}</b>`, `<span class="pill ${c.ok ? 'ok' : 'bad'}">${c.ok ? 'Работает' : esc(c.err)}</span>`, `<span class="t2">${c.why}</span>`])) : ''}
<span class="foot">Право менять цены и подтверждать заказы проверится при первом действии — Hisob не делает изменений без вашего «да».</span></section>
<section class="card"><div class="chead"><h2>Закупочные цены</h2><span class="muted">без них не посчитать прибыль</span></div>
<div class="col">${[['Из Uzum', `указана у ${fromUzum} SKU из ${S.skus.length}`], ['Свои цены в Hisob', `${own} SKU (из Excel или вручную)`], ['Нет закупки', `${np} SKU`]].map(([a, b], i) => `<div class="row" style="padding:12px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><b class="grow">${a}</b><span class="${i === 2 && np ? 'apr' : 't2'}" style="font-weight:600">${b}</span></div>`).join('')}</div>
<div class="row wrap" style="gap:10px"><label class="btn pri">${ico('upload', 18)}Загрузить Excel или CSV<input type="file" accept=".xlsx,.xls,.csv" data-act="import" hidden></label><a class="btn ghost" href="#products" data-filter="nopurchase">Указать вручную</a></div>
<span class="foot">Файл: колонка с артикулом (или штрихкодом, или SKU ID) и колонка с закупкой. Hisob сам найдёт колонки и сопоставит товары.</span>
<div id="importResult"></div></section>
<section class="card"><div class="chead"><h2>Данные из Uzum</h2><span class="muted">первые записи — для проверки расчётов</span></div>
<details><summary style="cursor:pointer;font-weight:700">Показать</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:420px;overflow:auto;background:var(--s2);padding:14px;border-radius:14px">${esc(JSON.stringify(S.sample, null, 2))}</pre></details>
<span class="foot">Даты финансов: ${localStorage.getItem('hisob.finUnit') === 'ms' ? 'миллисекунды' : 'секунды'}. Если цифры не сходятся с кабинетом Uzum — пришлите этот блок.</span></section>`;
}

// ---------------- render ----------------
function loginView(err = '') {
  return `<div class="login"><div class="box">${wordmark()}<h1 style="margin:8px 0 0;font-size:34px;line-height:1.15;font-weight:800;letter-spacing:-0.02em">Чистая прибыль<br>вашего магазина на Uzum</h1>
<p class="t2" style="margin:0;font-size:16px">Вставьте API-ключ из кабинета продавца Uzum: <b>Настройки → Ключи API</b>. Пароль не нужен.</p>
<form class="col" style="gap:12px" data-act="login"><input class="input" name="token" type="password" autocomplete="off" placeholder="API-ключ Uzum" required aria-label="API-ключ Uzum">
<button class="btn pri" style="min-height:52px" type="submit">Войти</button></form>
${err ? `<div class="banner">${esc(err)}</div>` : ''}<span class="muted" style="font-size:13px">Ключ хранится только в вашем браузере. Hisob работает через официальный API Uzum и ничего не меняет без вашего «да».</span></div></div>`;
}

export function render() {
  if (!auth.token) { app.innerHTML = loginView(S.loginErr); return; }
  if (S.err.shops && !S.shops.length) { app.innerHTML = loginView(S.err.shops); return; }
  const page = location.hash.slice(1) || 'home'; S.page = page;
  if (page === 'ai') { app.innerHTML = `<div class="app">${rail()}${renderChat()}</div>`; bindChat(); return; }
  const main = S.loading ? `<div class="empty" style="padding:120px 0"><span class="spin" style="display:inline-block"></span><p>Загружаем данные Uzum…</p></div>`
    : ({ home: pageHome, orders: pageOrders, products: pageProducts, finance: pageFinance, returns: pageReturns, settings: pageSettings }[page] || pageHome)();
  const y = window.scrollY;
  app.innerHTML = `<div class="app">${rail()}<main class="main"><div class="page">${main}</div></main></div>`;
  window.scrollTo(0, y);
}

// ---------------- actions ----------------
async function doPrice(skuId) {
  const s = S.skuMap.get(Number(skuId)) || S.skuMap.get(skuId); if (!s) return;
  const e = S.econ.get(s.skuId);
  const v = await new Promise(res => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog" class="col" style="gap:14px"><h2 class="h2">Новая цена</h2><span class="t2">${esc(s.title)}${s.variant ? ' · ' + esc(s.variant) : ''}<br>Сейчас ${fs(s.price)} сум${e.unit !== null ? `, с продажи ${fs(e.unit)} сум` : ''}</span>
<input class="input" name="p" inputmode="numeric" value="${s.price || ''}" aria-label="Новая цена, сум"><span class="muted" id="pv"></span>
<div class="row" style="justify-content:flex-end;gap:10px"><button class="btn ghost" value="">Отмена</button><button class="btn pri" value="ok">Дальше</button></div></form>`;
    document.body.appendChild(d);
    const inp = d.querySelector('input'), pv = d.querySelector('#pv');
    const upd = () => { const p = Number(inp.value.replace(/\D/g, '')); if (e.purchase !== null && e.comm !== null) { const c = s.price ? e.comm / s.price * p : e.comm; const u = p - e.purchase - c - (e.logi || 0); pv.innerHTML = `С продажи будет <b class="${u < 0 ? 'apr' : 'gain'}">${fs(u)} сум</b>`; } };
    inp.addEventListener('input', upd); upd();
    d.addEventListener('close', () => { const ok = d.returnValue === 'ok'; const p = Number(inp.value.replace(/\D/g, '')); d.remove(); res(ok && p > 0 ? p : null); });
    d.showModal(); inp.select();
  });
  if (!v || v === s.price) return;
  const go = await ask('Изменить цену в Uzum?', `«${esc(s.title)}»: ${fs(s.price)} → <b>${fs(v)} сум</b>.<br>Покупатели увидят новую цену сразу.`, [{ t: 'Отмена', v: '' }, { t: 'Да, изменить', v: 'ok', kind: 'pri' }]);
  if (go !== 'ok') return;
  try {
    await api.sendPrice(s.shopId, s.productId, [{ skuId: s.skuId, skuTitle: s.variant || s.title, fullPrice: v, sellPrice: v }]);
    s.price = v; derive(); render(); toast('Цена изменена в Uzum');
    return true;
  } catch (err) { toast('Не получилось: ' + errText(err), 5000); return false; }
}
export { doPrice };

async function doPurchase(skuId) {
  const s = S.skuMap.get(Number(skuId)); if (!s) return;
  const cur = C.purchaseOf(s, null);
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog" class="col" style="gap:14px"><h2 class="h2">Закупочная цена</h2><span class="t2">${esc(s.title)}${s.variant ? ' · ' + esc(s.variant) : ''}</span><input class="input" name="p" inputmode="numeric" value="${cur ?? ''}" placeholder="сум за 1 шт" aria-label="Закупка, сум"><span class="muted" style="font-size:13px">Хранится в Hisob, в Uzum не отправляется.</span><div class="row" style="justify-content:flex-end;gap:10px"><button class="btn ghost" value="">Отмена</button><button class="btn pri" value="ok">Сохранить</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => { if (d.returnValue === 'ok') { const p = Number(d.querySelector('input').value.replace(/\D/g, '')); if (p > 0) { C.purchaseOverrides.setMany({ [s.skuId]: p }); derive(); render(); toast('Закупка сохранена'); } } d.remove(); });
  d.showModal(); d.querySelector('input').select();
}

export async function confirmOrders(ids) {
  let ok = 0, fail = [];
  for (const id of ids) { try { await api.confirmOrder(id); ok++; } catch (e) { fail.push(errText(e)); } }
  S.orders = S.orders.filter(o => !ids.includes(o.id) || fail.length); S.ordersCache = { CREATED: S.orders };
  api.fbsOrders(shopIds(), 'CREATED').then(o => { S.orders = o; S.ordersCache.CREATED = o; render(); }).catch(() => { });
  return { ok, fail };
}

async function runChecks() {
  const ids = shopIds(), now = Date.now();
  const tests = [['Магазины', 'Список магазинов', () => api.shops()], ['Товары', 'Цены, закупка, остатки', () => api.products(ids[0])], ['Финансы', 'Прибыль и отчёты', () => api.finance(ids, now - 7 * DAY, now)], ['Заказы FBS', 'Новые заказы', () => api.fbsOrders(ids, 'CREATED')], ['Расходы', 'Хранение и другие расходы', () => api.expenses(ids, now - 7 * DAY, now)]];
  S.checks = [];
  for (const [name, why, f] of tests) { try { await f(); S.checks.push({ name, why, ok: true }); } catch (e) { S.checks.push({ name, why, ok: false, err: errText(e) }); } render(); }
}

async function importPurchase(file) {
  const out = document.getElementById('importResult');
  let rows;
  if (/\.csv$/i.test(file.name)) {
    const text = await file.text(); const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    rows = text.split(/\r?\n/).filter(Boolean).map(l => l.split(sep).map(x => x.replace(/^"|"$/g, '').trim()));
  } else {
    if (!window.XLSX) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
    const wb = window.XLSX.read(await file.arrayBuffer()); rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false });
  }
  const hdr = (rows[0] || []).map(h => String(h || '').toLowerCase());
  const pick = re => hdr.findIndex(h => re.test(h));
  let ci = pick(/закуп|себест|purchase|cost/), ki = pick(/артикул|sku|код|barcode|штрих/);
  if (ci < 0 || ki < 0) { out.innerHTML = `<div class="banner">Не нашли колонки. Нужны «артикул» (или штрихкод / SKU ID) и «закупка».</div>`; return; }
  const idx = new Map(); S.skus.forEach(s => [s.code, s.barcode, String(s.skuId)].filter(Boolean).forEach(k => idx.set(String(k).trim().toLowerCase(), s)));
  const found = {}, miss = [];
  rows.slice(1).forEach(r => { const k = String(r[ki] || '').trim().toLowerCase(), p = Number(String(r[ci] || '').replace(/[^\d.,]/g, '').replace(',', '.')); if (!k || !p) return; const s = idx.get(k); if (s) found[s.skuId] = Math.round(p); else miss.push(r[ki]); });
  C.purchaseOverrides.setMany(found); derive(); render();
  const o2 = document.getElementById('importResult'); if (o2) o2.innerHTML = `<div class="note">${orb(30)}<span class="txt">Сопоставили <b>${Object.keys(found).length}</b> строк.${miss.length ? ` Не нашли ${miss.length}: ${esc(miss.slice(0, 5).join(', '))}${miss.length > 5 ? '…' : ''}` : ''}</span></div>`;
}

// ---------------- events ----------------
document.addEventListener('submit', async e => {
  if (e.target.dataset.act !== 'login') return;
  e.preventDefault();
  const t = new FormData(e.target).get('token').trim(); if (!t) return;
  auth.token = t; S.loginErr = ''; S.err = {};
  await loadAll();
  if (S.err.shops) { S.loginErr = S.err.shops; auth.token = ''; render(); }
});
document.addEventListener('click', async e => {
  const q = e.target.closest('[data-q]'); if (q) sessionStorage.setItem('hisob.q', q.dataset.q);
  const f = e.target.closest('[data-filter]'); if (f) { S.prodFilter = f.dataset.filter; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'theme') { theme.set(theme.get() === 'dark' ? 'light' : 'dark'); render(); }
  else if (act === 'logout') { if (await ask('Выйти?', 'Ключ будет удалён из этого браузера. Закупочные цены останутся.', [{ t: 'Отмена', v: '' }, { t: 'Выйти', v: 'ok', kind: 'pri' }]) === 'ok') { auth.token = ''; S.shops = []; render(); } }
  else if (act === 'reload') loadAll();
  else if (act === 'otab') { S.ordersTab = b.dataset.v; render(); if (!S.ordersCache[S.ordersTab]) { try { S.ordersCache[S.ordersTab] = await api.fbsOrders(shopIds(), S.ordersTab); } catch (err) { S.ordersCache[S.ordersTab] = []; toast(errText(err)); } render(); } }
  else if (act === 'confirm' || act === 'confirmAll') {
    const ids = act === 'confirm' ? [Number(b.dataset.id)] : S.orders.map(o => o.id);
    if (await ask(ids.length > 1 ? `Подтвердить ${ids.length} заказов?` : `Подтвердить заказ № ${ids[0]}?`, 'Подтверждение уйдёт в Uzum. После него заказ нужно собрать и сдать вовремя.', [{ t: 'Отмена', v: '' }, { t: 'Подтвердить', v: 'ok', kind: 'pri' }]) !== 'ok') return;
    b.disabled = true; const r = await confirmOrders(ids);
    toast(r.fail.length ? `Подтверждено ${r.ok}, ошибка: ${r.fail[0]}` : `Подтверждено: ${r.ok}`, 4000); render();
  }
  else if (act === 'pfilter') { S.prodFilter = b.dataset.v; render(); }
  else if (act === 'frange') { S.finRange = b.dataset.v; render(); }
  else if (act === 'price') doPrice(b.dataset.sku);
  else if (act === 'purchase') doPurchase(b.dataset.sku);
  else if (act === 'check') runChecks();
  else if (act === 'widgets') editWidgets();
});
document.addEventListener('change', e => {
  const a = e.target.dataset.act;
  if (a === 'shop') { S.shopSel = e.target.value; localStorage.setItem('hisob.shop', S.shopSel); loadAll(); }
  if (a === 'import' && e.target.files[0]) importPurchase(e.target.files[0]).catch(err => toast('Не удалось прочитать файл: ' + err.message, 5000));
});
let qTimer; document.addEventListener('input', e => { if (e.target.dataset.act === 'pquery') { S.prodQuery = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(() => { const pos = e.target.selectionStart; render(); const i = document.querySelector('[data-act="pquery"]'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 250); } });
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });

function editWidgets() {
  let w = widgetPrefs();
  const d = document.createElement('dialog');
  const draw = () => { d.innerHTML = `<div class="col" style="gap:14px"><h2 class="h2">Настроить сводку</h2><span class="muted">Включите нужное и поменяйте порядок стрелками.</span><div class="col">${w.map((x, i) => `<div class="row" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><span class="grow" style="font-weight:700">${WIDGETS[x.k][0]}</span><button class="btn ghost sm" data-m="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Выше">↑</button><button class="btn ghost sm" data-m="${i}" data-d="1" ${i === w.length - 1 ? 'disabled' : ''} aria-label="Ниже">↓</button><button class="sw" role="switch" aria-checked="${x.on}" data-t="${i}" aria-label="${WIDGETS[x.k][0]}"></button></div>`).join('')}</div><div class="row" style="justify-content:flex-end;gap:10px"><button class="btn ghost" data-x="reset">Сбросить</button><button class="btn pri" data-x="ok">Готово</button></div></div>`; };
  draw(); document.body.appendChild(d); d.showModal();
  d.addEventListener('click', e => {
    const m = e.target.closest('[data-m]'), t = e.target.closest('[data-t]'), x = e.target.closest('[data-x]');
    if (m) { const i = +m.dataset.m, j = i + Number(m.dataset.d); [w[i], w[j]] = [w[j], w[i]]; draw(); }
    if (t) { w[+t.dataset.t].on = !w[+t.dataset.t].on; draw(); }
    if (x) { if (x.dataset.x === 'reset') localStorage.removeItem('hisob.widgets'); else localStorage.setItem('hisob.widgets', JSON.stringify(w)); d.close(); d.remove(); render(); }
  });
}

// boot
if (auth.token) loadAll(); else render();
