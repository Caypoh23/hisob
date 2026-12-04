import { api, auth, ApiError, LOCAL, cancelPending, setProgress, limits } from './api.js?v=4';
import * as C from './calc.js?v=4';
import { esc, fs, fp, plural, timeHM, dateDM, ico, orb, wordmark, thumb, delta, table, toast, ask } from './ui.js?v=4';
import { renderChat, bindChat, clearChat } from './chat.js?v=4';

const DAY = C.DAY;
export const S = {
  shops: [], shopSel: localStorage.getItem('hisob.shop') || 'all', cards: [], skus: [], skuMap: new Map(), idx: null, fin: [], orders: [], payments: [],
  all: { cards: [], fin: [], orders: [], payments: [] }, allSkus: [],
  err: {}, warn: {}, loading: false, loadedAt: null, page: 'home', ordersTab: 'new', ordersCache: {}, prodFilter: 'all', prodQuery: '', prodLimit: 100, finRange: 'mtd',
  sample: {}, diag: {}, checks: null, authFailed: false, loginErr: '', periods: null, stats30: new Map(), econ: new Map(), abc: new Map(),
};
const app = document.getElementById('app');
const theme = {
  get: () => { const v = localStorage.getItem('hisob.theme'); return v === 'light' || v === 'dark' ? v : 'dark'; },
  set(v) { localStorage.setItem('hisob.theme', v); document.documentElement.dataset.theme = v; },
};
theme.set(theme.get());

// Data is loaded once for all shops; the shop switcher filters it here without new requests to Uzum.
const allShopIds = () => S.shops.map(s => s.id);
const inShop = id => S.shopSel === 'all' || (id !== undefined && id !== null && String(id) === String(S.shopSel));
const shopOf = x => x.shopId ?? x._shopId ?? (x._sku && x._sku.shopId) ?? ((x.orderItems || []).map(i => i._sku && i._sku.shopId).find(v => v !== undefined && v !== null));
const byShop = list => { const out = (list || []).filter(x => inShop(shopOf(x))); out.truncated = list && list.truncated; return out; };
function applyShop() {
  S.cards = byShop(S.all.cards); S.fin = byShop(S.all.fin); S.orders = byShop(S.all.orders); S.payments = byShop(S.all.payments);
  S.skus = S.allSkus.filter(s => inShop(s.shopId)); S.skuMap = new Map(S.skus.map(s => [String(s.skuId), s]));
}
const shopLabel = () => S.shopSel === 'all' ? (S.shops.length > 1 ? `Все магазины (${S.shops.length})` : (S.shops[0] && S.shops[0].name) || '') : ((S.shops.find(s => String(s.id) === String(S.shopSel)) || {}).name || '');
const skuById = id => S.skuMap.get(String(id)) || S.allSkus.find(s => String(s.skuId) === String(id));
const statsOf = s => S.stats30.get(C.skuKey(s.skuId));

const ORDER_ERR = { 'seller-order-01': 'заказ не найден', 'seller-order-02': 'заказ уже не новый — его подтвердили или отменили', 'seller-order-03': 'срок подтверждения истёк' };
export function errText(e, write = false) {
  if (!(e instanceof ApiError)) return String((e && e.message) || e);
  if (e.daily) return `Дневной лимит запросов к Uzum для этого ключа исчерпан${limits.dayLimit ? ` (${limits.dayLimit} в день)` : ''}. Обновить данные получится завтра.`;
  if (e.status === -1) return 'Загрузка отменена';
  if (e.status === 0) return LOCAL ? 'Нет связи с сервером Hisob. Он запущен? (python3 server.py)' : 'Нет связи с сервером Hisob. Проверьте интернет и попробуйте ещё раз.';
  if (e.path === '/ai') return e.status === 429 ? 'Слишком много вопросов подряд — подождите пару минут.' : `помощник недоступен (${e.message})`;
  if (e.status === 401) return 'Uzum не принял ключ';
  if (e.status === 403) return write ? 'У ключа нет права на изменения. Включите его в кабинете Uzum → Настройки → Ключи API.' : 'Uzum не дал доступ: ключ не найден, выключен или не открывает этот магазин';
  if (e.status === 429) return 'Uzum просит подождать: слишком много запросов. Попробуйте через минуту.';
  if (ORDER_ERR[e.code]) return ORDER_ERR[e.code].charAt(0).toUpperCase() + ORDER_ERR[e.code].slice(1);
  return `Uzum ответил ошибкой ${e.message}`;
}
const LOGIN_ERR = 'Uzum не принял ключ. Проверьте, что скопировали его целиком: кабинет продавца → Настройки → Ключи API.';

// Copy of a record for «Данные из Uzum»: no buyer details, no Hisob's own fields.
const clean = o => o ? JSON.parse(JSON.stringify(o, (k, v) => (k.startsWith('_') || /deliveryInfo|customer|buyer|phone|address|recipient/i.test(k) ? undefined : v))) : null;
const attachOrder = o => { (o.orderItems || []).forEach(it => { it._sku = C.resolveSku(it, S.idx); }); return o; };
const sortOrders = list => list.sort((a, b) => (C.toMs(b.dateCreated) || 0) - (C.toMs(a.dateCreated) || 0));

// ---------------- data ----------------
let gen = 0; // a newer load (another shop, «Обновить», logout) makes older results stale
export async function loadAll() {
  const my = ++gen;
  cancelPending(); // requests still queued from an older load are dropped
  S.loading = true; S.err = {}; S.warn = {}; S.checks = null; S.authFailed = false; S.progress = 0; render();
  try {
    const shops = await api.shops();
    if (my !== gen) return;
    S.shops = shops.filter(s => s && s.id !== undefined && s.id !== null);
    if (!S.shops.length) throw new Error('У этого ключа нет магазинов. Проверьте доступы ключа в кабинете Uzum.');
    if (S.shopSel !== 'all' && !S.shops.some(s => String(s.id) === String(S.shopSel))) S.shopSel = 'all';
  } catch (e) {
    if (my !== gen) return;
    S.loading = false; S.shops = [];
    S.authFailed = e instanceof ApiError && (e.status === 401 || e.status === 403);
    S.err.shops = S.authFailed ? LOGIN_ERR : errText(e);
    if (S.authFailed) { S.loginErr = LOGIN_ERR; auth.token = ''; }
    render(); return;
  }
  const now = Date.now(), from = Math.min(C.monthStart(now, -1), C.startOfDay(now) - 31 * DAY);
  const base = limits.done;
  setProgress(done => { if (my !== gen) return; S.progress = done - base; const el = document.getElementById('loadProgress'); if (el) el.textContent = `Загружаем данные Uzum… ${S.progress} ${plural(S.progress, 'запрос', 'запроса', 'запросов')}`; });
  // /v1/shops lists every shop of the seller, but a key may open only some of them, and a request naming a
  // closed shop fails whole («Shop is not available»). Products are asked per shop, so they show which shops
  // the key opens; sales, orders and expenses are then asked for those shops only.
  const per = await Promise.all(S.shops.map(sh => api.products(sh.id).then(cards => ({ sh, cards }), e => ({ sh, e }))));
  if (my !== gen) return;
  const closed = per.filter(x => x.e && x.e instanceof ApiError && x.e.status === 403).map(x => x.sh);
  const failed = per.filter(x => x.e && !closed.includes(x.sh));
  const opened = per.filter(x => !x.e).map(x => x.sh);
  S.closedShops = closed;
  if (!opened.length) {
    S.loading = false; S.shops = [];
    S.err.shops = closed.length === per.length ? `Ключ не открывает ни один из ${per.length} магазинов. В кабинете Uzum → Настройки → Ключи API выберите магазины для этого ключа.` : errText(failed[0].e);
    render(); return;
  }
  S.shops = opened.concat(failed.map(x => x.sh));
  if (S.shopSel !== 'all' && !S.shops.some(s => String(s.id) === String(S.shopSel))) S.shopSel = 'all';
  if (failed.length) S.warn.products = `Товары не загрузились: ${failed.map(x => x.sh.name || x.sh.id).join(', ')} — ${errText(failed[0].e)}`;
  const ids = opened.map(s => s.id);
  const [fin, orders, pays] = await Promise.allSettled([api.finance(ids, from, now), api.fbsOrders(ids, 'CREATED'), api.expenses(ids, from, now)]);
  if (my !== gen) return;
  const val = (r, key) => { if (r.status === 'fulfilled') return r.value; S.err[key] = errText(r.reason); return []; };
  const cards = per.filter(x => !x.e).flatMap(x => x.cards); cards.truncated = per.some(x => x.cards && x.cards.truncated);
  S.all = { cards, fin: val(fin, 'finance'), orders: val(orders, 'orders'), payments: val(pays, 'expenses') };
  if (S.all.cards.truncated) S.warn.products = 'У одного из магазинов больше 5000 товаров — показаны первые 5000.';
  if (S.all.fin.truncated) S.warn.finance = 'Продаж за два месяца больше 20 000 строк — посчитаны первые 20 000.';
  S.allSkus = C.normSkus(S.all.cards); S.idx = C.skuIndex(S.allSkus);
  const matched = C.attachSkus(S.all.fin, S.idx);
  S.finIdx = C.finIndex(S.all.fin);
  const twice = S.all.payments.filter(p => C.logisticsTwice(p, S.finIdx));
  S.all.orders.forEach(attachOrder); sortOrders(S.all.orders);
  S.ordersCache = { new: S.all.orders };
  S.diag = { fin: S.all.fin.length, matched, finUnit: localStorage.getItem('hisob.finUnit'), expUnit: localStorage.getItem('hisob.expUnit'), payments: S.all.payments.length, skus: S.allSkus.length, requests: limits.done - base, twice: twice.length, twiceSum: twice.reduce((s, p) => s + Math.abs(C.num(p.paymentPrice) || 0), 0) };
  const sku0 = S.all.cards[0] && S.all.cards[0].skuList && S.all.cards[0].skuList[0];
  S.sample = { товар_sku: clean(sku0), строка_финансов: clean(S.all.fin[0]), заказ_fbs: clean(S.all.orders[0]), расход: clean(S.all.payments[0]) };
  S.loading = false; S.loadedAt = Date.now();
  applyShop(); derive(); render();
}

