// The seller's own money: costs Uzum does not know about, stock («Остатки»: money in goods, slow goods, when to order)
// and the monthly limit for ads. Counting is in calc.js; settings live in this browser only and never go to Uzum.
import { S, render, dtable, col, C_NAME, head, updated, errBanner, expType, shopOf, needBtn, tabs, allDone, kpiTile, unitS, priceMarks } from './app.js?v=67';
import { pickName, qtyCell, dueBtn, selBar, draftCards } from './draft.js?v=67';
import { ownStockCard, ownTodo, ownCount } from './ownstock.js?v=67';
import { adTodo } from './adplan.js?v=67';
import { tail } from './adlab.js?v=67';
import * as C from './calc.js?v=67';
import { esc, fs, fp, plural, dateDM, dateLong, ico, toast, ask, moneyFields } from './ui.js?v=67';

const TERMS = [1, 3, 7, 14, 21, 30, 60, 90]; // days to choose from in «Когда заказывать»
const DAY = C.DAY;
export const AHEAD = 60; // orders further than AHEAD days away are not listed: the pace of sales will change by then
const read = (key, dflt) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? dflt; } catch { return dflt; } };
const ymd = t => new Date(t + C.TZ_OFF).toISOString().slice(0, 10);
const fromYmd = v => { const t = Date.parse(v + 'T00:00:00+05:00'); return Number.isFinite(t) ? t : null; };
const skuWord = n => plural(n, 'позиция', 'позиции', 'позиций');
const dayWord = n => plural(n, 'день', 'дня', 'дней');
const pct = v => String(Math.round(v * 100) / 100).replace('.', ',') + '%';
const shopName = id => (S.shops.find(s => String(s.id) === String(id)) || {}).name || 'Магазин ' + id;

