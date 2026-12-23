// The seller's own money: costs Uzum does not know about, stock («Остатки»: money in goods, slow goods, when to order)
// and the monthly limit for ads. Counting is in calc.js; settings live in this browser only and never go to Uzum.
import { S, render, dtable, col, C_NAME, head, updated, errBanner, expType, shopOf, needBtn } from './app.js?v=43';
import { pickName, pickCol, pickBar, draftCards } from './draft.js?v=43';
import { slotsCard } from './slots.js?v=43';
import { ownStockCard, ownTodo } from './ownstock.js?v=43';
import * as C from './calc.js?v=43';
import { esc, fs, fp, plural, dateDM, dateLong, ico, toast, ask, moneyFields } from './ui.js?v=43';

const TERMS = [1, 3, 7, 14, 21, 30, 60, 90]; // days to choose from in «Когда заказывать»
const DAY = C.DAY, AHEAD = 60; // orders further than AHEAD days away are not listed: the pace of sales will change by then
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
  if (!list.length) return `<section class="card"><div class="chead"><h2>Ваши расходы</h2>${add}</div><span class="t2">Аренда, зарплата, налог, упаковка — то, чего Uzum не знает. Добавьте их, и Hisob покажет, сколько остаётся после всех расходов.</span>${note}</section>`;
  const line = (label, v, { sub = '', tot = false, cls = '', btn = '' } = {}) => `<div class="row" style="gap:12px;padding:10px 8px;border-top:${tot ? '2px solid var(--line2)' : '1px solid var(--line)'}"><span class="col grow" style="gap:1px"><b style="font-weight:${tot ? 800 : 600}">${label}</b>${sub ? `<span class="muted" style="font-size:13px">${sub}</span>` : ''}</span><b class="num ${cls}" style="flex:none${tot ? ';font-weight:800;font-size:17px' : ''}">${v}</b>${btn}</div>`;
  const edit = c => `<button class="btn ghost sm" style="flex:none" data-money-act="cost" data-id="${esc(c.id)}" title="Изменить или удалить" aria-label="Изменить расход «${esc(c.name)}»">${ico('pencil', 16)}</button>`;
  const rows = list.slice().sort((a, b) => b.sum - a.sum).map(({ c, sum: v }) => line('− ' + esc(c.name), fs(-v), { sub: esc(costSub(c)), btn: edit(c) })).join('');
  const r = !m.a.noPurchaseUnits ? C.roi(left, m.a.purchase) : null;
  return `<section class="card"><div class="chead"><h2>После ваших расходов</h2>${add}</div><div class="col">
${line('Чистая прибыль', fs(m.a.net), { sub: 'до ваших расходов' })}${rows}
${line('= Остаётся вам', `${fs(left)} сум`, { tot: true, cls: left < 0 ? 'apr' : 'gain', sub: [m.a.revenue ? `${fp(left / m.a.revenue * 100)} выручки` : '', r !== null ? `ROI ${fp(r, 0)}` : ''].filter(Boolean).join(' · ') })}</div>
${note}<span class="foot">Месячные расходы делятся поровну на дни месяца, сегодняшний день считается целиком. Плитка «Чистая прибыль» и график показывают прибыль до этих расходов.</span></section>`;
}
// One line under the tiles of «Сводка», only when there are own costs.
export function ownCostsLine(from, to, net) {
  const { list, sum } = ownCosts(from, to);
  if (!list.length) return '';
  const left = net - sum;
  return `<div class="hintline">${ico('info', 16)}<span>После ваших расходов (${fs(sum)} сум) остаётся <b class="${left < 0 ? 'apr' : 'gain'}">${fs(left)} сум</b>. <a href="#finance">Подробнее</a></span></div>`;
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

function editCost(id) {
  const old = C.costs.all().find(c => c.id === id), now = Date.now();
  const c = old || { kind: 'month', name: '', amount: '', from: C.monthStart(now), to: null, shop: oneShop() ? 'all' : S.shopSel };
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
    if (await ask('Удалить расход?', `«${esc(old.name)}» пропадёт из всех периодов, и прошлых тоже. Если он просто закончился, лучше укажите дату «По».`, [{ t: 'Отмена', v: '' }, { t: 'Удалить', v: 'ok', kind: 'pri' }]) !== 'ok') return;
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
// The seller's own warehouse counts as stock too. FBS goods lie there as well, so of the two numbers the larger one is taken.
function withOwn(s, e) {
  const own = C.ownStock.get(s.skuId); if (!e || own <= s.stockFbs) return e;
  const stock = s.stockFbo + own; return { ...e, stock, days: e.perDay > 0 ? stock / e.perDay : null };
}
export function stockRows(now = S.now || Date.now()) {
  const st = supply(), orders = [], held = [], last = new Map();
  for (const it of S.fin) { if (it.status === 'CANCELED' || !it._sku) continue; const t = C.toMs(it.date ?? it.dateIssued); if (t && t > (last.get(it._sku) || 0)) last.set(it._sku, t); }
  for (const s of S.skus) {
    const e = withOwn(s, S.econ.get(s.skuId)), st30 = S.stats30.get(C.skuKey(s.skuId)), units = st30 ? st30.units : 0;
    const o = s.blocked ? null : C.reorder(e, st, now), h = C.stockMoney(s, e, units);
    if (o) orders.push({ ...forTable(s), e, ...o });
    if (h) held.push({ ...forTable(s), e, units, last: last.get(s) || null, ...h });
  }
  return { st, orders, held };
}
export function pageStock() {
  const { st, orders: all, held } = stockRows(), orders = all.filter(o => o.date <= C.startOfDay(S.now) + AHEAD * DAY), later = all.length - orders.length, sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
  const due = orders.filter(o => o.due), slow = held.filter(h => h.slow), noP = held.filter(h => h.value === null), dueNoP = due.filter(o => o.cost === null);
  const total = sum(held, h => h.value), slowSum = sum(slow, h => h.value);
  const kpi = (l, v, u, s) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}${u ? ` <small class="muted">${u}</small>` : ''}</span><span class="muted" style="font-size:14px">${s}</span></div>`;
  const kpis = `<div class="kpis">${kpi('Денег в остатках', fs(total), 'сум', `${fs(sum(held, h => h.stock))} шт по закупке`)}${kpi('Из них в неликвиде', `<span class="${slowSum ? 'apr' : ''}">${fs(slowSum)}</span>`, 'сум', `${fs(slow.length)} ${skuWord(slow.length)}${total ? ` · ${fp(slowSum / total * 100, 0)}` : ''}`)}
${kpi('Пора заказать', fs(due.length), skuWord(due.length), `при доставке ${st.lead} ${dayWord(st.lead)}`)}${kpi('Нужно на заказ', fs(sum(due, o => o.cost)), 'сум', dueNoP.length ? `без ${fs(dueNoP.length)} ${plural(dueNoP.length, 'позиции', 'позиций', 'позиций')} без закупки` : `на ${st.cover} ${dayWord(st.cover)} продаж`)}</div>`;
  const need = noP.length ? `<div class="warnline"><span><b>Нет закупки у ${fs(noP.length)} ${plural(noP.length, 'позиции', 'позиций', 'позиций')} с остатком</b> — эти деньги в сумму не вошли.</span><a class="btn ghost sm" href="#products" data-filter="nopurchase">Указать закупку</a></div>` : '';
  const when = o => (o.due ? `<b class="apr">сегодня</b>${o.gap && o.e.stock > 0 ? `<br><span class="muted" style="font-size:12px">не хватит на ${o.gap} ${plural(o.gap, 'день', 'дня', 'дней')}</span>` : ''}` : dateLong(o.date));
  const rate = o => (Math.round(o.e.perDay * 10) / 10 || '<0,1').toString().replace('.', ','), sub = t => `<br><span class="muted" style="font-size:12px">${t}</span>`;
  const oCols = [pickName(), col('stock', 'Остаток, шт', o => o.e.stock, o => `${fs(o.e.stock)}${sub(`${rate(o)} в день`)}`, { title: 'Ниже: сколько продаётся в день, в среднем за 30 дней' }),
    col('days', 'Хватит', o => o.e.days, o => (o.e.stock <= 0 ? '<span class="apr">закончился</span>' : `${fs(Math.round(o.e.days))} дн.`), { d: 'asc' }), col('date', 'Заказать', o => o.date + o.e.days / 1e3, when, { d: 'asc' }),
    col('qty', 'Сколько, шт', o => o.qty), col('cost', 'Сумма, сум', o => o.cost, o => (o.cost === null ? needBtn(o.sku) : fs(o.cost))), pickCol];
  // one field: a day at a time by hand, or a usual term from the list behind the arrow inside it
  const inp = (k, v, l) => `<div class="row" style="gap:8px"><span class="t2" style="font-size:14px">${l}</span><span class="dayfield"><input class="input num-in" type="number" min="${k === 'lead' ? 0 : 1}" max="365" step="1" inputmode="numeric" data-money-in="${k}" value="${v}" aria-label="${l}"><span class="dayarrow">${ico('chevd', 16)}<select data-money-in="${k}" aria-label="${l}: выбрать из списка">${TERMS.includes(v) ? '' : `<option value="${v}" selected hidden>${v}</option>`}${TERMS.map(n => `<option value="${n}"${n === v ? ' selected' : ''}>${n} ${plural(n, 'день', 'дня', 'дней')}</option>`).join('')}</select></span></span></div>`;
  const orderCard = `<section class="card"><div class="chead"><h2>Когда заказывать</h2></div><div class="row wrap" style="gap:10px 24px">${inp('lead', st.lead, 'Доставка от поставщика, дней')}${inp('cover', st.cover, 'Заказывать на, дней')}</div>
${orders.length ? pickBar(orders) + dtable('restock', oCols, orders, { sort: { k: 'date', dir: 'asc' }, hl: o => o.due }) : `<div class="empty">${later ? `В ближайшие ${AHEAD} дней заказывать ничего не нужно` : 'За 30 дней продаж нет — считать не из чего'}</div>`}
<span class="foot">${st.own ? '' : '<b>Сейчас стоит примерный срок 14 дней: впишите свой.</b> '}Дата = когда закончится остаток (Uzum и ваш склад) минус срок доставки. Количество = продажи в день × дни. То, что уже заказано или едет на склад, сюда не входит.${orders.length && later ? ` Ещё ${fs(later)} ${skuWord(later)} можно не заказывать в ближайшие ${AHEAD} дней.` : ''}</span></section>`;
  const why = h => [h.idle ? '<span class="apr">нет продаж 30 дней</span>' : `<span class="apr">хватит на ${fs(Math.round(h.e.days))} дн.</span>`, h.last ? `последняя продажа ${dateDM(h.last)}` : `не продавался с ${dateDM(S.loadedFrom || Date.now())}`].join('<br>');
  const sCols = [C_NAME, col('stock', 'Остаток, шт', h => h.stock), col('buy', 'Закупка, сум', h => h.e.purchase, h => (h.e.purchase === null ? needBtn(h.sku) : fs(h.e.purchase))), col('value', 'Заморожено, сум', h => h.value, h => (h.value === null ? '—' : `<b>${fs(h.value)}</b>`)),
    col('units', 'Продано за 30 дней', h => h.units), col('why', 'Почему', h => (h.idle ? Infinity : h.e.days), why, { r: 0 })];
  const slowCard = `<section class="card"><div class="chead"><h2>Неликвид</h2><span class="muted">${fs(slow.length)} ${skuWord(slow.length)}</span></div>
${slow.length ? dtable('slow', sCols, slow, { sort: { k: 'value', dir: 'desc' }, total: ['<b>Итого</b>', fs(sum(slow, h => h.stock)), '', fs(slowSum), fs(sum(slow, h => h.units)), ''] }) : '<div class="empty">Залежавшихся товаров нет</div>'}
<span class="foot">Сюда попадает товар с остатком, который не продавался 30 дней или при нынешних продажах лежит дольше ${C.SLOW_DAYS} дней. Новый товар, который только приехал на склад, тоже может оказаться здесь.</span></section>`;
  return `${head('Остатки', updated())}${errBanner(['products', 'finance'])}${kpis}${need}${orderCard}${draftCards()}${slotsCard()}${ownStockCard()}${slowCard}`;
}

// ---------------- monthly limit for ads ----------------
const LIMIT = 'hisob.adlimit', AD_TYPES = ['Буст заказов', 'Реклама', 'Продвижение'];
export function adMonth(now = S.now || Date.now()) {
  const from = C.monthStart(now), spent = C.expenseRows(S.payments, from, now + 1, S.finIdx).filter(r => AD_TYPES.includes(expType(r.source, r.code))).reduce((s, r) => s + r.cost, 0);
  const limit = Number(read(LIMIT, {})[S.shopSel]) || null, passed = C.dayOfMonth(now), days = C.daysInMonth(now);
  return { from, spent, limit, share: limit ? spent / limit * 100 : null, forecast: passed >= 3 ? spent / passed * days : null };
}
export function adLimitCard() {
  const a = adMonth(), btn = `<button class="btn ghost sm" data-money-act="limit">${a.limit ? 'Изменить лимит' : 'Поставить лимит'}</button>`;
  const lvl = a.share === null ? '' : a.share >= 100 ? 'crit' : a.share >= 80 ? 'warn' : 'ok';
  const text = a.limit === null ? 'Поставьте лимит на месяц — Hisob предупредит на «Сводке», когда потратите 80%.' : a.share >= 100 ? `<b class="apr">Лимит превышен на ${fs(a.spent - a.limit)} сум.</b>` : `Осталось <b>${fs(a.limit - a.spent)} сум</b>.${a.forecast !== null && a.forecast > a.limit ? ` <span class="apr">С такой скоростью к концу месяца выйдет около ${fs(a.forecast)} сум.</span>` : ''}`;
  return `<section class="card"><div class="chead"><h2>Реклама в этом месяце</h2>${btn}</div><div class="row wrap" style="gap:8px 12px;align-items:baseline"><b class="num bignum">${fs(a.spent)}</b><span class="muted">${a.limit ? `из ${fs(a.limit)} сум · ${fp(a.share, 0)}` : 'сум'}</span></div>
${a.limit ? `<span class="w-track meter ${lvl}"><i style="width:${Math.max(2, Math.min(100, a.share)).toFixed(0)}%"></i></span>` : ''}<span class="t2">${text}</span>
<span class="foot">По списаниям Uzum с ${dateLong(a.from)}. «Буст заказов» списывается, когда покупатель получил товар, поэтому часть расхода приходит позже. Сам Hisob рекламу не выключает.</span></section>`;
}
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
  if (a.share !== null && a.share >= 80) out.push([ico('tag', 20, 'var(--apr)'), a.share >= 100 ? 'Лимит рекламы превышен' : `Потрачено ${fp(a.share, 0)} лимита рекламы`, `${fs(a.spent)} из ${fs(a.limit)} сум в этом месяце`, '#ads']);
  if (supply().own) { // only with the seller's own delivery time: a guess is no reason to call for action
    const due = stockRows().orders.filter(o => o.due && o.e.stock > 0);
    if (due.length) out.push([ico('refresh', 20, 'var(--gain)'), `Пора заказать у поставщика: ${fs(due.length)} ${skuWord(due.length)}`, due.sort((x, y) => x.e.days - y.e.days).slice(0, 2).map(o => esc(o.title)).join('; '), '#stock']);
  }
  out.push(...ownTodo());
  return out;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-money-act]'); if (!b) return;
  if (b.dataset.moneyAct === 'cost') editCost(b.dataset.id); else if (b.dataset.moneyAct === 'limit') editLimit();
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.moneyIn; if (!k) return;
  const v = Number(e.target.value), min = k === 'lead' ? 0 : 1;
  if (e.target.value === '' || !Number.isInteger(v) || v < min || v > 365) { toast(`Укажите целое число от ${min} до 365`); render(); return; }
  const st = supply();
  localStorage.setItem(SUPPLY, JSON.stringify({ ...(st.own ? { lead: st.lead } : {}), cover: st.cover, [k]: v })); render();
});