export function derive() {
  const now = Date.now();
  S.periods = C.periods(S.fin, S.payments, now, S.finIdx);
  S.stats30 = C.perSku(S.fin, now - 30 * DAY, now + 1);
  S.abc = C.abc(S.stats30);
  S.econ = new Map(S.skus.map(s => [s.skuId, C.unitEconomics(s, statsOf(s))]));
}

// ---------------- shell ----------------
const PAGES = [['home', 'home', 'Сводка'], ['orders', 'bag', 'Заказы'], ['products', 'box', 'Товары'], ['finance', 'chart', 'Финансы'], ['returns', 'undo', 'Возвраты']];
function shopSelect(style = '') {
  const all = S.shops.length > 1 ? `<option value="all" ${S.shopSel === 'all' ? 'selected' : ''}>Все магазины</option>` : '';
  return `<select data-act="shop" aria-label="Магазин" style="${style}">${all}${S.shops.map(s => `<option value="${esc(s.id)}" ${String(S.shopSel) === String(s.id) ? 'selected' : ''}>${esc(s.name || 'Магазин ' + s.id)}</option>`).join('')}</select>`;
}
function rail() {
  const items = PAGES.map(([k, i, t]) => `<a class="ritem" href="#${k}" ${S.page === k ? 'aria-current="page"' : ''} title="${t}">${ico(i, 20)}<span class="lbl">${t}</span>${k === 'orders' && S.orders.length ? `<span class="badge">${S.orders.length}</span>` : ''}</a>`).join('');
  return `<aside class="rail"><div class="brand" style="padding:0 10px">${wordmark()}</div>
<nav aria-label="Разделы">${items}<a class="ritem ai" href="#ai" ${S.page === 'ai' ? 'aria-current="page"' : ''} title="Помощник">${ico('bolt', 20)}<span class="lbl">Помощник</span></a>
<span class="sep"></span><a class="ritem" href="#settings" ${S.page === 'settings' ? 'aria-current="page"' : ''} title="Подключения">${ico('plug', 20)}<span class="lbl">Подключения</span></a></nav>
<div class="col rail-foot" style="margin-top:auto;gap:8px">
<label class="shopbtn"><span class="thumb" style="width:36px;height:36px;font-weight:800;font-size:13px">${esc((shopLabel() || '?').slice(0, 2).toUpperCase())}</span><span class="lbl grow">${shopSelect('width:100%;border:0;background:transparent;font-weight:700;font-size:14px;cursor:pointer')}</span></label>
<div class="row" style="gap:6px"><button class="ritem grow" data-act="theme" style="justify-content:center">${ico(theme.get() === 'dark' ? 'sun' : 'moon', 18)}<span class="lbl">${theme.get() === 'dark' ? 'Светлая' : 'Тёмная'}</span></button><button class="ritem" data-act="logout" title="Выйти" aria-label="Выйти">${ico('logout', 18)}</button></div></div></aside>`;
}

function head(title, sub, right = '') {
  return `<header class="phead"><div class="col" style="gap:6px;min-width:0"><h1>${title}</h1><span class="sub">${sub}</span></div><div class="row wrap" style="gap:10px">${right}
<a class="btn ghost askbtn" href="#ai" style="border:1px solid var(--ai-line)">${orb(28)}<span>Спросить помощника</span></a>
<button class="btn ghost" data-act="reload" title="Обновить данные" aria-label="Обновить данные">${ico('refresh', 18)}</button></div></header>`;
}
const updated = () => `${esc(shopLabel())}${S.loadedAt ? ' · данные Uzum на ' + timeHM(S.loadedAt) : ''}`;
const ERR_NAME = { products: 'Товары', finance: 'Финансы', orders: 'Заказы', expenses: 'Расходы' };
const errBanner = keys => keys.filter(k => S.err[k]).map(k => `<div class="banner"><b>${ERR_NAME[k]}:</b> ${esc(S.err[k])}</div>`).join('')
  + keys.filter(k => S.warn[k]).map(k => `<div class="banner" style="border-color:var(--line2);background:var(--s1)">${esc(S.warn[k])}</div>`).join('');

function note(text, actions = '') {
  return `<section class="note">${orb(36)}<span class="txt"><b class="ai">Помощник:</b> ${text}</span><span class="row wrap" style="gap:10px">${actions}</span></section>`;
}
const askBtn = q => `<a class="btn ghost sm" href="#ai" data-q="${esc(q)}">Спросить</a>`;
const dayWord = n => plural(n, 'день', 'дня', 'дней');

// ---------------- pages ----------------
function insight() {
  const neg = S.skus.map(s => ({ s, e: S.econ.get(s.skuId), st: statsOf(s) })).filter(x => x.e.unit !== null && x.e.unit < 0 && x.st && x.st.units > 0).sort((a, b) => a.e.unit - b.e.unit)[0];
  if (neg) return note(`«${esc(neg.s.title)}» продаётся в минус: ${fs(neg.e.unit)} сум с каждой продажи (продано ${fs(neg.st.units)} шт за 30 дней).`, `<button class="btn pri sm" data-act="price" data-sku="${esc(neg.s.skuId)}">Изменить цену</button>${askBtn(`Что делать с товаром «${neg.s.title}»? Он продаётся в минус.`)}`);
  const [, , mtd, , last] = S.periods;
  if (mtd.v.revenue && last.v.revenue && mtd.v.margin !== null && last.v.margin !== null && mtd.v.margin < last.v.margin - 1) return note(`маржа в этом месяце ${fp(mtd.v.margin)} — ниже, чем в прошлом (${fp(last.v.margin)}).`, askBtn('Почему упала маржа?'));
  const low = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e.days !== null && x.e.days <= 7).sort((a, b) => a.e.days - b.e.days)[0];
  if (low) { const d = Math.max(1, Math.round(low.e.days)); return note(`«${esc(low.s.title)}» закончится примерно через ${d} ${dayWord(d)}.`, askBtn('Что скоро закончится и сколько заказать?')); }
  if (!S.fin.length) return note('продаж за два месяца в Uzum нет — как только появятся, здесь будет прибыль.', askBtn('Что можно улучшить в магазине?'));
  return note('всё спокойно. Спросите, что улучшить в магазине.', askBtn('Что можно улучшить в магазине?'));
}

function periodsTable() {
  const P = S.periods, cols = [{ t: 'Показатель' }, ...P.map(p => ({ t: `<span class="col" style="align-items:flex-end;gap:2px"><span style="font-size:14px;font-weight:700;color:${p.key === 'today' ? 'var(--t1)' : 'var(--t2)'}">${p.name}</span><span>${p.sub}</span></span>`, r: 1 }))];
  const row = (label, f, opts = {}) => [`<span class="${opts.muted ? 't2' : ''}" style="font-weight:${opts.bold ? 700 : 500}">${label}</span>`, ...P.map(p => `<span class="${p.forecast ? 't2' : ''}" style="font-weight:${opts.bold ? 700 : 600}">${f(p.v)}</span>`)];
  const rows = [row('Заказы', v => fs(v.orderCount)), row('Выручка', v => fs(v.revenue), { bold: 1 }), row('Закупка', v => fs(-v.purchase), { muted: 1 }), row('Комиссия Uzum', v => fs(-v.commission), { muted: 1 }),
    row('Логистика', v => fs(-v.logistics), { muted: 1 }), row('Возвраты', v => fs(-v.returnsValue), { muted: 1 }), row('Расходы Uzum (хранение и др.)', v => fs(-v.expenses), { muted: 1 })];
  const total = ['<span class="gain" style="font-weight:800">Чистая прибыль</span>', ...P.map(p => `<span class="col" style="align-items:flex-end;gap:2px"><span class="${p.v.net < 0 ? 'apr' : 'gain'}" style="font-weight:800">${fs(p.v.net)}</span><span class="muted" style="font-size:13px;font-weight:600">маржа ${fp(p.v.revenue ? p.v.net / p.v.revenue * 100 : null)}</span></span>`)];
  const np = Math.round(P[4].v.noPurchaseUnits + P[2].v.noPurchaseUnits);
  return `<section class="card"><div class="chead"><h2>Сравнение периодов</h2><span class="muted">сум</span></div>${table(cols, rows, { total })}
<span class="foot">Сегодня — по ${timeHM(Date.now())} (время Ташкента). Прогноз — по темпу с начала месяца. Чистая прибыль = выплата Uzum − закупка − расходы Uzum.${np ? ` <b class="apr">У ${fs(np)} проданных единиц нет закупки — прибыль по ним завышена.</b> <a href="#products" data-filter="nopurchase">Указать закупку</a>` : ''}</span></section>`;
}