// ---------------- own costs ----------------
// With one shop chosen, only that shop's costs count: a cost of the whole business is not split between shops.
const oneShop = () => S.shops.length <= 1;
const costShown = c => S.shopSel === 'all' || oneShop() || String(c.shop) === String(S.shopSel);
function revenueOf(from, to, shop) {
  const rows = shop === 'all' || oneShop() ? S.all.fin : S.all.fin.filter(r => String(shopOf(r)) === String(shop));
  return C.aggregate(rows, from, to).revenue;
}
export function ownCosts(from, to) {
  const list = C.costs.all().filter(costShown).map(c => ({ c, sum: C.costIn(c, from, to, revenueOf) }));
  return { list, sum: list.reduce((s, x) => s + x.sum, 0), hidden: C.costs.all().filter(c => !costShown(c)).length };
}
const KIND = { month: 'каждый месяц', once: 'один раз', pct: 'процент от выручки' };
function costSub(c) {
  const when = c.kind === 'once' ? dateLong(c.from) : `с ${dateDM(c.from)}${c.to ? ` по ${dateDM(c.to)}` : ''}`;
  return [c.kind === 'pct' ? `${pct(c.amount)} от выручки` : c.kind === 'month' ? `${fs(c.amount)} сум в месяц` : 'один раз', when, !oneShop() && c.shop !== 'all' ? shopName(c.shop) : ''].filter(Boolean).join(' · ');
}
// «Финансы»: what is left of the net profit after rent, wages, tax. The net profit itself stays as it is everywhere
// (tiles, chart, assistant, Telegram), so those numbers keep agreeing with each other.
export function ownCostsCard(m) {
  const { list, sum, hidden } = ownCosts(m.from, m.to), left = m.a.net - sum;
  const add = `<button class="btn ${list.length ? 'ghost' : 'pri'} sm" data-money-act="cost">${ico('plus', 16)}Добавить расход</button>`;
  const note = hidden ? `<span class="foot">Ещё ${fs(hidden)} ${plural(hidden, 'расход', 'расхода', 'расходов')} — общие или другого магазина. Они видны, когда выбраны «Все магазины».</span>` : '';
  if (!list.length) return `<section class="card"><div class="chead"><h2>Ваши расходы</h2></div><div class="col">${[['Аренда', 'склад или офис'], ['Зарплата', 'сотрудники и помощники'], ['Налог', 'процент от выручки или сумма'], ['', 'Другое: упаковка, доставка, связь']].map(([n, t]) => `<button class="fline addcost" data-money-act="cost" data-name="${n}"><span class="col grow" style="gap:1px"><b>${n || 'Свой расход'}</b><span class="muted" style="font-size:13px">${t}</span></span>${ico('plus', 18)}</button>`).join('')}</div><span class="foot" style="margin-top:auto">Этого Uzum не знает. Добавьте свои расходы — и здесь будет видно, сколько остаётся вам после них.</span>${note}</section>`;
  const line = (label, v, { sub = '', tot = false, cls = '', btn = '' } = {}) => `<div class="row" style="gap:12px;padding:8px 0;border-top:${tot ? '1px solid color-mix(in srgb, var(--t1) 40%, transparent)' : 'var(--hair) solid var(--line2)'}"><span class="col grow" style="gap:1px"><b style="font-weight:${tot ? 600 : 500}">${label}</b>${sub ? `<span class="muted" style="font-size:13px">${sub}</span>` : ''}</span><b class="num ${cls}" style="flex:none${tot ? ';font-weight:600;font-size:16px' : ''}">${v}</b>${btn}</div>`;
  const edit = c => `<button class="btn ghost sm" style="flex:none" data-money-act="cost" data-id="${esc(c.id)}" title="Изменить или удалить" aria-label="Изменить расход «${esc(c.name)}»">${ico('pencil', 16)}</button>`;
  const rows = list.slice().sort((a, b) => b.sum - a.sum).map(({ c, sum: v }) => line('− ' + esc(c.name), fs(-v), { sub: esc(costSub(c)), btn: edit(c) })).join('');
  const r = !m.a.noPurchaseUnits ? C.roi(left, m.a.purchase) : null;
  return `<section class="card"><div class="chead"><h2>После ваших расходов</h2>${add}</div><div class="col">
${line('Чистая прибыль', fs(m.a.net), { sub: 'до ваших расходов' })}${rows}
${line('= Остаётся вам', `${fs(left)} сум`, { tot: true, cls: left < 0 ? 'apr' : '', sub: [m.a.revenue ? `${fp(left / m.a.revenue * 100)} выручки` : '', r !== null ? `ROI ${fp(r, 0)}` : ''].filter(Boolean).join(' · ') })}</div>
${note}<span class="foot">Месячные расходы делятся поровну на дни месяца, сегодняшний день считается целиком. Плитка «Чистая прибыль» и график показывают прибыль до этих расходов.</span></section>`;
}
// One line under the tiles of «Сводка», only when there are own costs.
export function ownCostsLine(from, to, net) {
  const { list, sum } = ownCosts(from, to);
  if (!list.length) return '';
  const left = net - sum;
  return `<div class="hintline">${ico('info', 16)}<span>После ваших расходов (${fs(sum)} сум) остаётся <b class="${left < 0 ? 'apr' : ''}">${fs(left)} сум</b>. <a href="#finance">Подробнее</a></span></div>`;
}

export function form(html, onOk) {
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog" class="col" style="gap:14px">${html}<div class="err apr" role="alert" style="font-size:14px"></div></form>`;
  document.body.appendChild(d);
  d.querySelector('form').addEventListener('submit', e => {
    if (!e.submitter || e.submitter.value !== 'ok') return;
    const err = onOk(new FormData(e.target)); if (err) { e.preventDefault(); d.querySelector('.err').textContent = err; }
  });
  d.addEventListener('close', () => d.remove());
  moneyFields(d); d.showModal();
  return d;
}
export const field = (label, inner) => `<label class="col grow" style="gap:6px"><span class="muted" style="font-size:13px">${label}</span>${inner}</label>`;
export const buttons = (del = '') => `<div class="row wrap" style="justify-content:flex-end;gap:10px">${del}<button type="button" class="btn ghost" data-x="cancel">Отмена</button><button class="btn pri" value="ok">Сохранить</button></div>`;