function chartCard() {
  const now = Date.now(), from = C.monthStart(now), days = C.daysInMonth(now);
  const d = C.daily(S.fin, from, days), max = Math.max(1, ...d.map(x => Math.abs(x.profit)));
  const today = C.dayOfMonth(now) - 1;
  const best = d.slice(0, today + 1).reduce((b, x, i) => (x.profit > 0 && (b < 0 || x.profit > d[b].profit) ? i : b), -1);
  const bars = d.map((x, i) => i > today ? '<span class="future"></span>'
    : `<span class="${i === best ? 'peak' : ''}" title="${dateDM(x.t)}: ${fs(x.profit)} сум" style="height:${Math.max(3, Math.round(Math.abs(x.profit) / max * 120))}px;${x.profit < 0 ? 'background:var(--apr)' : ''}"></span>`).join('');
  const mtd = S.periods[2].v, last = S.periods[4].v, fc = S.periods[3].v;
  return `<section class="card"><div class="chead"><span class="col" style="gap:4px"><span class="muted" style="font-weight:600">Чистая прибыль · ${S.periods[2].name.toLowerCase()}</span><span class="row" style="gap:12px"><span style="font-size:40px;font-weight:800;letter-spacing:-0.03em" class="num ${mtd.net < 0 ? 'apr' : ''}">${fs(mtd.net)}</span><span class="muted">сум</span></span></span>
<span class="col" style="align-items:flex-end;gap:4px"><span class="muted" style="font-size:13px">Прогноз на месяц</span><b class="num" style="font-size:20px">${fs(fc.net)}</b>${last.net ? delta((fc.net - last.net) / Math.abs(last.net) * 100) + '<span class="muted" style="font-size:12px">к прошлому месяцу</span>' : ''}</span></div>
<div class="bars" role="img" aria-label="Прибыль по дням">${bars}</div><div class="row muted" style="justify-content:space-between;font-size:12px"><span>1</span><span>${Math.round(days / 2)}</span><span>${days}</span></div></section>`;
}

function todoCard() {
  const items = [];
  if (S.orders.length) {
    const t = Math.min(...S.orders.map(o => C.toMs(o.acceptUntil) || Infinity));
    const left = Number.isFinite(t) ? Math.round((t - Date.now()) / 60000) : null;
    items.push([ico('clock', 20, 'var(--apr)'), `${S.orders.length} ${plural(S.orders.length, 'заказ ждёт', 'заказа ждут', 'заказов ждут')} подтверждения`, left !== null ? (left > 0 ? `первый сгорит через ${left >= 60 ? Math.floor(left / 60) + ' ч ' : ''}${left % 60} мин` : 'срок подтверждения прошёл') : '', '#orders']);
  }
  const low = S.skus.map(s => ({ s, e: S.econ.get(s.skuId) })).filter(x => x.e.days !== null && x.e.days <= 7).sort((a, b) => a.e.days - b.e.days);
  if (low.length) items.push([ico('box', 20, 'var(--gain)'), `${low.length} ${plural(low.length, 'товар скоро закончится', 'товара скоро закончатся', 'товаров скоро закончатся')}`, low.slice(0, 2).map(x => `${esc(x.s.title)} — ${Math.max(0, Math.round(x.e.days))} дн.`).join(', '), '#products', 'low']);
  const neg = S.skus.filter(s => { const e = S.econ.get(s.skuId); return e.unit !== null && e.unit < 0; });
  if (neg.length) items.push([ico('down', 20, 'var(--apr)'), `${neg.length} ${plural(neg.length, 'товар продаётся', 'товара продаются', 'товаров продаются')} в минус`, neg.slice(0, 2).map(s => esc(s.title)).join(', '), '#products', 'neg']);
  const np = S.skus.filter(s => C.purchaseOf(s, null) === null);
  if (np.length) items.push([ico('tag', 20, 'var(--ai)'), `Нет закупки у ${np.length} ${plural(np.length, 'товара', 'товаров', 'товаров')}`, 'без неё прибыль не посчитать', '#products', 'nopurchase']);
  const def = S.skus.filter(s => s.defected + s.missing > 0);
  if (def.length) items.push([ico('info', 20, 'var(--apr)'), `Брак или недостача у ${def.length} ${plural(def.length, 'товара', 'товаров', 'товаров')}`, 'по данным склада Uzum', '#returns']);
  const body = items.length ? items.map(([i, t, s, h, f], k) => `<a href="${h}" ${f ? `data-filter="${f}"` : ''} class="row" style="gap:14px;padding:14px 0;text-decoration:none;${k ? 'border-top:1px solid var(--line)' : ''}"><span class="thumb" style="width:42px;height:42px;border-radius:14px">${i}</span><span class="col grow" style="gap:2px"><b>${t}</b><span class="muted ellipsis" style="font-size:14px">${s}</span></span>${ico('chev', 16, 'var(--t3)')}</a>`).join('') : '<div class="empty">Всё сделано</div>';
  return `<section class="card"><h2>Нужно сделать</h2><div class="col">${body}</div></section>`;
}

function topCard() {
  const rows = [...S.stats30.values()].filter(r => r.units > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  if (!rows.length) return `<section class="card"><h2>Лучшие товары · 30 дней</h2><div class="empty">Продаж за 30 дней нет</div></section>`;
  const t = rows.map(r => { const s = r.sku; return [`<span class="pname">${thumb(s && s.image)}<span class="col" style="min-width:0"><b class="ellipsis">${esc(s ? s.title : r.title)}</b><span class="muted" style="font-size:13px">${esc(s ? s.variant || s.code : r.variant)}</span></span></span>`, fs(r.units), fs(r.revenue), `<span class="${r.profit < 0 ? 'apr' : 'gain'}" style="font-weight:700">${fs(r.profit)}</span>`, `<span class="${r.profit < 0 ? 'apr' : ''}">${fp(r.revenue ? r.profit / r.revenue * 100 : null, 0)}</span>`, S.abc.get(r.key) || '']; });
  return `<section class="card"><div class="chead"><h2>Лучшие товары · 30 дней</h2><a href="#products" class="btn ghost sm" data-filter="all">Все товары</a></div>${table([{ t: 'Товар' }, { t: 'Продано', r: 1 }, { t: 'Выручка, сум', r: 1 }, { t: 'Прибыль, сум', r: 1 }, { t: 'Маржа', r: 1 }, { t: 'ABC', r: 1 }], t, { hl: i => rows[i].profit < 0 })}</section>`;
}

const WIDGETS = { tip: ['Совет помощника', insight], periods: ['Сравнение периодов', periodsTable], chart: ['Прибыль по дням', chartCard], todo: ['Нужно сделать', todoCard], top: ['Лучшие товары', topCard] };
function widgetPrefs() {
  let w = null;
  try { w = JSON.parse(localStorage.getItem('hisob.widgets')); } catch { /* reset below */ }
  if (!Array.isArray(w)) return Object.keys(WIDGETS).map(k => ({ k, on: true }));
  w = w.filter((x, i, a) => x && WIDGETS[x.k] && a.findIndex(y => y && y.k === x.k) === i).map(x => ({ k: x.k, on: x.on !== false }));
  Object.keys(WIDGETS).forEach(k => { if (!w.some(x => x.k === k)) w.push({ k, on: true }); });
  return w;
}

function pageHome() {
  const w = widgetPrefs().filter(x => x.on).map(x => x.k);
  const pair = w.includes('chart') && w.includes('todo') ? `<div class="grid2">${chartCard()}${todoCard()}</div>` : null;
  const html = []; let pairDone = false;
  for (const k of w) {
    if ((k === 'chart' || k === 'todo') && pair) { if (!pairDone) { html.push(pair); pairDone = true; } continue; }
    html.push(WIDGETS[k][1]());
  }
  if (!html.length) html.push('<div class="empty">Все блоки скрыты. Нажмите «Настроить», чтобы вернуть нужные.</div>');
  if (S.closedShops && S.closedShops.length) html.unshift(`<div class="banner" style="border-color:var(--line2);background:var(--s1)">Ключ открывает ${S.shops.length} ${plural(S.shops.length, 'магазин', 'магазина', 'магазинов')} из ${S.shops.length + S.closedShops.length} — здесь только ${S.shops.length === 1 ? 'он' : 'они'}. <a href="#settings">Подробнее</a></div>`);
  return `${head('Сводка', updated(), `<button class="btn ghost" data-act="widgets">${ico('grid', 18)}Настроить</button>`)}${errBanner(['finance', 'products', 'orders', 'expenses'])}${html.join('')}`;
}

// Order tabs. A tab can join several Uzum statuses; history tabs look back 30 days.
const OTABS = [['new', 'Новые', ['CREATED']], ['packing', 'Сборка', ['PACKING']], ['pending', 'Ждут отгрузки', ['PENDING_DELIVERY']], ['delivering', 'В пути', ['DELIVERING']],
  ['delivered', 'Доставлены', ['DELIVERED', 'ACCEPTED_AT_DP', 'DELIVERED_TO_CUSTOMER_DELIVERY_POINT']], ['completed', 'Выполнены', ['COMPLETED'], 30],
  ['canceled', 'Отмены', ['PENDING_CANCELLATION', 'CANCELED'], 30], ['returned', 'Возвраты', ['RETURNED'], 30]];
async function loadOrders(key) {
  const tab = OTABS.find(t => t[0] === key);
  if (!tab || S.ordersCache[key] !== undefined) return;
  S.ordersCache[key] = null;
  const my = gen;
  try {
    const list = await api.fbsOrders(allShopIds(), tab[2], tab[3]);
    if (my !== gen) return;
    S.ordersCache[key] = sortOrders(list.map(attachOrder));
  } catch (e) {
    if (my !== gen) return;
    S.ordersCache[key] = { error: errText(e) };
  }
  if (S.page === 'orders' && S.ordersTab === key) render();
}
const minutes = left => (left >= 60 ? Math.floor(left / 60) + ' ч ' : '') + (left % 60) + ' мин';
function pageOrders() {
  const key = S.ordersTab, tab = OTABS.find(t => t[0] === key) || OTABS[0], raw = S.ordersCache[key];
  const list = Array.isArray(raw) ? (key === 'new' ? S.orders : byShop(raw)) : raw;
  const seg = `<div class="seg" role="group" aria-label="Статус">${OTABS.map(([k, t]) => `<button data-act="otab" data-v="${k}" aria-pressed="${key === k}">${t}${k === 'new' && S.orders.length ? ' · ' + S.orders.length : ''}</button>`).join('')}</div>`;
  let body;
  if (list === undefined || list === null) {
    if (list === undefined) queueMicrotask(() => loadOrders(key));
    body = `<div class="empty"><span class="spin" style="display:inline-block"></span></div>`;
  } else if (list.error) body = `<div class="banner">${esc(list.error)}</div><div class="row"><button class="btn ghost" data-act="oretry">Повторить</button></div>`;
  else if (!list.length) body = `<div class="empty">${tab[3] ? `Заказов за ${tab[3]} дней нет` : 'Заказов нет'}</div>`;
  else {
    const now = Date.now();
    const rows = list.map(o => {
      const items = (o.orderItems || []).map(it => { const s = it._sku; return `<span class="pname">${thumb(s && s.image, 36)}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:340px">${esc(it.productTitle || (s && s.title) || it.skuTitle || it.title || 'Товар')}</b><span class="muted" style="font-size:13px">${esc([it.skuCharValue || (s && s.variant) || it.skuTitle || '', (C.num(it.amount) || 1) + ' шт'].filter(Boolean).join(' · '))}</span></span></span>`; }).join('<span style="height:8px;display:block"></span>');
      const created = C.toMs(o.dateCreated), au = C.toMs(o.acceptUntil), du = C.toMs(o.deliverUntil);
      let when;
      if (key === 'new' && au) { const left = Math.round((au - now) / 60000); when = `<span class="${left < 60 ? 'apr' : ''}" style="font-weight:700">${left <= 0 ? 'срок вышел' : minutes(left)}</span>`; }
      else if ((key === 'packing' || key === 'pending') && du) when = `<span class="${du - now < 3 * 3600000 ? 'apr' : ''}" style="font-weight:700">${dateDM(du)}, ${timeHM(du)}</span>`;
      else when = `<span class="muted">${created ? dateDM(created) + ', ' + timeHM(created) : '—'}</span>`;
      const sum = C.num(o.price) ?? (o.orderItems || []).reduce((s, it) => s + (C.num(it.sellerPrice) ?? C.num(it.price) ?? 0) * (C.num(it.amount) || 1), 0);
      return [`<b class="num">№ ${esc(o.id)}</b>`, items || '<span class="muted">—</span>', fs(sum), `<span class="pill idle">${esc(o.scheme || 'FBS')}</span>`, when, key === 'new' ? `<button class="btn pri sm" data-act="confirm" data-id="${esc(o.id)}">${ico('check', 16)}Подтвердить</button>` : ''];
    });
    const whenTitle = key === 'new' ? 'Осталось' : key === 'packing' || key === 'pending' ? 'Сдать до' : 'Создан';
    body = table([{ t: 'Заказ' }, { t: 'Товары' }, { t: 'Сумма, сум', r: 1 }, { t: 'Схема' }, { t: whenTitle, r: 1 }, { t: '', r: 1 }], rows)
      + (list.truncated ? '<span class="foot">Показаны первые 1000 заказов.</span>' : '');
  }
  const all = key === 'new' && Array.isArray(list) && list.length > 1 ? `<button class="btn pri" data-act="confirmAll">${ico('check', 18)}Подтвердить все ${list.length}</button>` : '';
  return `${head('Заказы', 'FBS и DBS · ' + updated(), all)}${errBanner(['orders'])}${key === 'new' && Array.isArray(list) && list.length ? note('каждый новый заказ нужно подтвердить до срока, иначе Uzum его отменит. Подтверждение уходит в Uzum сразу.') : ''}
<section class="card"><div class="chead">${seg}</div>${body}</section>`;
}

const PFILTERS = { all: () => true, neg: x => x.e.unit !== null && x.e.unit < 0, low: x => x.e.days !== null && x.e.days <= 14, nopurchase: x => x.e.purchase === null };
function pageProducts() {
  const q = S.prodQuery.trim().toLowerCase();
  const base = S.skus.map(s => ({ s, e: S.econ.get(s.skuId), st: statsOf(s) }));
  let list = q ? base.filter(x => [x.s.title, x.s.variant, x.s.code, x.s.barcode, x.s.article, String(x.s.skuId)].join(' ').toLowerCase().includes(q)) : base;
  list = list.filter(PFILTERS[S.prodFilter] || PFILTERS.all).sort((a, b) => ((b.st && b.st.revenue) || 0) - ((a.st && a.st.revenue) || 0) || a.s.title.localeCompare(b.s.title, 'ru'));
  const counts = Object.fromEntries(Object.entries(PFILTERS).map(([k, f]) => [k, base.filter(f).length]));
  const seg = `<div class="seg" role="group" aria-label="Фильтр">${[['all', 'Все'], ['neg', 'В минусе'], ['low', 'Кончаются'], ['nopurchase', 'Без закупки']].map(([k, t]) => `<button data-act="pfilter" data-v="${k}" aria-pressed="${S.prodFilter === k}">${t} · ${counts[k]}</button>`).join('')}</div>`;
  const shown = list.slice(0, S.prodLimit);
  const rows = shown.map(({ s, e, st }) => [
    `<span class="pname">${thumb(s.image)}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:210px" title="${esc(s.title)}">${esc(s.title)}</b><span class="muted" style="font-size:13px">${esc(s.variant ? s.variant + ' · ' : '')}${esc(s.code)}${s.blocked ? ' · <span class="apr">заблокирован</span>' : ''}</span></span></span>`,
    fs(s.price),
    `<button class="btn ghost sm" data-act="purchase" data-sku="${esc(s.skuId)}" style="min-width:96px;justify-content:flex-end">${e.purchase === null ? '<span class="apr">указать</span>' : fs(e.purchase)}</button>`,
    fs(e.comm), e.logi === null ? '<span class="muted">—</span>' : fs(e.logi),
    e.unit === null ? '<span class="muted">—</span>' : `<b class="${e.unit < 0 ? 'apr' : 'gain'}">${e.unit > 0 ? '+' : ''}${fs(e.unit)}</b>`,
    e.margin === null ? '—' : `<span class="${e.margin < 0 ? 'apr' : ''}">${fp(e.margin, 0)}</span>`,
    fs(st ? st.units : 0), fs(e.stock),
    e.days === null ? '<span class="muted">—</span>' : `<span class="${e.days <= 7 ? 'apr' : ''}" style="font-weight:700">${Math.round(e.days)} дн.</span>`,
    S.abc.get(C.skuKey(s.skuId)) || '<span class="muted">—</span>',
    `<button class="btn ghost sm" data-act="price" data-sku="${esc(s.skuId)}">Цена</button>`]);
  const more = list.length > shown.length ? `<div class="row" style="justify-content:center"><button class="btn ghost" data-act="pmore">Показать ещё ${Math.min(200, list.length - shown.length)} из ${list.length - shown.length}</button></div>` : '';
  const body = S.skus.length ? (rows.length ? table([{ t: 'Товар' }, { t: 'Цена', r: 1 }, { t: 'Закупка', r: 1 }, { t: 'Комиссия', r: 1 }, { t: 'Логистика', r: 1 }, { t: 'С продажи', r: 1 }, { t: 'Маржа', r: 1 }, { t: 'Продано 30 дн', r: 1 }, { t: 'Остаток', r: 1 }, { t: 'Хватит', r: 1 }, { t: 'ABC', r: 1 }, { t: '', r: 1 }], rows, { hl: i => shown[i].e.unit !== null && shown[i].e.unit < 0, cls: 'wide' }) + more : '<div class="empty">Ничего не нашли</div>') : '<div class="empty">Товаров нет</div>';
  return `${head('Товары', `${S.skus.length} SKU · ${updated()}`)}${errBanner(['products'])}
<section class="card"><div class="chead">${seg}<label class="search">${ico('search', 18, 'var(--t3)')}<input data-act="pquery" value="${esc(S.prodQuery)}" placeholder="Название, артикул или штрихкод" aria-label="Поиск товара"></label></div>${body}
<span class="foot">«С продажи» = цена − закупка − комиссия − логистика (средние за 30 дней по данным Uzum). «Хватит» = остаток FBO + FBS ÷ продажи в день.</span></section>`;
}

function finRange() {
  const now = Date.now();
  return { mtd: [C.monthStart(now), now + 1], last: [C.monthStart(now, -1), C.monthStart(now)], d30: [C.startOfDay(now) - 29 * DAY, now + 1], d7: [C.startOfDay(now) - 6 * DAY, now + 1] }[S.finRange] || [C.monthStart(now), now + 1];
}
function pageFinance() {
  const [from, to] = finRange();
  const a = C.aggregate(S.fin, from, to), exps = C.expenseRows(S.payments, from, to, S.finIdx), exp = exps.reduce((s, r) => s + r.cost, 0), net = a.payout - a.purchase - exp;
  const bySource = Object.entries(exps.reduce((m, r) => { m[r.source || 'Прочее'] = (m[r.source || 'Прочее'] || 0) + r.cost; return m; }, {})).sort((x, y) => y[1] - x[1]);
  const seg = `<div class="seg" role="group" aria-label="Период">${[['mtd', 'Этот месяц'], ['last', 'Прошлый месяц'], ['d30', '30 дней'], ['d7', '7 дней']].map(([k, t]) => `<button data-act="frange" data-v="${k}" aria-pressed="${S.finRange === k}">${t}</button>`).join('')}</div>`;
  const kept = a.revenue - a.payout;
  const lines = [['Выручка', a.revenue, 'var(--cost)', 1], ['Удержал Uzum', -kept, 'var(--apr)'], ['в т.ч. комиссия', -a.commission, null, 0, 1], ['в т.ч. логистика', -a.logistics, null, 0, 1], ['в т.ч. возвраты', -a.returnsValue, null, 0, 1], ['Выплата от Uzum', a.payout, 'var(--cost)', 1], ['Закупка', -a.purchase, 'var(--apr)'], ['Расходы Uzum (хранение и др.)', -exp, 'var(--apr)'], ['Чистая прибыль', net, 'var(--gain)', 1]];
  const rows = lines.map(([n, v, c, b, sub]) => [`<span style="font-weight:${b ? 800 : 500};${sub ? 'color:var(--t3);padding-left:14px' : ''};${n === 'Чистая прибыль' ? 'color:var(--gain)' : ''}">${n}</span>`, `<b class="${n === 'Чистая прибыль' ? (v < 0 ? 'apr' : 'gain') : ''}" style="font-weight:${b ? 800 : 600}">${fs(v)}</b>`, sub ? '' : `<span class="row" style="gap:10px;justify-content:flex-end"><span class="hbar" style="width:180px"><i style="width:${a.revenue ? Math.min(100, Math.abs(v) / a.revenue * 100) : 0}%;background:${v < 0 && n === 'Чистая прибыль' ? 'var(--apr)' : c}"></i></span><span class="muted" style="width:52px;text-align:right">${fp(a.revenue ? Math.abs(v) / a.revenue * 100 : null, 1)}</span></span>`]);
  const start = C.startOfDay(from), days = Math.max(1, Math.min(62, Math.ceil((Math.min(to, Date.now() + 1) - start) / DAY)));
  const d = C.daily(S.fin, start, days), max = Math.max(1, ...d.map(x => Math.abs(x.profit)));
  const bars = d.map(x => `<span title="${dateDM(x.t)}: ${fs(x.profit)} сум" style="height:${Math.max(3, Math.round(Math.abs(x.profit) / max * 120))}px;background:${x.profit < 0 ? 'var(--apr)' : 'var(--bar)'}"></span>`).join('');
  const prow = exps.slice(0, 100).map(p => [dateDM(p.t), esc(p.name), `<span class="muted">${esc(p.source)}</span>`, p.cost < 0 ? `<span class="gain">+${fs(-p.cost)}</span>` : fs(-p.cost)]);
  return `${head('Финансы', updated(), seg)}${errBanner(['finance', 'expenses'])}
<div class="kpis">${[['Выручка', fs(a.revenue)], ['Чистая прибыль', `<span class="${net < 0 ? 'apr' : 'gain'}">${fs(net)}</span>`], ['Маржа', fp(a.revenue ? net / a.revenue * 100 : null)], ['Заказы', fs(a.orderCount)]].map(([l, v]) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span></div>`).join('')}</div>
<section class="card"><div class="chead"><h2>Отчёт о прибыли</h2><span class="muted">сум · доля от выручки</span></div>${table([{ t: 'Статья' }, { t: 'Сумма', r: 1 }, { t: 'Доля выручки', r: 1 }], rows)}
<span class="foot">«Удержал Uzum» = выручка − выплата продавцу по данным Uzum (комиссия, логистика, возвраты и прочее).${a.noPurchaseUnits ? ` <b class="apr">У ${fs(a.noPurchaseUnits)} единиц нет закупки.</b> <a href="#products" data-filter="nopurchase">Указать</a>` : ''}</span></section>
<section class="card"><div class="chead"><h2>Прибыль по дням</h2><span class="muted">${dateDM(start)} — ${dateDM(start + (days - 1) * DAY)}</span></div><div class="bars" role="img" aria-label="Прибыль по дням">${bars}</div></section>
<section class="card"><div class="chead"><h2>Расходы Uzum</h2><b class="num">${fs(-exp)} сум</b></div>${bySource.length > 1 ? `<div class="row wrap" style="gap:8px">${bySource.map(([k, v]) => `<span class="pill idle">${esc(k)} · ${fs(-v)}</span>`).join('')}</div>` : ''}${prow.length ? table([{ t: 'Дата' }, { t: 'Что' }, { t: 'Источник' }, { t: 'Сумма, сум', r: 1 }], prow) + (exps.length > 100 ? `<span class="foot">Показаны последние 100 из ${exps.length}.</span>` : '') : '<div class="empty">Расходов за период нет</div>'}
<span class="foot">Логистика проданных заказов здесь не повторяется: Uzum уже вычел её из выплаты. Остаётся логистика возвратов и отмен.</span></section>`;
}

function pageReturns() {
  const now = Date.now(), st = C.perSku(S.fin, now - 30 * DAY, now + 1), all = [...st.values()];
  const share = r => (r.units + r.returns) ? r.returns / (r.units + r.returns) : null;
  const rows = all.filter(r => r.returns > 0 || r.cancels > 0).sort((a, b) => b.returns - a.returns || b.cancels - a.cancels);
  const units = all.reduce((s, r) => s + r.units, 0), rets = all.reduce((s, r) => s + r.returns, 0), cancels = all.reduce((s, r) => s + r.cancels, 0);
  const retVal = all.reduce((s, r) => s + r.returnsValue, 0);
  const merge = key => { const m = {}; all.forEach(r => Object.entries(r[key]).forEach(([c, n]) => { m[c] = (m[c] || 0) + n; })); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const ce = merge('causes'), cc = merge('cancelCauses'), cp = C.pctRound(ce.map(x => x[1])), ccp = C.pctRound(cc.map(x => x[1]));
  const def = S.skus.filter(s => s.defected + s.missing > 0);
  const t1 = rows.length ? table([{ t: 'Товар' }, { t: 'Продано', r: 1 }, { t: 'Возвраты', r: 1 }, { t: 'Доля возвратов', r: 1 }, { t: 'Отмены', r: 1 }, { t: 'Главная причина' }], rows.map(r => { const s = r.sku; const top = Object.entries({ ...r.cancelCauses, ...r.causes }).sort((a, b) => b[1] - a[1])[0]; const p = share(r); return [`<span class="pname">${thumb(s && s.image)}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:300px">${esc(s ? s.title : r.title)}</b><span class="muted" style="font-size:13px">${esc(s ? s.variant || s.code : r.variant)}</span></span></span>`, fs(r.units), fs(r.returns), p === null || !r.returns ? '—' : `<b class="${p > 0.05 ? 'apr' : ''}">${fp(p * 100)}</b>`, fs(r.cancels), top ? esc(top[0]) : '<span class="muted">не указана</span>']; }), { hl: i => (share(rows[i]) ?? 0) > 0.05 }) : '<div class="empty">Возвратов и отмен за 30 дней нет</div>';
  const causeList = (list, pct) => `<div class="col" style="gap:12px">${list.map(([c, n], i) => `<div class="row" style="gap:12px"><span style="flex:0 1 240px;min-width:0" class="ellipsis" title="${esc(c)}">${esc(c)}</span><span class="hbar grow"><i style="width:${pct[i]}%"></i></span><b class="num" style="width:40px;text-align:right">${fs(n)}</b><span class="muted" style="width:44px;text-align:right">${pct[i]}%</span></div>`).join('')}</div>`;
  const t2 = def.length ? table([{ t: 'Товар' }, { t: 'Брак', r: 1 }, { t: 'Недостача', r: 1 }, { t: 'Закупка, сум', r: 1 }, { t: 'Потеряно, сум', r: 1 }], def.map(s => { const p = C.purchaseOf(s, null); return [`<span class="pname">${thumb(s.image)}<b class="ellipsis" style="max-width:300px">${esc(s.title)}</b></span>`, fs(s.defected), fs(s.missing), fs(p), p === null ? '—' : `<b class="apr">${fs(-(s.defected + s.missing) * p)}</b>`]; })) : '<div class="empty">Брака и недостачи нет</div>';
  return `${head('Возвраты и потери', '30 дней · ' + updated())}${errBanner(['finance', 'products'])}
<div class="kpis">${[['Возвраты после получения', `${fs(rets)} шт`, units + rets ? fp(rets / (units + rets) * 100) + ' выданных' : ''], ['Отмены до получения', `${fs(cancels)} шт`, 'покупатель не забрал или отменил'], ['Стоимость возвратов', fs(retVal), 'сум по цене продажи'], ['Брак и недостача', `${fs(def.reduce((s, x) => s + x.defected + x.missing, 0))} шт`, 'на складе Uzum']].map(([l, v, s]) => `<div class="kpi"><span class="l">${l}</span><span class="v" style="font-size:24px">${v}</span><span class="muted" style="font-size:14px">${s}</span></div>`).join('')}</div>
<section class="card"><h2>Возвраты и отмены по товарам</h2>${t1}</section>
${ce.length ? `<section class="card"><h2>Почему возвращают</h2>${causeList(ce, cp)}</section>` : ''}
${cc.length ? `<section class="card"><h2>Почему отменяют до получения</h2>${causeList(cc, ccp)}</section>` : ''}
<section class="card"><h2>Брак и недостача на складе Uzum</h2>${t2}</section>`;
}