function editCost(id, name = '') {
  const old = C.costs.all().find(c => c.id === id), now = Date.now();
  const c = old || { kind: name === 'Налог' ? 'pct' : 'month', name, amount: '', from: C.monthStart(now), to: null, shop: oneShop() ? 'all' : S.shopSel };
  const shops = oneShop() ? '' : field('Магазин', `<select name="shop"><option value="all">Весь бизнес</option>${S.shops.map(s => `<option value="${esc(s.id)}" ${String(c.shop) === String(s.id) ? 'selected' : ''}>${esc(s.name || 'Магазин ' + s.id)}</option>`).join('')}</select>`);
  const d = form(`<h2 class="h2">${old ? 'Изменить расход' : 'Новый расход'}</h2>
${field('Название', `<input class="input" name="name" maxlength="60" autocomplete="off" list="cost-names" value="${esc(c.name)}" placeholder="Например, аренда"><datalist id="cost-names">${['Аренда', 'Зарплата', 'Налог', 'Упаковка', 'Доставка до склада Uzum', 'Связь и интернет'].map(n => `<option value="${n}">`).join('')}</datalist>`)}
${field('Как считать', `<select name="kind">${Object.entries(KIND).map(([k, t]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}</select>`)}
<div data-for="sum">${field('Сумма, сум', `<input class="input num-in" name="sum" inputmode="numeric" autocomplete="off" data-money value="${c.kind === 'pct' ? '' : esc(c.amount)}">`)}</div>
<div data-for="pct">${field('Процент', `<input class="input num-in" name="pct" inputmode="decimal" autocomplete="off" value="${c.kind === 'pct' ? esc(String(c.amount).replace('.', ',')) : ''}" placeholder="например, 4">`)}</div>
<div class="row wrap" style="gap:12px">${field('<span data-lbl="from">Начиная с</span>', `<input class="input" type="date" name="from" value="${ymd(c.from)}" required>`)}<div class="grow" data-for="to">${field('По (необязательно)', `<input class="input" type="date" name="to" value="${c.to ? ymd(c.to) : ''}">`)}</div></div>
${shops}<span class="muted" data-for="to" style="font-size:13px">Сумма поменялась? Закройте старый расход датой «По» и добавьте новый: прошлые месяцы не изменятся.</span>
${buttons(old ? `<button type="button" class="btn ghost" data-del style="margin-right:auto"><span class="apr">Удалить</span></button>` : '')}`, fd => {
    const kind = fd.get('kind'), name = String(fd.get('name') || '').trim(), from = fromYmd(fd.get('from')), to = kind !== 'once' && fd.get('to') ? fromYmd(fd.get('to')) : null;
    const amount = kind === 'pct' ? Number(String(fd.get('pct')).replace(',', '.').replace(/[\s%]/g, '')) : Math.round(C.money(fd.get('sum')) || 0);
    if (!name) return 'Напишите название.';
    if (!(amount > 0)) return kind === 'pct' ? 'Укажите процент.' : 'Укажите сумму.';
    if (kind === 'pct' && amount > 100) return 'Процент не может быть больше 100.';
    if (from === null) return 'Укажите дату.';
    if (to !== null && to < from) return 'Дата «По» раньше начала.';
    C.costs.put({ id: old ? old.id : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, kind, amount, from, to, shop: fd.get('shop') || c.shop || 'all' });
    render(); toast('Расход сохранён'); return '';
  });
  const sync = () => {
    const k = d.querySelector('[name="kind"]').value;
    d.querySelector('[data-for="sum"]').hidden = k === 'pct'; d.querySelector('[data-for="pct"]').hidden = k !== 'pct';
    d.querySelectorAll('[data-for="to"]').forEach(x => { x.hidden = k === 'once'; }); d.querySelector('[data-lbl="from"]').textContent = k === 'once' ? 'Дата' : 'Начиная с';
  };
  sync(); d.querySelector('[name="kind"]').addEventListener('change', sync);
  const del = d.querySelector('[data-del]');
  if (del) del.addEventListener('click', async () => {
    d.close();
    if (await ask('Удалить расход?', `«${esc(old.name)}» пропадёт из всех периодов, и прошлых тоже. Если он просто закончился, лучше укажите дату «По».`, [{ t: 'Отмена', v: '' }, { t: 'Удалить', v: 'ok', kind: 'del' }]) !== 'ok') return;
    C.costs.remove(old.id); render(); toast('Расход удалён');
  });
}

// ---------------- stock: money in goods, slow goods, when to order ----------------
const SUPPLY = 'hisob.supply';
export function supply() {
  const v = read(SUPPLY, {}), ok = (x, a, b, d) => (Number.isInteger(x) && x >= a && x <= b ? x : d);
  return { lead: ok(v.lead, 0, 365, 14), cover: ok(v.cover, 1, 365, 30), own: Number.isInteger(v.lead) };
}
const forTable = s => ({ sku: s, img: s.image, title: s.title, variant: s.variant || s.code });
// When and how much to order: one answer for «Остатки», the product's page and the assistant.
export const orderOf = (s, now = S.now || Date.now()) => (s.blocked ? null : C.reorder(S.econ.get(s.skuId), supply(), now));
// Goods that run out within «max» days and sell at least once a month: the finished ones first, the best sellers of them on top.
export function lowStock(max) {
  const gone = x => Math.round(x.e.days) <= 0;
  return S.skus.map(s => ({ s, e: S.econ.get(s.skuId), o: orderOf(s) })).filter(x => x.o && x.e.perDay >= 1 / 30 && x.e.days <= max)
    .sort((a, b) => (gone(a) && gone(b) ? b.e.perDay - a.e.perDay : a.e.days - b.e.days));
}
export function stockRows(now = S.now || Date.now()) {
  const st = supply(), orders = [], held = [], last = new Map();
  for (const it of S.fin) { if (it.status === 'CANCELED' || !it._sku) continue; const t = C.toMs(it.date ?? it.dateIssued); if (t && t > (last.get(it._sku) || 0)) last.set(it._sku, t); }
  for (const s of S.skus) {
    const e = S.econ.get(s.skuId), st30 = S.stats30.get(C.skuKey(s.skuId)), units = st30 ? st30.units : 0;
    const o = orderOf(s, now), h = C.stockMoney(s, e, units);
    if (o) orders.push({ ...forTable(s), e, units, ...o });
    if (h) held.push({ ...forTable(s), e, units, last: last.get(s) || null, ...h });
  }
  return { st, orders, held };
}
// «Остатки» in three tabs: what to order (#stock), what does not sell (#stock/slow), the seller's own warehouse (#stock/own).
let want = ''; // the chosen part of the list: due · soon · all; empty — the most useful one there is
const SOON = 14;
export function pageStock(tab = '') {
  const data = stockRows(), { orders, held } = data, slow = held.filter(h => h.slow), due = orders.filter(o => o.due);
  const nav = tabs('stock', tab, [['', 'Что заказать', due.length, 1], ['slow', 'Неликвид', slow.length], ['own', 'Свой склад', ownCount()]]);
  const page = tab === 'slow' ? slowPage(held, slow) : tab === 'own' ? ownStockCard() : orderPage(data, slow, due);
  return `${head('Остатки', updated())}${nav}${errBanner(['products', 'finance'])}${page}`;
}
const total = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
function orderPage({ st, orders: every, held }, slow, due) {
  const orders = every.filter(o => o.date <= C.startOfDay(S.now) + AHEAD * DAY), later = every.length - orders.length;
  const money = total(held, h => h.value), slowSum = total(slow, h => h.value), noP = held.filter(h => h.value === null).length, dueNoP = due.filter(o => o.cost === null).length, sum = total(due, o => o.cost);
  const kpis = `<div class="kpis">${kpiTile('Денег в остатках', fs(money) + unitS('сум'), '', noP ? `<span class="apr">без ${fs(noP)} ${plural(noP, 'позиции', 'позиций', 'позиций')} — нет закупки</span>` : `${fs(total(held, h => h.stock))} шт по закупке`)}${kpiTile('Из них в неликвиде', `<span class="${slowSum ? 'apr' : ''}">${fs(slowSum)}</span>` + unitS('сум'), '', `${fs(slow.length)} ${skuWord(slow.length)}${money ? ` · ${fp(slowSum / money * 100, 0)}` : ''}`, '#stock/slow')}
${kpiTile('Пора заказать', fs(due.length) + unitS(skuWord(due.length)), '', `при доставке ${st.lead} ${dayWord(st.lead)}`)}${kpiTile('Нужно на заказ', fs(sum) + unitS('сум'), '', dueNoP ? `<span class="apr">без ${fs(dueNoP)} ${plural(dueNoP, 'позиции', 'позиций', 'позиций')} — нет закупки</span>` : `на ${st.cover} ${dayWord(st.cover)} продаж`)}</div>`;
  const near = orders.filter(o => o.date <= C.startOfDay(S.now) + SOON * DAY), part = { due, soon: near, all: orders };
  const cur = part[want] && part[want].length ? want : due.length ? 'due' : near.length ? 'soon' : 'all', list = part[cur];
  const seg = `<div class="seg" role="group" aria-label="Что показать">${[['due', 'Пора'], ['soon', `Ближайшие ${SOON} дней`], ['all', 'Все']].map(([k, t]) => `<button data-money-act="want" data-v="${k}" aria-pressed="${cur === k}" ${part[k].length ? '' : 'disabled'}>${t} <span class="${k === 'due' && part[k].length ? 'apr' : 'muted'}">${fs(part[k].length)}</span></button>`).join('')}</div>`;
  const when = o => (o.due ? `<b class="apr">сегодня</b>${o.gap && o.e.stock > 0 ? `<br><span class="muted nt">не хватит на ${o.gap}\u00a0дн.</span>` : ''}` : dateLong(o.date));
  const rate = o => (Math.round(o.e.perDay * 10) / 10 || '<0,1').toString().replace('.', ','), sub = t => `<br><span class="muted nt">${t}</span>`;
  const cols = [pickName(), col('stock', 'Остаток, шт', o => o.e.stock, o => `${fs(o.e.stock)}${sub(o.units ? `${fs(o.units)} за 30\u00a0дней` : `${rate(o)} в день`)}`, { drop: 5, title: 'Ниже: сколько продано за последние 30 дней' }),
    col('days', 'Хватит', o => o.e.days, o => (o.e.stock <= 0 ? '<span class="apr">закончился</span>' : `${fs(Math.round(o.e.days))} дн.`), { d: 'asc', drop: 9 }), col('date', 'Заказать', o => o.date + o.e.days / 1e3, when, { d: 'asc' }),
    col('qty', 'Сколько, шт', o => o.qty, qtyCell), col('cost', 'Сумма, сум', o => o.cost, o => (o.cost === null ? needBtn(o.sku) : fs(o.cost)))];
  // one field: a day at a time by hand, or a usual term from the list behind the arrow inside it
  const inp = (k, v, l, title) => `<label class="row" style="gap:8px" title="${title}"><span class="t2" style="font-size:14px;white-space:nowrap">${l}</span><span class="dayfield"><input class="input num-in" type="number" min="${k === 'lead' ? 0 : 1}" max="365" step="1" inputmode="numeric" data-money-in="${k}" value="${v}" aria-label="${title}"><span class="dayarrow">${ico('chevd', 16)}<select data-money-in="${k}" aria-label="${title}: выбрать из списка">${TERMS.includes(v) ? '' : `<option value="${v}" selected hidden>${v}</option>`}${TERMS.map(n => `<option value="${n}"${n === v ? ' selected' : ''}>${n} ${plural(n, 'день', 'дня', 'дней')}</option>`).join('')}</select></span></span></label>`;
  return `${kpis}<section class="card"><div class="chead"><h2><span class="hide-sm">Когда заказывать у поставщика</span><span class="show-sm">Заказ у поставщика</span></h2>${dueBtn(orders)}</div>
${orders.length ? `<span class="t2">${st.own ? '' : `<b>Впишите свой срок доставки, сейчас ${st.lead} дней.</b> `}<span class="hide-sm">Закажите до даты, и товар приедет раньше, чем закончится. </span>Количество — на ${st.cover} ${dayWord(st.cover)} таких же продаж.</span>` : ''}
${orders.length ? `<div class="chead tools">${seg}<div class="row daysets" style="gap:10px 20px">${inp('lead', st.lead, 'Доставка, дней', 'Сколько дней везёт поставщик')}${inp('cover', st.cover, 'Запас, дней', 'На сколько дней продаж заказывать')}</div></div>${dtable('restock', cols, list, { sort: { k: 'date', dir: 'asc' }, lim: 30 })}${selBar(orders)}` : `<div class="empty">${later ? `<b>В ближайшие ${AHEAD} дней заказывать ничего не нужно</b>` : 'За 30 дней продаж нет — считать не из чего'}</div>`}
<span class="foot">Остаток — на складе Uzum и у вас. То, что уже едет на склад, сюда не входит.${orders.length && later ? ` Ещё ${fs(later)} ${skuWord(later)} можно не заказывать в ближайшие ${AHEAD} дней.` : ''}</span></section>${draftCards()}`;
}
function slowPage(held, slow) {
  const money = total(held, h => h.value), sum = total(slow, h => h.value), out = h => priceMarks(h.e);
  if (!slow.length) return `<section class="card">${allDone('Залежавшихся товаров нет')}</section>`;
  const why = h => `<span class="why">${h.idle ? '<span class="apr nw">нет продаж 30 дней</span>' : `<span class="apr nw">хватит на ${fs(Math.round(h.e.days))} дн.</span>`}<br><span class="muted nt">${h.last ? `последняя продажа ${dateDM(h.last).replace(' ', '\u00a0')}` : `не продавался с\u00a0${dateDM(S.loadedFrom || Date.now()).replace(' ', '\u00a0')}`}</span></span>`;
  const cols = [C_NAME, col('why', 'Почему', h => (h.idle ? Infinity : h.e.days), why, { r: 0 }), col('stock', 'Остаток, шт', h => h.stock, null, { drop: 6 }), col('value', 'Заморожено, сум', h => h.value, h => (h.value === null ? needBtn(h.sku) : `<b>${fs(h.value)}</b>`)), col('price', 'Цена, сум', h => h.e.price, null, { hm: 1 }),
    col('even', 'Без убытка от, сум', h => { const m = out(h); return m ? m.even : null; }, h => { const m = out(h); return m && m.even ? fs(m.even) : '<span class="muted">—</span>'; }, { title: 'Ниже этой цены продажа приносит убыток: закупка, комиссия и логистика', drop: 7 }),
    { k: 'act', t: '', lbl: '', v: () => null, r: 1, h: h => `<button class="btn ghost sm" data-act="price" data-sku="${esc(h.sku.skuId)}">Снизить цену</button>` }];
  return `<div class="kpis three">${kpiTile('Заморожено', fs(sum) + unitS('сум'), '', money ? `${fp(sum / money * 100, 0)} всех денег в остатках` : '')}${kpiTile('Позиций', fs(slow.length), '', `${fs(total(slow, h => h.stock))} шт на складах`)}${kpiTile('Без продаж 30 дней', fs(slow.filter(h => h.idle).length), '', `остальных хватит дольше чем на ${C.SLOW_DAYS} дней`)}</div>
<section class="card"><div class="chead"><h2>Залежавшийся товар</h2><span class="muted">сначала там, где больше денег</span></div>${dtable('slow', cols, slow, { sort: { k: 'value', dir: 'desc' }, lim: 20 })}
<span class="foot">Сюда попадает товар с остатком, который не продавался 30 дней или при нынешних продажах лежит дольше ${C.SLOW_DAYS} дней. Новый товар, который только приехал на склад, тоже может оказаться здесь.</span></section>`;
}

// ---------------- monthly limit for ads ----------------
const LIMIT = 'hisob.adlimit', AD_TYPES = ['Буст заказов', 'Реклама', 'Продвижение'];
export function adMonth(now = S.now || Date.now()) {
  const from = C.monthStart(now), spent = C.expenseRows(S.payments, from, now + 1, S.finIdx).filter(r => AD_TYPES.includes(expType(r.source, r.code))).reduce((s, r) => s + r.cost, 0);
  const limit = Number(read(LIMIT, {})[S.shopSel]) || null, passed = C.dayOfMonth(now), days = C.daysInMonth(now);
  return { from, spent, limit, share: limit ? spent / limit * 100 : null, forecast: passed >= 3 ? spent / passed * days : null };
}
// How the month goes against the limit: «save» — 80% is gone and the month will not fit, «stop» — the limit is spent, counting
// the money Uzum will still take for shows already made. The local server (autobid.py) uses the same rule.
export function adBudget(now = S.now || Date.now()) {
  const a = adMonth(now); if (!a.limit) return null;
  const left = C.daysInMonth(now) - (now - a.from) / DAY, t = tail(left, now), rate = a.forecast === null ? 0 : a.forecast / C.daysInMonth(now), sum = a.spent + t;
  return { ...a, left, tail: t, rate, stage: sum >= a.limit ? 'stop' : sum >= 0.8 * a.limit && a.spent + rate * left > a.limit ? 'save' : '' };
}
export const adMonthName = now => new Date(C.monthStart(now) + DAY * 2).toLocaleDateString('ru-RU', { month: 'long', timeZone: 'Asia/Tashkent' });
function editLimit() {
  const cur = adMonth().limit;
  const d = form(`<h2 class="h2">Лимит рекламы на месяц</h2><span class="t2">${S.shopSel === 'all' ? 'Для всех магазинов вместе' : esc(shopName(S.shopSel))}. Действует каждый месяц, пока не измените.</span>${field('Лимит, сум', `<input class="input num-in" name="v" inputmode="numeric" autocomplete="off" data-money value="${cur || ''}">`)}<span class="muted" style="font-size:13px">Пустое поле убирает лимит.</span>${buttons()}`, fd => {
    const v = Math.round(C.money(fd.get('v')) || 0), all = { ...read(LIMIT, {}) };
    if (v > 0) all[S.shopSel] = v; else delete all[S.shopSel];
    localStorage.setItem(LIMIT, JSON.stringify(all)); render(); toast(v > 0 ? 'Лимит сохранён' : 'Лимит убран'); return '';
  });
  d.querySelector('input').select();
}

// Lines for «Нужно сделать»: [icon, text, note, link].
export function moneyTodo() {
  const out = [], a = adMonth();
  if (a.share !== null && a.share >= 80) out.push([ico('tag', 20, 'var(--apr)'), a.share >= 100 ? 'Лимит рекламы превышен' : `Потрачено ${fp(a.share, 0)} лимита рекламы`, `${fs(a.spent)} из ${fs(a.limit)} сум в этом месяце`, '#ads', '', a.share >= 100 ? 'Открыть' : '']);
  out.push(...adTodo());
  if (supply().own) { // only with the seller's own delivery time: a guess is no reason to call for action
    const due = stockRows().orders.filter(o => o.due && o.e.stock > 0);
    if (due.length) out.push([ico('refresh', 20, 'var(--gain)'), `Пора заказать у поставщика: ${fs(due.length)} ${skuWord(due.length)}`, due.sort((x, y) => x.e.days - y.e.days).slice(0, 2).map(o => esc(o.title)).join('; '), '#stock']);
  }
  out.push(...ownTodo());
  return out;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-money-act]'); if (!b) return;
  if (b.dataset.moneyAct === 'want') { want = b.dataset.v; delete S.dlim.restock; render(); } else if (b.dataset.moneyAct === 'cost') editCost(b.dataset.id, b.dataset.name); else if (b.dataset.moneyAct === 'limit') editLimit();
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.moneyIn; if (!k) return;
  const v = Number(e.target.value), min = k === 'lead' ? 0 : 1;
  if (e.target.value === '' || !Number.isInteger(v) || v < min || v > 365) { toast(`Укажите целое число от ${min} до 365`); render(); return; }
  const st = supply();
  localStorage.setItem(SUPPLY, JSON.stringify({ ...(st.own ? { lead: st.lead } : {}), cover: st.cover, [k]: v })); render();
});