function pageSettings() {
  const checks = S.checks || [];
  const np = S.skus.filter(s => C.purchaseOf(s, null) === null).length, fromUzum = S.skus.filter(s => s.purchaseUzum || s.purchaseSales).length, own = Object.keys(C.purchaseOverrides.all()).length;
  const dg = S.diag || {}, unit = u => u === 'ms' ? 'миллисекунды' : u === 's' ? 'секунды' : 'ещё не определены';
  const matchPct = dg.fin ? Math.round(dg.matched / dg.fin * 100) : null;
  return `${head('Подключения', updated())}
<section class="card"><div class="chead"><h2>Ключ Uzum Seller API</h2><span class="row wrap" style="gap:10px"><span class="pill ${S.shops.length ? 'ok' : 'bad'}">${S.shops.length ? 'Подключено' : 'Нет доступа'}</span><button class="btn ghost sm" data-act="check">Проверить</button><button class="btn ghost sm" data-act="logout">Сменить ключ</button></span></div>
<span class="muted">Ключ хранится только в этом браузере: ${esc(auth.token.slice(0, 4))}…${esc(auth.token.slice(-4))}</span>
${checks.length ? table([{ t: 'Что проверили' }, { t: 'Ответ Uzum' }, { t: 'Для чего' }], checks.map(c => [`<b>${c.name}</b>`, `<span class="pill ${c.ok === null ? 'idle' : c.ok ? 'ok' : 'bad'}">${c.ok === null ? 'проверяем…' : c.ok ? 'Работает' : esc(c.err)}</span>`, `<span class="t2">${c.why}</span>`])) : ''}
${S.closedShops && S.closedShops.length ? `<div class="banner" style="border-color:var(--line2);background:var(--s2)">Ключ открывает ${S.shops.length} ${plural(S.shops.length, 'магазин', 'магазина', 'магазинов')} из ${S.shops.length + S.closedShops.length}. Закрыты: ${esc(S.closedShops.map(s => s.name || s.id).join(', '))}. Чтобы видеть их в Hisob, в кабинете Uzum → Настройки → Ключи API откройте ключу эти магазины или создайте ключ для них.</div>` : ''}
<span class="foot">Право менять цены и подтверждать заказы проверится при первом действии — Hisob ничего не меняет без вашего «да».</span></section>
<section class="card"><div class="chead"><h2>Магазин и вид</h2></div>
<div class="row wrap" style="gap:12px"><label class="col grow" style="gap:6px;min-width:220px"><span class="muted" style="font-size:13px">Магазин</span>${shopSelect('height:44px;border-radius:14px;border:1px solid var(--line2);background:var(--s1);padding:0 12px;font-weight:600')}</label>
<span class="col" style="gap:6px"><span class="muted" style="font-size:13px">Тема</span><span class="seg"><button data-act="themeset" data-v="dark" aria-pressed="${theme.get() === 'dark'}">Тёмная</button><button data-act="themeset" data-v="light" aria-pressed="${theme.get() === 'light'}">Светлая</button></span></span></div></section>
<section class="card"><div class="chead"><h2>Закупочные цены</h2><span class="muted">без них не посчитать прибыль</span></div>
<div class="col">${[['Из Uzum (карточка или последняя продажа)', `указана у ${fromUzum} SKU из ${S.skus.length}`], ['Свои цены в Hisob', `${own} SKU (из Excel или вручную)`], ['Нет закупки', `${np} SKU`]].map(([a, b], i) => `<div class="row" style="padding:12px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><b class="grow">${a}</b><span class="${i === 2 && np ? 'apr' : 't2'}" style="font-weight:600">${b}</span></div>`).join('')}</div>
<div class="row wrap" style="gap:10px"><label class="btn pri">${ico('upload', 18)}Загрузить Excel или CSV<input type="file" accept=".xlsx,.xls,.csv" data-act="import" hidden></label><a class="btn ghost" href="#products" data-filter="nopurchase">Указать вручную</a></div>
<span class="foot">Файл: колонка с артикулом (или штрихкодом, или SKU ID) и колонка с закупкой. Hisob сам найдёт колонки и сопоставит товары.</span>
<div id="importResult">${S.importMsg || ''}</div></section>
<section class="card"><div class="chead"><h2>Данные из Uzum</h2><span class="muted">для проверки расчётов</span></div>
<div class="col">${[['Строк продаж за 2 месяца (все магазины)', fs(dg.fin || 0)], ['Сопоставлено с товарами', dg.fin ? `${fs(dg.matched)} (${matchPct}%)` : '—'], ['Даты продаж в запросе', unit(dg.finUnit)], ['Записей о расходах', fs(dg.payments || 0)],
  ['Логистика продаж, не включённая в расходы (уже в выплате)', dg.twice ? `${fs(dg.twice)} платежей · ${fs(dg.twiceSum)} сум` : '—'], ['Запросов к Uzum при загрузке', fs(dg.requests || 0)], ['Лимит Uzum', limits.rate ? `${limits.rate} в секунду${limits.dayLimit ? `, ${fs(limits.dayLimit)} в день` : ''}${limits.dayLeft !== null ? `, осталось сегодня ${fs(limits.dayLeft)}` : ''}` : 'Uzum не сообщил']].map(([a, b], i) => `<div class="row" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><span class="grow t2">${a}</span><b class="${a.startsWith('Сопоставлено') && matchPct !== null && matchPct < 90 ? 'apr' : ''}">${b}</b></div>`).join('')}</div>
<details><summary style="cursor:pointer;font-weight:700">Показать первые записи</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:420px;overflow:auto;background:var(--s2);padding:14px;border-radius:14px">${esc(JSON.stringify(S.sample, null, 2))}</pre></details>
<span class="foot">Без ключа и данных покупателей. Если цифры не сходятся с кабинетом Uzum — пришлите этот блок разработчику.</span></section>`;
}

// ---------------- render ----------------
function loginView(err = '') {
  return `<div class="login"><div class="box">${wordmark()}<h1 style="margin:8px 0 0;font-size:34px;line-height:1.15;font-weight:800;letter-spacing:-0.02em">Чистая прибыль<br>вашего магазина на Uzum</h1>
<p class="t2" style="margin:0;font-size:16px">Вставьте API-ключ из кабинета продавца Uzum: <b>Настройки → Ключи API</b>. Пароль не нужен.</p>
<form class="col" style="gap:12px" data-act="login"><input class="input" name="token" type="password" autocomplete="off" spellcheck="false" placeholder="API-ключ Uzum" required aria-label="API-ключ Uzum">
<button class="btn pri" style="min-height:52px" type="submit">Войти</button></form>
${err ? `<div class="banner" role="alert">${esc(err)}</div>` : ''}<span class="muted" style="font-size:13px">Ключ хранится только в вашем браузере. Hisob работает через официальный API Uzum и ничего не меняет без вашего «да». Hisob не связан с Uzum Market.</span></div></div>`;
}
function errorView(err) {
  return `<div class="login"><div class="box">${wordmark()}<h1 style="margin:8px 0 0;font-size:28px;font-weight:800">Не удалось загрузить данные</h1><div class="banner" role="alert">${esc(err)}</div>
<div class="row wrap" style="gap:10px"><button class="btn pri" data-act="reload">Повторить</button><button class="btn ghost" data-act="logoutNow">Сменить ключ</button></div></div></div>`;
}

export function render() {
  if (!auth.token) { app.innerHTML = loginView(S.loginErr); return; }
  if (!S.shops.length && !S.loading && S.err.shops) { app.innerHTML = errorView(S.err.shops); return; }
  const page = location.hash.slice(1) || 'home'; S.page = page;
  if (page === 'ai') {
    const ta = document.getElementById('tgText'), keep = ta ? [ta.value, document.activeElement === ta] : null;
    app.innerHTML = `<div class="app">${rail()}${renderChat()}</div>`; bindChat();
    if (keep) { const t = document.getElementById('tgText'); t.value = keep[0]; if (keep[1]) t.focus(); }
    return;
  }
  const main = S.loading || !S.periods ? `<div class="empty" style="padding:120px 0"><span class="spin" style="display:inline-block"></span><p id="loadProgress" style="font-weight:600;color:var(--t2)">Загружаем данные Uzum…${S.progress ? ` ${S.progress} ${plural(S.progress, 'запрос', 'запроса', 'запросов')}` : ''}</p><p style="font-size:13px;max-width:420px;margin:0 auto">Uzum разрешает несколько запросов в секунду, поэтому у магазинов с большим каталогом первая загрузка занимает до минуты.</p></div>`
    : ({ home: pageHome, orders: pageOrders, products: pageProducts, finance: pageFinance, returns: pageReturns, settings: pageSettings }[page] || pageHome)();
  const y = window.scrollY;
  app.innerHTML = `<div class="app">${rail()}<main class="main"><div class="page">${main}</div></main></div>`;
  window.scrollTo(0, y);
}

// ---------------- actions ----------------
// Changes a price in Uzum after the seller's «да». Returns null if cancelled, else { ok, price | err }.
export async function doPrice(skuId, preset) {
  const s = skuById(skuId); if (!s) return null;
  const e = S.econ.get(s.skuId) || {};
  const vals = await new Promise(res => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog" class="col" style="gap:12px"><h2 class="h2">Новая цена</h2><span class="t2">${esc(s.title)}${s.variant ? ' · ' + esc(s.variant) : ''}<br>Сейчас ${fs(s.price)} сум${e.unit !== null && e.unit !== undefined ? `, с продажи ${fs(e.unit)} сум` : ''}</span>
<label class="col" style="gap:6px"><span class="muted" style="font-size:13px">Цена продажи, сум</span><input class="input" name="p" inputmode="numeric" autocomplete="off" value="${esc(preset || s.price || '')}"></label>
<label class="col" style="gap:6px"><span class="muted" style="font-size:13px">Зачёркнутая цена, сум — необязательно</span><input class="input" name="f" inputmode="numeric" autocomplete="off" placeholder="без скидки"></label>
<span id="pv" style="min-height:20px;font-size:14px"></span>
<div class="row" style="justify-content:flex-end;gap:10px"><button class="btn ghost" value="">Отмена</button><button class="btn pri" value="ok">Дальше</button></div></form>`;
    document.body.appendChild(d);
    const form = d.querySelector('form'), [ip, ifull] = d.querySelectorAll('input'), pv = d.querySelector('#pv');
    const read = () => [Math.round(C.money(ip.value) || 0), Math.round(C.money(ifull.value) || 0)];
    const upd = () => {
      const [p, f] = read();
      if (f && p && f < p) { pv.innerHTML = '<span class="apr">Зачёркнутая цена не может быть меньше цены продажи.</span>'; return false; }
      if (p && e.purchase !== null && e.purchase !== undefined && e.comm !== null && e.comm !== undefined) {
        const c = s.price ? e.comm / s.price * p : e.comm, u = p - e.purchase - c - (e.logi || 0);
        pv.innerHTML = `С продажи будет <b class="${u < 0 ? 'apr' : 'gain'}">${fs(u)} сум</b>${f > p ? ` · скидка ${Math.round((1 - p / f) * 100)}%` : ''}`;
      } else pv.textContent = f > p && p ? `Скидка ${Math.round((1 - p / f) * 100)}%` : '';
      return true;
    };
    ip.addEventListener('input', upd); ifull.addEventListener('input', upd); upd();
    form.addEventListener('submit', ev => { if (ev.submitter && ev.submitter.value === 'ok' && (!upd() || !read()[0])) { ev.preventDefault(); if (!read()[0]) pv.innerHTML = '<span class="apr">Введите цену.</span>'; } });
    d.addEventListener('close', () => { const ok = d.returnValue === 'ok'; const v = read(); d.remove(); res(ok ? v : null); });
    d.showModal(); ip.select();
  });
  if (!vals) return null;
  const [v, full] = vals;
  if (v === s.price && !full) return null;
  const big = s.price && Math.abs(v - s.price) / s.price > 0.5 ? '<br><b class="apr">Цена меняется больше чем наполовину — проверьте, нет ли лишнего нуля.</b>' : '';
  const fullTxt = full > v ? `Зачёркнутая цена: ${fs(full)} сум (скидка ${Math.round((1 - v / full) * 100)}%).` : 'Без зачёркнутой цены: если сейчас у товара показана скидка, она пропадёт (Uzum не сообщает её через API).';
  const go = await ask('Изменить цену в Uzum?', `«${esc(s.title)}»: ${fs(s.price)} → <b>${fs(v)} сум</b>.<br>${fullTxt}<br>Покупатели увидят новую цену сразу.${big}`, [{ t: 'Отмена', v: '' }, { t: 'Да, изменить', v: 'ok', kind: 'pri' }]);
  if (go !== 'ok') return null;
  try {
    await api.sendPrice(s.shopId, s.productId, [{ skuId: s.skuId, skuTitle: s.skuTitle || s.variant || s.title, fullPrice: full > v ? full : v, sellPrice: v }]);
    s.price = v; derive(); render(); toast('Цена изменена в Uzum');
    return { ok: true, price: v, title: s.title };
  } catch (err) { const m = errText(err, true); toast('Не получилось: ' + m, 6000); return { ok: false, err: m, title: s.title }; }
}

function doPurchase(skuId) {
  const s = skuById(skuId); if (!s) return;
  const cur = C.purchaseOf(s, null), own = C.purchaseOverrides.get(s.skuId) !== null;
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog" class="col" style="gap:14px"><h2 class="h2">Закупочная цена</h2><span class="t2">${esc(s.title)}${s.variant ? ' · ' + esc(s.variant) : ''}</span><input class="input" name="p" inputmode="numeric" autocomplete="off" value="${esc(cur ?? '')}" placeholder="сум за 1 шт" aria-label="Закупка, сум"><span class="muted" style="font-size:13px">Хранится в Hisob, в Uzum не отправляется.${own && s.purchaseUzum ? ` Очистите поле, чтобы вернуть цену из Uzum (${fs(s.purchaseUzum)} сум).` : own ? ' Очистите поле, чтобы удалить.' : ''}</span><div class="row" style="justify-content:flex-end;gap:10px"><button class="btn ghost" value="">Отмена</button><button class="btn pri" value="ok">Сохранить</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => {
    if (d.returnValue === 'ok') {
      const raw = d.querySelector('input').value.trim(), p = Math.round(C.money(raw) || 0);
      if (!raw && own) { C.purchaseOverrides.setMany({ [s.skuId]: null }); derive(); render(); toast('Своя закупка удалена'); }
      else if (p > 0 && p !== cur) { C.purchaseOverrides.setMany({ [s.skuId]: p }); derive(); render(); toast('Закупка сохранена'); }
    }
    d.remove();
  });
  d.showModal(); d.querySelector('input').select();
}

export async function confirmOrders(ids) {
  let ok = 0; const fail = [];
  for (const id of ids) { try { await api.confirmOrder(id); ok++; } catch (e) { fail.push({ id, msg: errText(e, true) }); } }
  const failed = new Set(fail.map(f => f.id));
  S.all.orders = S.all.orders.filter(o => !ids.includes(o.id) || failed.has(o.id)); applyShop();
  S.ordersCache = { new: S.all.orders }; // confirmed orders move to «Сборка»: other tabs reload when opened
  const my = gen;
  api.fbsOrders(allShopIds(), 'CREATED').then(o => { if (my !== gen) return; S.all.orders = sortOrders(o.map(attachOrder)); S.ordersCache.new = S.all.orders; applyShop(); render(); }).catch(() => { });
  return { ok, fail };
}

async function runChecks() {
  const ids = S.shopSel === 'all' ? allShopIds() : [Number(S.shopSel)], now = Date.now();
  const tests = [['Магазины', 'Список магазинов', () => api.shops()], ['Товары', 'Цены, закупка, остатки', () => api.products(ids[0])], ['Продажи', 'Прибыль и отчёты', () => api.finance(ids, now - 7 * DAY, now)], ['Заказы FBS и DBS', 'Новые заказы', () => api.fbsOrders(ids, 'CREATED')], ['Расходы', 'Хранение и другие расходы', () => api.expenses(ids, now - 7 * DAY, now)]];
  S.checks = tests.map(([name, why]) => ({ name, why, ok: null }));
  render();
  for (let i = 0; i < tests.length; i++) {
    try { await tests[i][2](); S.checks[i].ok = true; } catch (e) { S.checks[i].ok = false; S.checks[i].err = errText(e); }
    if (S.page === 'settings') render();
  }
}

function csvRows(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].map(s => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
}

async function importPurchase(file) {
  let rows;
  if (/\.csv$/i.test(file.name)) rows = csvRows(await file.text());
  else {
    if (!window.XLSX) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'; sc.onload = res; sc.onerror = () => rej(new Error('не загрузилась библиотека Excel — сохраните файл как CSV')); document.head.appendChild(sc); });
    const wb = window.XLSX.read(await file.arrayBuffer());
    rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  }
  const KEY = /артикул|sku|код|barcode|штрих|article/i, COST = /закуп|себест|purchase|cost/i;
  let h = -1, ci = -1, ki = -1;
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const hdr = (rows[r] || []).map(x => String(x ?? ''));
    const c = hdr.findIndex(x => COST.test(x)), k = hdr.findIndex((x, i) => i !== c && KEY.test(x));
    if (c >= 0 && k >= 0) { h = r; ci = c; ki = k; break; }
  }
  if (h < 0) { S.importMsg = `<div class="banner">Не нашли колонки. Нужны «артикул» (или штрихкод / SKU ID) и «закупка».</div>`; render(); return; }
  const idx = new Map(); S.skus.forEach(s => [s.code, s.article, s.sellerItemCode, s.barcode, String(s.skuId)].filter(Boolean).forEach(k => { const n = String(k).trim().toLowerCase(); if (!idx.has(n)) idx.set(n, s); }));
  const found = {}, miss = [];
  rows.slice(h + 1).forEach(r => {
    const k = String(r[ki] ?? '').trim().toLowerCase(), p = C.money(r[ci]);
    if (!k || !p || p <= 0) return;
    const s = idx.get(k); if (s) found[s.skuId] = Math.round(p); else miss.push(String(r[ki]));
  });
  C.purchaseOverrides.setMany(found); derive();
  S.importMsg = `<div class="note">${orb(30)}<span class="txt">Сопоставили <b>${Object.keys(found).length}</b> ${plural(Object.keys(found).length, 'товар', 'товара', 'товаров')}.${miss.length ? ` Не нашли ${miss.length}: ${esc(miss.slice(0, 5).join(', '))}${miss.length > 5 ? '…' : ''}` : ''}</span></div>`;
  render();
}

function logout() {
  gen++; cancelPending(); auth.token = '';
  Object.assign(S, { all: { cards: [], fin: [], orders: [], payments: [] }, allSkus: [], shops: [], cards: [], skus: [], skuMap: new Map(), idx: null, fin: [], orders: [], payments: [], ordersCache: {}, periods: null, stats30: new Map(), econ: new Map(), abc: new Map(), checks: null, sample: {}, diag: {}, err: {}, warn: {}, loading: false, loginErr: '', importMsg: '', shopSel: 'all', loadedAt: null, closedShops: [], finIdx: null });
  clearChat(); localStorage.removeItem('hisob.shop'); sessionStorage.removeItem('hisob.q');
  history.replaceState(null, '', location.pathname + location.search);
  render();
}

// ---------------- events ----------------
document.addEventListener('submit', async e => {
  if (e.target.dataset.act !== 'login') return;
  e.preventDefault();
  const t = String(new FormData(e.target).get('token') || '').replace(/^Bearer\s+/i, '').trim(); if (!t) return;
  auth.token = t; S.loginErr = ''; S.err = {};
  await loadAll();
  if (S.err.shops) { S.loginErr = S.err.shops; auth.token = ''; render(); }
});
document.addEventListener('click', async e => {
  const q = e.target.closest('[data-q]'); if (q) sessionStorage.setItem('hisob.q', q.dataset.q);
  const f = e.target.closest('[data-filter]'); if (f) { S.prodFilter = f.dataset.filter; S.prodQuery = ''; S.prodLimit = 100; if (location.hash === '#products') render(); }
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'FORM') return;
  const act = b.dataset.act;
  if (act === 'theme') { theme.set(theme.get() === 'dark' ? 'light' : 'dark'); render(); }
  else if (act === 'themeset') { theme.set(b.dataset.v); render(); }
  else if (act === 'logout') { if (await ask('Выйти?', 'Ключ и история чата будут удалены из этого браузера. Закупочные цены останутся.', [{ t: 'Отмена', v: '' }, { t: 'Выйти', v: 'ok', kind: 'pri' }]) === 'ok') logout(); }
  else if (act === 'logoutNow') logout();
  else if (act === 'reload') loadAll();
  else if (act === 'otab') { S.ordersTab = b.dataset.v; render(); }
  else if (act === 'oretry') { delete S.ordersCache[S.ordersTab]; render(); }
  else if (act === 'confirm' || act === 'confirmAll') {
    const ids = act === 'confirm' ? [Number(b.dataset.id)] : S.orders.map(o => o.id);
    if (!ids.length) return;
    if (await ask(ids.length > 1 ? `Подтвердить ${ids.length} ${plural(ids.length, 'заказ', 'заказа', 'заказов')}?` : `Подтвердить заказ № ${esc(ids[0])}?`, 'Подтверждение уйдёт в Uzum. После него заказ нужно собрать и сдать вовремя.', [{ t: 'Отмена', v: '' }, { t: 'Подтвердить', v: 'ok', kind: 'pri' }]) !== 'ok') return;
    b.disabled = true; const r = await confirmOrders(ids);
    toast(r.fail.length ? `Подтверждено ${r.ok}. Не прошло ${r.fail.length}: ${r.fail[0].msg}` : `Подтверждено: ${r.ok}`, r.fail.length ? 6000 : 3000); render();
  }
  else if (act === 'pfilter') { S.prodFilter = b.dataset.v; S.prodLimit = 100; render(); }
  else if (act === 'pmore') { S.prodLimit += 200; render(); }
  else if (act === 'frange') { S.finRange = b.dataset.v; render(); }
  else if (act === 'price') doPrice(b.dataset.sku);
  else if (act === 'purchase') doPurchase(b.dataset.sku);
  else if (act === 'check') runChecks();
  else if (act === 'widgets') editWidgets();
});
document.addEventListener('change', e => {
  const a = e.target.dataset.act;
  if (a === 'shop') { S.shopSel = e.target.value; localStorage.setItem('hisob.shop', S.shopSel); S.prodLimit = 100; applyShop(); derive(); render(); }
  if (a === 'import' && e.target.files[0]) importPurchase(e.target.files[0]).catch(err => toast('Не удалось прочитать файл: ' + err.message, 6000));
});
let qTimer; document.addEventListener('input', e => {
  if (e.target.dataset.act !== 'pquery') return;
  S.prodQuery = e.target.value; S.prodLimit = 100; clearTimeout(qTimer);
  qTimer = setTimeout(() => { const pos = e.target.selectionStart; render(); const i = document.querySelector('[data-act="pquery"]'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 250);
});
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });

function editWidgets() {
  const w = widgetPrefs();
  const d = document.createElement('dialog');
  const draw = () => { d.innerHTML = `<div class="col" style="gap:14px"><h2 class="h2">Настроить сводку</h2><span class="muted">Включите нужное и поменяйте порядок стрелками.</span><div class="col">${w.map((x, i) => `<div class="row" style="padding:10px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><span class="grow" style="font-weight:700">${WIDGETS[x.k][0]}</span><button class="btn ghost sm" data-m="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Выше">↑</button><button class="btn ghost sm" data-m="${i}" data-d="1" ${i === w.length - 1 ? 'disabled' : ''} aria-label="Ниже">↓</button><button class="sw" role="switch" aria-checked="${x.on}" data-t="${i}" aria-label="${WIDGETS[x.k][0]}"></button></div>`).join('')}</div><div class="row" style="justify-content:flex-end;gap:10px"><button class="btn ghost" data-x="reset">Сбросить</button><button class="btn pri" data-x="ok">Готово</button></div></div>`; };
  draw(); document.body.appendChild(d); d.showModal();
  d.addEventListener('cancel', () => d.remove());
  d.addEventListener('click', e => {
    const m = e.target.closest('[data-m]'), t = e.target.closest('[data-t]'), x = e.target.closest('[data-x]');
    if (m && !m.disabled) { const i = +m.dataset.m, j = i + Number(m.dataset.d); [w[i], w[j]] = [w[j], w[i]]; draw(); }
    if (t) { w[+t.dataset.t].on = !w[+t.dataset.t].on; draw(); }
    if (x) { if (x.dataset.x === 'reset') localStorage.removeItem('hisob.widgets'); else localStorage.setItem('hisob.widgets', JSON.stringify(w)); d.close(); d.remove(); render(); }
  });
}

// boot
if (auth.token) loadAll(); else render();
