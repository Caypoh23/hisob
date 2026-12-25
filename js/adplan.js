// «Реклама»: what to do with the ads and why. The report itself (which charge belongs to which sale) is in ads.js.
// Uzum's official API has no methods for ads. Hisob says which bid to set; the seller sets it in the cabinet and presses
// «Готово», or the local Hisob server does it (autobid.js, autobid.py). The next charges show whether the new bid is really in force.
// The advice always looks at the last 30 days; the tiles and the table follow the period chosen on the page.
import { S, render, dtable, col, needBtn } from './app.js?v=71';
import { form, field, buttons, adMonth, adBudget, adMonthName } from './money.js?v=71';
import { adsReport, inShopSkus, skusOf, pctTxt, keywordsCard, adProducts } from './ads.js?v=71';
import { auto, autoPill, autoRows, autoFold, marketFold, hoursOn, topList, cabAds, cabDo, isAuto } from './autobid.js?v=71';
import { MODES, shopMode, ownMode, adMode, setMode, adTarget, setAdTarget } from './adrules.js?v=71';
import { lift, hours, TEST, DAYS } from './adlab.js?v=71';
import * as C from './calc.js?v=71';
import { esc, fs, fp, plural, thumb, ico, toast, dateDM, delta } from './ui.js?v=71';

const DAY = C.DAY, LOG = 'hisob.adlog', TOP = 'hisob.adtop', CABINET = 'https://seller.uzum.uz/';
const LOW = 7;        // days of stock: fewer — the goods sell out without ads
const ENOUGH = 21;    // days of stock: more — ads have something to sell
const SILENT = 14;    // days without a single show that sold: the ad is most likely off
const LAG = 5;        // days from a show to the charge (delivery), left out when a bid's effect is counted
const STEP = 3;       // a bid goes up by no more than this at a time
const WAIT = 10;      // days a bid works before the next raise (Uzum: the first figures come in 7–10 days)
const read = key => { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (key, v) => localStorage.setItem(key, JSON.stringify(v.slice(-300)));
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const dayW = n => plural(n, 'день', 'дня', 'дней'), nowT = () => S.now || Date.now();
const about = v => { const a = Math.abs(v), k = 10 ** Math.max(0, Math.floor(Math.log10(a || 1)) - 1); return Math.round(a / k) * k; }; // two digits are enough for an estimate
const d1 = v => (Math.round(v * 10) / 10).toLocaleString('ru-RU');

// ---------------- what to do ----------------
const month = () => { const [f, t] = C.rangeOf({ key: 'd30' }, nowT()); return adsReport(f, t); };
const history = () => adsReport(S.loadedFrom || nowT() - 120 * DAY, nowT() + 1);
// stock and pace of a product: all its variants together, with the seller's own warehouse
export function stockOf(pid) {
  let stock = 0, perDay = 0;
  for (const s of inShopSkus(pid)) { const e = S.econ.get(s.skuId); if (e) { stock += e.stock || 0; perDay += e.perDay || 0; } }
  return { stock, perDay, days: perDay > 0 ? stock / perDay : null };
}
// The changes of the autobid go to the same log: that is how their result is seen. A press is already there.
export function mergeLog(list) {
  const own = read(LOG), have = new Set(own.map(x => x.id)), add = [];
  for (const x of list || []) { const key = `b${x.t}-${x.pid}`; if (!x.trial && x.by === 'auto' && !have.has(key)) add.push({ id: key, t: x.t, pid: String(x.pid), title: x.title, kind: { pause: 'off', resume: 'on' }[x.kind] || 'bid', why: /^товара на/.test(x.why) ? 'stock' : 'auto', from: x.from, to: x.kind === 'resume' ? x.from : x.to, auto: 1 }); }
  if (add.length) write(LOG, [...own, ...add].sort((a, b) => a.t - b.t));
}
const changes = pid => read(LOG).filter(x => String(x.pid) === String(pid) && x.kind !== 'skip');
const lastChange = pid => changes(pid).pop() || null;
const skipped = (pid, now) => read(LOG).some(x => x.kind === 'skip' && String(x.pid) === String(pid) && now - x.t < SILENT * DAY);
// charges for shows after the day of the change: only they are made with the new bid
const chargesAfter = (H, x) => H.charges.filter(c => String(c.productId) === String(x.pid) && c.cost > 0 && c.day >= C.startOfDay(x.t) + DAY * (x.kind === 'off' ? 2 : 1));

const RANK = { loss: 0, off: 1, stock: 2, on: 3, lower: 4, cost: 5, raise: 6 };
export function adPlan(now = nowT()) {
  const R = month(), H = history(), actions = [], state = new Map();
  for (const g of R.products) {
    if (!g.productId) continue;
    const pid = g.productId, st = stockOf(pid), lc = lastChange(pid), add = a => { actions.push({ pid, g, st, ...a }); state.set(pid, a.kind); };
    const after = lc ? chargesAfter(H, lc) : [];
    if (lc && lc.kind === 'off' && !after.length) {
      state.set(pid, 'stopped');
      if (lc.why === 'test') { if (now - lc.t >= (TEST + 1) * DAY) add({ kind: 'on', to: lc.from, text: `Проверка закончилась: ${TEST} дней без рекламы прошли. Включите её обратно, итог ниже, в «Пользе рекламы».` }); else state.set(pid, 'test'); continue; }
      if (lc.why === 'stock' && st.days !== null && st.days >= ENOUGH && !skipped(pid, now)) add({ kind: 'on', to: lc.from, text: `Товар снова на складе: ${fs(st.stock)} шт, хватит на ${fs(st.days)} ${dayW(Math.round(st.days))}.` });
      continue;
    }
    if (lc && lc.kind !== 'off' && !after.length && now - lc.t < SILENT * DAY) { state.set(pid, 'wait'); continue; }
    if (g.lastDay && now - g.lastDay > SILENT * DAY) { state.set(pid, 'silent'); continue; }
    if (skipped(pid, now)) { state.set(pid, 'skipped'); continue; }
    if (g.after === null) { if (g.noPurchase && g.sku) add({ kind: 'cost', text: `На рекламу ушло ${fs(g.spent)} сум, но без закупки не видно, есть ли прибыль.` }); continue; }
    const cur = g.cur, before = g.before / g.pricePer * 100, to = Math.floor(g.goal), left = before - cur * (before / (g.even || before) || 1);
    const save = to => (cur - to) / 100 * g.pricePer * g.soldUnits;
    if (cur === null) continue;
    if (g.goal < 1) {
      const lose = cur > g.even;
      add({ kind: 'off', to: null, save: lose ? Math.min(g.spent, (cur - g.even) / 100 * g.pricePer * g.soldUnits) : 0, text: before <= 0 ? `Товар продаётся в минус и без рекламы: ${fs(g.before)} сум с продажи.` : `Даже без рекламы с продажи остаётся ${pctTxt(before)} цены${lose ? `, а ставка ${pctTxt(cur)}` : `, это меньше ваших ${pctTxt(g.target)}`}.` });
    } else if (adMode(pid) !== 'clear' && st.days !== null && st.stock > 0 && st.days < LOW) add({ kind: 'stock', to: null, text: `Товара осталось на ${fs(Math.max(1, st.days))} ${dayW(Math.max(1, Math.round(st.days)))}. Он продастся и без рекламы.` });
    else if (cur > g.even) add({ kind: 'loss', to, save: save(to), text: `Ставка ${pctTxt(cur)}, а продажа выходит в ноль уже при ${pctTxt(g.even)}. ${g.after < 0 ? `За 30 дней с каждой продажи теряли в среднем ${fs(-g.after)} сум.` : `При ней с каждой продажи теряете около ${fs((cur - g.even) / 100 * g.pricePer)} сум.`}` });
    else if (cur - g.goal >= 0.5) add({ kind: 'lower', to, save: save(to), text: `При ставке ${pctTxt(cur)} вам остаётся ${pctTxt(Math.max(0, left))} цены, а вы хотите ${pctTxt(g.target)}.` });
    else if (adMode(pid) !== 'profit' && Math.floor(g.goal) - cur >= 2 && (st.days === null ? st.stock > 0 : st.days >= ENOUGH) && !(lc && now - lc.t < WAIT * DAY)) add({ kind: 'raise', to: Math.min(Math.floor(g.goal), Math.floor(cur) + STEP), text: `Вам остаётся ${pctTxt(left)} цены${st.days === null ? '' : `, товара на ${fs(st.days)} ${dayW(Math.round(st.days))}`}. Если нужно больше заказов, ставку можно поднять, потолок ${Math.floor(g.goal)}%.` });
    else state.set(pid, 'ok');
  }
  // what the autobid does itself is not advice; a product it has just switched off comes back by itself
  const mine = actions.filter(a => { const l = lastChange(a.pid); if (a.kind === 'cost' || !(isAuto(a.pid) || (a.kind === 'on' && l && l.auto))) return true; state.set(a.pid, 'auto'); return false; });
  actions.splice(0, actions.length, ...mine);
  actions.sort((a, b) => RANK[a.kind] - RANK[b.kind] || (b.save || 0) - (a.save || 0) || b.g.spent - a.g.spent);
  return { R, actions, state };
}
const URGENT = ['loss', 'off', 'stock'];
// a line for «Нужно сделать» on «Сводка»
export function adTodo() {
  if (!S.payments || !S.payments.length) return [];
  const bad = adPlan().actions.filter(a => URGENT.includes(a.kind)); if (!bad.length) return [];
  return [[ico('tag', 20, 'var(--apr)'), `Поправьте рекламу: ${fs(bad.length)} ${plural(bad.length, 'товар', 'товара', 'товаров')}`, bad.slice(0, 2).map(a => esc(a.g.title)).join('; '), '#ads']];
}

// What is left of the price after everything but ads, in the weakest variant in stock. null: some variant has no purchase
// price; undefined: nothing in stock with a price.
function roomOf(pid) {
  let logi = 0, n = 0; for (const e of S.econ.values()) if (e.logi) { logi += e.logi; n++; }
  let left = Infinity, price = 0, sku = null;
  for (const s of inShopSkus(pid)) {
    const e = S.econ.get(s.skuId); if (!e || !(e.stock > 0)) continue;
    if (e.unit === null || !e.price) return null;
    const m = (e.unit - (e.logi === null && n ? logi / n : 0)) / e.price * 100; // never sold: the usual delivery cost of this shop
    if (m < left) { left = m; price = e.price; sku = s; }
  }
  return sku ? { left, price, sku } : undefined;
}
// The highest bid that still leaves the seller's share of the price; null when it can't be known.
export function capOf(pid, R = month()) {
  const g = R.products.find(x => String(x.productId) === String(pid));
  if (g && Number.isFinite(g.goal) && g.goal !== null) return Math.floor(g.goal);
  const m = roomOf(pid); return m ? Math.floor(m.left - adTarget(pid)) : null;
}

// The bid at which a sale brings nothing: the autobid looks for the most money below it.
export function evenOf(pid, R = month()) {
  const g = R.products.find(x => String(x.productId) === String(pid)); if (g && Number.isFinite(g.even) && g.even !== null) return g.even;
  const m = roomOf(pid); return m ? m.left : null;
}

// Products without ads that can pay for them: the weakest variant in stock sets the limit of the bid.
export function adStart(R = month(), now = nowT()) {
  const busy = new Set(R.products.map(g => String(g.productId))), by = new Set();
  for (const s of S.skus) { const k = String(s.productId); if (!busy.has(k) && !s.blocked) by.add(k); }
  const out = [];
  for (const pid of by) {
    if (skipped(pid, now) || (lastChange(pid) && now - lastChange(pid).t < 30 * DAY)) continue;
    const st = stockOf(pid); if (!(st.stock > 0) || (st.days !== null && st.days < ENOUGH)) continue;
    const m = roomOf(pid); if (!m || cabAds(pid).some(x => x.status === 'ACTIVE')) continue;
    const { left, price, sku } = m;
    const max = Math.floor(left - adTarget(pid)); if (max < 5) continue;
    out.push({ pid, sku, title: sku.title, left, max, st, price, score: st.stock * price * max / 100 });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------- the page ----------------
export const goods = (sku, title, text = '', extra = '') => { const one = sku && sku.variant && inShopSkus(sku.productId).length === 1 ? ` <span class="muted" style="font-weight:400;font-size:13px">${esc(sku.variant)}</span>` : '', t = `<b class="adname">${esc(title)}${one}</b>`; return `${thumb(sku && sku.image)}<span class="col grow" style="gap:3px;min-width:0">${sku ? `<a class="plink" href="#product/${esc(sku.skuId)}">${t}</a>` : t}${text ? `<span class="t2" style="font-size:14px">${text}</span>` : ''}${extra}</span>`; };
const skipBtn = pid => `<button class="btn ghost sm" data-adp="skip" data-pid="${esc(pid)}" title="Спрятать совет на 14 дней">Не сейчас</button>`;
const VERB = { test: () => `Выключить на ${TEST} дней`, loss: a => `Снизить до ${a.to}%`, lower: a => `Снизить до ${a.to}%`, off: () => 'Выключить', stock: () => 'Выключить', raise: a => `Поднять до ${a.to}%`, on: () => 'Включить снова' };
function actionRow(a) {
  const main = a.kind === 'cost' ? needBtn(a.g.sku, true) : `<button class="btn ${a.kind === 'raise' ? 'ghost' : 'pri'} sm" data-adp="do" data-pid="${esc(a.pid)}">${VERB[a.kind](a)}</button>`;
  return `<div class="adrow">${goods(a.g.sku, a.g.title, a.text, a.save >= 1000 ? `<span class="gain" style="font-size:13px">Сбережёт около ${fs(a.save)} сум в месяц, если заказов будет столько же</span>` : '')}<span class="adbtns">${main}${skipBtn(a.pid)}</span></div>`;
}
export const fold = (key, rows, n) => (rows.length <= n ? rows.join('') : `${rows.slice(0, n).join('')}<details data-keep="${key}"${S.open[key] ? ' open' : ''}><summary class="muted">Ещё ${fs(rows.length - n)}</summary>${rows.slice(n).join('')}</details>`);
function planCard(P) {
  const save = P.actions.reduce((s, a) => s + (a.save || 0), 0), wait = [...P.state.values()].filter(v => v === 'wait').length;
  const b = adBudget(), D = auto.data, own = D && D.signed && D.mode === 'on', stage = own ? D.stage : b && b.stage;
  const month = stage && !own ? `<div class="adrow"><span class="col grow" style="gap:3px"><b class="adname">${stage === 'stop' ? 'Лимит на месяц потрачен' : 'Лимита до конца месяца не хватит'}</b><span class="t2" style="font-size:14px">${stage === 'stop' ? 'Остановите рекламу до нового месяца или поднимите лимит.' : 'Снизьте ставки или поднимите лимит.'}</span></span><span class="adbtns"><button class="btn ghost sm" data-money-act="limit">Изменить лимит</button></span></div>` : '';
  const body = stage === 'stop' && own && !P.actions.length ? '<div class="okline">Лимит потрачен, реклама остановлена до конца месяца. Делать ничего не нужно.</div>' : P.actions.length ? fold('adall', P.actions.map(actionRow), 3)
    : `<div class="okline">${ico('check', 20, 'var(--gain)')}${!P.R.products.some(g => g.productId) ? 'За 30 дней списаний за «Буст заказов» нет. Ниже видно, какие товары стоит рекламировать.' : wait ? `Всё сделано. Ждём результат по ${fs(wait)} ${plural(wait, 'товару', 'товарам', 'товарам')}.` : 'Менять ничего не нужно: реклама укладывается в вашу цель.'}</div>`;
  return `<section class="card"><div class="chead"><h2>Что сделать сегодня</h2><label class="row" style="gap:10px"><span class="muted" style="font-size:14px">Цель</span>${goalSelect()}</label></div>
<span class="muted" style="font-size:14px;margin-top:-8px">${goalText()}${save >= 1000 ? ` Советы ниже сберегут около <b class="gain">${fs(save)} сум</b> в месяц.` : ''}</span><div class="col">${month}${month && !P.actions.length ? '' : body}</div></section>`;
}

const ch = (v, p, good) => (p === null || p === undefined || v === null ? '' : delta(p ? (v - p) / Math.abs(p) * 100 : NaN, good));
const tile = (l, v, sub, d = '') => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span><span class="kd muted">${d}${sub}</span></div>`;
function limitTile() {
  const b = adBudget(), m = adMonthName(nowT()), set = t => `<button class="linkbtn" data-money-act="limit">${t}</button>`;
  if (!b) { const a = adMonth(); return tile(`Реклама за ${m}`, `${fs(a.spent)} <small>сум</small>`, set('Поставить лимит')); }
  const over = b.spent - b.limit, soon = b.forecast !== null && b.forecast > b.limit && over < 0;
  return tile(`Лимит на ${m}`, `${fs(b.spent)} <small>из ${fs(b.limit)}</small>`, `<span class="w-track meter ${b.share >= 100 ? 'crit' : b.share >= 80 ? 'warn' : 'ok'}" style="width:100%"><i style="width:${Math.max(2, Math.min(100, b.share)).toFixed(0)}%"></i></span>${over >= 0 ? `<span class="apr">превышен на ${fs(over)}</span>` : `<span>осталось ${fs(-over)}</span>`}${soon ? `<span class="apr">за месяц выйдет ${fs(b.forecast)}</span>` : ''}${set('Изменить')}`);
}
// The main screen: what was spent, what was earned, how much of the month's limit is left.
function summaryTiles(R, prev) {
  const blind = R.products.filter(g => g.productId && g.after === null && g.noPurchase).length; // their profit is not in the sum
  return `<div class="kpis three">${tile('Потратили', `${fs(R.spend)} <small>сум</small>`, R.drr === null ? '' : `${fp(R.drr, 1)} выручки${prev && prev.drr !== null ? `, было ${fp(prev.drr, 1)}` : ''}`)}${tile('Заработали после рекламы', R.afterTotal === null ? '—' : `<span class="${R.afterTotal < 0 ? 'apr' : ''}">${fs(R.afterTotal)} <small>сум</small></span>`, `${fs(R.adOrders)} ${plural(R.adOrders, 'заказ', 'заказа', 'заказов')} с рекламы${blind ? `<br><a class="apr" href="#products" data-filter="nopurchase">без ${fs(blind)} ${plural(blind, 'товара', 'товаров', 'товаров')} — нет закупки</a>` : ''}`, prev && prev.afterTotal !== null ? ch(R.afterTotal, prev.afterTotal, true) : '')}${limitTile()}</div>`;
}
// What the limit does: it depends on who changes the bids.
function limitNote() {
  const camps = auto.data && auto.data.others && auto.data.others.shops && auto.data.top.some(c => c.status === 'ACTIVE') ? ' «Буст в топ» остановите сами: его кампании общие для всех магазинов кабинета.' : '';
  const b = adBudget(), D = auto.data, st = D && D.signed && D.mode !== 'off' ? D.stage : b && b.stage, on = D && D.signed && D.mode === 'on', left = b && b.tail >= 1000 ? ` Ещё около ${fs(about(b.tail))} сум спишут за уже показанное.` : '';
  if (!b) return '';
  if (st === 'stop') return `<span class="apr">${on ? 'Лимит потрачен, Hisob остановил рекламу до конца месяца.' : 'Лимит потрачен. Пора остановить рекламу до конца месяца.'}</span>${left}${camps}`;
  if (st === 'save') return `<span class="apr">${on ? 'Лимита до конца месяца не хватит, Hisob снизил ставки.' : 'Лимита до конца месяца не хватит. Пора снизить ставки.'}</span>${left}`;
  return on ? 'Если лимита не хватает, Hisob снизит ставки, а когда он кончится, остановит рекламу до нового месяца.' : D && D.mode === 'trial' ? 'В пробном режиме Hisob только покажет, что снизил бы или остановил из-за лимита.' : '';
}
const setRow = (t, sub, right) => `<div class="adset"><span class="col grow" style="gap:4px"><span>${t}</span>${sub ? `<span class="muted" style="font-size:13px">${sub}</span>` : ''}</span>${right}</div>`;
const goalText = () => { const n = new Set(S.skus.map(s => String(s.productId)).filter(p => ownMode(p))).size; return `${MODES[shopMode()].text}${n ? ` Своя цель у ${fs(n)} ${plural(n, 'товара', 'товаров', 'товаров')}.` : ''}`; };
const goalSelect = () => `<select data-adin="mode" aria-label="Цель рекламы">${Object.entries(MODES).map(([k, x]) => `<option value="${k}" ${k === shopMode() ? 'selected' : ''}>${x.t}</option>`).join('')}</select>`;
// Settings that go beyond the goal: the seller's own share, the autopilot of the local server, the monthly limit. None — no card.
function howCard() {
  const own = shopMode() === 'own', note = limitNote(), rows = `${own ? setRow(`Оставлять себе после рекламы: <b class="num">${pctTxt(adTarget())}</b> цены`, 'От этого считаются все советы и потолок ставки', '<button class="btn ghost sm" data-adp="target">Изменить</button>') : ''}${autoRows(own)}${note ? setRow('Лимит на месяц', note, '') : ''}`, pill = autoPill();
  return rows || pill ? `<section class="card adsets"><div class="chead" style="padding-bottom:6px"><h2>Настройки рекламы</h2>${pill}</div>${rows}</section>` : '';
}

// ---------------- the real use ----------------
const L = { good: ['ok', 'Приносит прибыль'], dear: ['bad', 'Дороже, чем приносит'], zero: ['bad', 'Пользы не видно'], unsure: ['idle', 'Разница случайна'], plus: ['ok', 'Добавляет заказы'], none: ['idle', 'Не проверено'] };
const liftNow = () => lift(pid => changes(pid).filter(x => x.kind === 'off').map(x => x.t));
function liftFold(list, P) {
  if (!list.length) return '<div class="empty">Списаний за рекламу пока нет, сравнивать нечего</div>';
  const o = v => `${d1(v)} ${v % 1 ? 'заказа' : plural(v, 'заказ', 'заказа', 'заказов')}`, ord = { dear: 0, zero: 1, good: 2, plus: 3, unsure: 4, none: 5 };
  const text = r => r.kind === 'none' ? (P.state.get(r.pid) === 'test' ? `Реклама выключена для проверки. Итог через ${TEST} дней после выключения.` : r.on < 14 ? `Реклама шла только ${fs(r.on)} ${dayW(r.on)}, этого мало.` : 'Реклама шла почти без перерывов, сравнить не с чем.')
    : `С рекламой ${o(Math.round(r.withAds * 10) / 10)} в день, без неё было бы ${d1(r.without)}. ${r.kind === 'unsure' ? 'Такая разница бывает и сама по себе.' : r.kind === 'zero' ? `Uzum при этом берёт около ${fs(about(r.cost))} сум в день.` : `Uzum засчитал рекламе ${d1(r.claimed)}, на деле она добавила ${d1(r.extra)}.`}`;
  const gain = r => (['good', 'dear'].includes(r.kind) ? `<span class="${r.gain > 0 ? 'gain' : 'apr'}" style="font-size:13px">${r.gain > 0 ? 'Приносит' : 'Забирает'} около ${fs(about(r.gain))} сум в день</span>` : '');
  const row = r => `<div class="adrow">${goods(r.sku, r.title, text(r), gain(r))}<span class="adbtns"><span class="pill ${L[r.kind][0]}">${L[r.kind][1]}</span>${['none', 'unsure'].includes(r.kind) && !r.stopped && P.state.get(r.pid) !== 'test' ? `<button class="btn ghost sm" data-adp="test" data-pid="${esc(r.pid)}">Проверить</button>` : ''}</span></div>`;
  return `<div class="col">${fold('adlift', list.slice().sort((a, b) => ord[a.kind] - ord[b.kind] || (b.cost || 0) - (a.cost || 0)).map(row), 5)}</div>
<span class="foot">Uzum считает своим каждый заказ после показа рекламы, хотя часть людей купила бы и так. Hisob сравнивает дни с рекламой и без неё, с поправкой на сезон по товарам, которые не рекламировались. Дни без товара на складе не учитываются, если это видно по продажам.</span>`;
}
function testAction(pid) {
  const g = month().products.find(x => String(x.productId) === String(pid)) || history().products.find(x => String(x.productId) === String(pid)); if (!g) return;
  doAction(pid, { kind: 'test', pid, g, to: null, text: `${TEST} дней товар продаётся без рекламы, и Hisob сравнит заказы. На это время заказов может стать меньше. Когда срок пройдёт, Hisob напомнит включить рекламу обратно.` });
}

// ---------------- the hours ----------------
const span = (plan, ch) => { // the hours that are such on most days: «19:00–23:00»
  const on = [...Array(24).keys()].map(h => DAYS.filter((_, d) => plan[d * 24 + h] === ch).length >= 4), out = []; const at = h => `${String(h % 24).padStart(2, '0')}:00`;
  if (on.every(Boolean) || !on.some(Boolean)) return ''; const s0 = on.findIndex((v, i) => v && !on[(i + 23) % 24]);
  for (let i = 0; i < 24;) { let j = i; while (j < 24 && on[(s0 + j) % 24]) j++; if (j > i) { out.push(`${at(s0 + i)}–${at(s0 + j)}`); i = j; } else i++; }
  return out.join(' и ');
};
function hoursFold(h) {
  if (!h.ok) return `<div class="empty">${h.why === 'time' ? 'Uzum не передаёт время заказов этого магазина, только день. По часам посчитать нельзя.' : `За 8 недель ${fs(h.n)} ${plural(h.n, 'заказ', 'заказа', 'заказов')}. Чтобы увидеть лучшие часы, нужно от 150.`}</div>`;
  const cell = (d, i) => { const v = h.idx[d][i], k = h.plan[d * 24 + i]; return `<i class="${k === '+' ? 'hi' : k === '-' ? 'lo' : ''}" style="--a:${Math.min(1, v / 2).toFixed(2)}" title="${DAYS[d]}, ${i}:00: ${v >= 1 ? `в ${d1(v)} раза чаще обычного` : `${Math.round(v * 100)}% от обычного`}"></i>`; };
  const up = span(h.plan, '+'), lo = span(h.plan, '-'), on = hoursOn(), D = auto.data, ready = !!D && D.signed;
  const btn = `<button class="btn ${on ? 'ghost' : 'pri'} sm" data-auto="hours">${on ? 'Не учитывать часы' : 'Учитывать часы'}</button>`;
  return `<div class="col" style="gap:14px"><span class="t2" style="font-size:14px">${up ? `Чаще всего покупают <b>${up}</b>.` : 'Ярких часов пик нет.'}${lo ? ` Реже всего ${lo}.` : ''}</span>
<div class="adheat" role="img" aria-label="Заказы по часам и дням недели"><span></span>${[0, 6, 12, 18].map(x => `<small>${x}:00</small>`).join('')}${DAYS.map((n, d) => `<b>${n}</b><span>${[...Array(24).keys()].map(i => cell(d, i)).join('')}</span>`).join('')}</div>
<div class="adsets col">${setRow('Ставки по часам', `${on ? 'Включены. ' : ''}В часы пик ставка на ступень выше, в тихие часы показов вдвое меньше. Выше потолка ставка не поднимается.`, ready ? btn : '')}</div></div>
<span class="foot">По ${fs(h.n)} заказам за ${8} недель, время ташкентское.${ready ? '' : ' Менять ставки по часам может только автоставка, для неё нужен вход в кабинет.'}</span>`;
}

const PILL = { loss: ['bad', 'Снизить ставку'], off: ['bad', 'Выключить'], stock: ['bad', 'Заканчивается'], lower: ['bad', 'Снизить ставку'], cost: ['idle', 'Нет закупки'], raise: ['ok', 'Можно поднять'], on: ['ok', 'Можно включить'], wait: ['idle', 'Ждём результат'], ok: ['ok', 'Хорошо'], stopped: ['idle', 'Выключена'], silent: ['idle', 'Нет показов'], skipped: ['idle', 'Отложено'], auto: ['ok', 'Автоставка'], test: ['idle', 'Идёт проверка'] };
function table(R, P) {
  if (!R.payments) return '<div class="empty">Списаний за рекламу за этот период нет</div>';
  const dash = '<span class="muted">—</span>', est = R.products.reduce((a, g) => a + g.est, 0);
  const pill = g => { const [c, t] = PILL[P.state.get(g.productId)] || ['idle', g.key === 'other' ? 'Не Буст' : g.verdict.tag]; return g.productId ? `<button class="pill ${c} adpill" data-adp="info" data-pid="${esc(g.productId)}" title="Подробнее">${esc(t)}${ico('chev', 12)}</button>` : `<span class="pill ${c}">${esc(t)}</span>`; };
  const cols = [col('name', 'Товар', g => g.title, g => `<span class="pname">${goods(g.sku, g.title)}</span>`, { r: 0, d: 'asc' }), col('spent', 'Потрачено, сум', g => g.spent),
    col('orders', 'Заказы с рекламы', g => g.orders, g => (g.orders === null ? dash : `${fs(g.orders)}${g.share === null ? '' : ` <span class="muted">(${fp(g.share, 0)})</span>`}`), { drop: 9, title: 'В скобках доля от всех заказов товара' }),
    col('bid', 'Ставка', g => g.cur, g => (g.cur === null ? dash : fp(g.cur, 1)), { drop: 7, title: 'Последняя ставка, по которой Uzum списал деньги в этом периоде' }),
    col('after', 'Прибыль с продажи после рекламы, сум', g => g.after, g => (g.after === null ? dash : `<b class="${g.after < 0 ? 'apr' : ''}">${fs(g.after)}</b> <span class="muted">(${fp(g.after / g.pricePer * 100, 0)})</span>`), { title: 'Выплата Uzum минус закупка минус реклама, на 1 шт. В скобках доля от цены' }),
    col('do', 'Вывод', g => { const k = P.state.get(g.productId); return k in RANK ? RANK[k] : 9; }, pill, { d: 'asc', w: 1 })];
  return `${dtable('adprod', cols, R.products, { sort: { k: 'spent', dir: 'desc' }, lim: 10, total: ['<b>Итого</b>', fs(R.spend), fs(R.adOrders), '', '', ''] })}
<span class="foot">Эти деньги уже вычтены в «Расходах Uzum» и в чистой прибыли. Uzum списывает их, когда покупатель получил товар, поэтому свежие заказы приходят позже.${R.otherSpend ? ' «Другая реклама Uzum»: списания без товара, например «Буст в топ».' : ''}${est ? ` Для ${fs(est)} ${plural(est, 'списания', 'списаний', 'списаний')} продажа старше загруженных данных, прибыль оценена.` : ''}</span>`;
}

function startCard(list) {
  if (!list.length) return '';
  const row = x => `<div class="adrow">${goods(x.sku, x.title, `${x.st.days === null ? `За 30 дней не продавался, в наличии ${fs(x.st.stock)} шт` : `Запас на ${fs(x.st.days)} ${dayW(Math.round(x.st.days))}`}. Ставка не выше <b>${x.max}%</b>.`)}<span class="adbtns"><button class="btn ghost sm" data-adp="start" data-pid="${esc(x.pid)}">Включить</button>${skipBtn(x.pid)}</span></div>`;
  return `<div class="col">${fold('adstart', list.slice(0, 20).map(row), 3)}</div>
<span class="foot">Здесь товары с запасом от ${ENOUGH} дней, у которых и после рекламы останется ${pctTxt(adTarget())} цены. Первыми те, где в запасе больше всего прибыли.</span>`;
}

// How the product did before and after a change of the bid: orders and money a day, by the day of the show.
export function changeResult(x, H = history(), now = nowT()) {
  const after = chargesAfter(H, x), days = (now - x.t) / DAY;
  if (x.kind === 'off') return after.length ? { bad: 1, text: 'Списания за новые показы ещё идут. Проверьте, выключена ли реклама в кабинете.' } : { text: days < SILENT ? 'Новых показов пока не видно' : 'Реклама выключена' };
  if (!after.length) return { text: days < SILENT ? 'Списаний по новой ставке ещё нет' : 'Заказов с рекламы за это время не было' };
  const last = after.slice().sort((a, b) => b.day - a.day || b.t - a.t)[0], next = changes(x.pid).find(y => y.t > x.t);
  if (!next && last.pct && x.to && Math.abs(last.pct - x.to) >= 0.5) return { bad: 1, text: `Uzum списывает ${pctTxt(last.pct)}, а не ${pctTxt(x.to)}. Проверьте ставку в кабинете.` };
  const f0 = Math.max(S.loadedFrom || 0, C.startOfDay(x.t) - 14 * DAY), t0 = C.startOfDay(x.t), f1 = t0 + DAY, t1 = Math.min(next ? C.startOfDay(next.t) : Infinity, C.startOfDay(now) - LAG * DAY);
  const n0 = (t0 - f0) / DAY, n1 = (t1 - f1) / DAY;
  if (x.kind === 'start' || n0 < 7) return { text: `Работает: ${fs(after.length)} ${plural(after.length, 'заказ', 'заказа', 'заказов')} с рекламы` };
  if (n1 < 7) return next ? { text: 'Ставку поменяли раньше, чем набрались данные' } : { text: `Новая ставка работает. Сравнение через ${fs(Math.ceil(7 - n1))} ${dayW(Math.ceil(7 - n1))}` };
  const sum = (f, t, n) => { const l = H.charges.filter(c => String(c.productId) === String(x.pid) && c.cost > 0 && c.day >= f && c.day < t), ok = l.every(c => c.before !== null && c.before !== undefined); return { orders: l.length / n, profit: ok ? l.reduce((s, c) => s + c.before - c.cost, 0) / n : null }; };
  const a = sum(f0, t0, n0), b = sum(f1, t1, n1);
  return { bad: a.profit !== null && b.profit !== null && b.profit < a.profit, good: a.profit !== null && b.profit !== null && b.profit > a.profit, before: a, after: b, text: `Заказов в день: ${d1(a.orders)} → ${d1(b.orders)}${a.profit !== null && b.profit !== null ? `. Остаётся в день: ${fs(a.profit)} → ${fs(b.profit)} сум` : ''}` };
}
function logCard() {
  const list = read(LOG).filter(x => x.kind !== 'skip' && skusOf(x.pid).length).reverse(); if (!list.length) return '';
  const H = history(), what = x => (x.kind === 'off' ? 'выключили' : x.kind === 'start' || x.kind === 'on' ? `включили, ставка ${pctTxt(x.to)}` : `ставка ${x.from ? pctTxt(x.from) + ' → ' : ''}${pctTxt(x.to)}`);
  const row = x => { const r = changeResult(x, H); return `<div class="adrow one"><span class="muted num" style="flex:none;width:58px;font-size:14px">${dateDM(x.t)}</span><span class="col grow" style="gap:3px;min-width:0"><b class="adname">${esc(x.title)}: ${what(x)}</b><span class="${r.bad ? 'apr' : r.good ? 'gain' : 'muted'}" style="font-size:14px">${r.text}</span></span><button class="btn ghost sm" data-adp="unlog" data-id="${esc(x.id)}" title="Убрать запись" aria-label="Убрать запись">${ico('trash', 16)}</button></div>`; };
  return `<div class="col">${fold('adlog', list.map(row), 4)}</div>`;
}

// ---------------- «Буст в топ» ----------------
// The official API gives no figures of these campaigns. The local server reads them in the cabinet (topList); the check for one
// product takes four numbers typed by the seller.
export function topCheck({ shows, clicks, orders, spend }, { price, before, boost = 0 }, target = adTarget()) {
  const room = before - (target + boost) / 100 * price, per = v => (v > 0 && Number.isFinite(v) ? v : null); // money one order may cost
  const cpc = per(spend / clicks), cpo = per(spend / orders), cr = clicks ? orders / clicks * 100 : null;
  const out = { ctr: shows ? clicks / shows * 100 : null, cr, cpc, cpo, cpm: per(spend / shows * 1000), room, maxCpm: shows && orders && room > 0 ? Math.floor(room * orders / shows * 1000 / 100) * 100 : null, needCr: cpc && room > 0 ? cpc / room * 100 : null, profit: orders * (before - boost / 100 * price) - spend };
  if (room <= 0) return { ...out, kind: 'bad', title: 'Выключить', text: 'На рекламу этого товара денег нет: с продажи остаётся меньше вашей цели и без неё.' };
  if (clicks < 100 && !(orders && cpo <= room)) return { ...out, kind: 'idle', title: 'Подождать', text: `Мало данных: ${fs(clicks)} ${plural(clicks, 'клик', 'клика', 'кликов')}. Выводы можно делать после 100.` };
  if (!orders) return { ...out, kind: 'bad', title: 'Остановить', text: `${fs(clicks)} ${plural(clicks, 'клик', 'клика', 'кликов')} и ни одного заказа. Проверьте цену, фото, отзывы и ключевые фразы.` };
  if (cpo > before - boost / 100 * price) return { ...out, kind: 'bad', title: 'В минус', text: `Заказ обходится в ${fs(cpo)} сум, а заработать на нём можно ${fs(before - boost / 100 * price)}. Нужно ${d1(out.needCr)} ${plural(Math.ceil(out.needCr), 'заказ', 'заказа', 'заказов')} на 100 кликов, сейчас ${d1(cr)}.` };
  if (cpo > room) return { ...out, kind: 'bad', title: 'Дорого', text: `Заказ обходится в ${fs(cpo)} сум, для вашей цели нужно не больше ${fs(room)}. Снизьте ставку за 1 000 показов до ${fs(out.maxCpm)} сум.` };
  return { ...out, kind: 'ok', title: 'Окупается', text: `Заказ обходится в ${fs(cpo)} сум, можно платить до ${fs(room)}. Ставку за 1 000 показов можно держать до ${fs(out.maxCpm)} сум.` };
}
function topBase(pid) {
  const g = month().products.find(x => String(x.productId) === String(pid)), live = g && g.cur && g.lastDay && nowT() - g.lastDay <= SILENT * DAY ? g.cur : 0;
  const best = inShopSkus(pid).map(s => S.econ.get(s.skuId)).filter(e => e && e.unit !== null && e.price).sort((a, b) => b.perDay - a.perDay)[0];
  return best ? { price: best.price, before: best.unit, boost: live } : null;
}
function topCard(R) {
  const list = read(TOP).filter(x => skusOf(x.pid).length).reverse(), sum = R.otherSpend;
  const row = x => { const b = topBase(x.pid), s = skusOf(x.pid)[0], r = b && topCheck(x, b); return `<div class="adrow">${goods(s, s.title, r ? r.text : 'Укажите закупку товара, и Hisob посчитает, окупается ли кампания.', `<span class="muted" style="font-size:13px">${dateDM(x.t)}: ${fs(x.spend)} сум, ${fs(x.shows)} показов, ${fs(x.clicks)} кликов, ${fs(x.orders)} ${plural(x.orders, 'заказ', 'заказа', 'заказов')}${b && b.boost ? `. Учтён и «Буст заказов» ${pctTxt(b.boost)}` : ''}</span>`)}<span class="adbtns">${r ? `<span class="pill ${r.kind}">${r.title}</span>` : needBtn(s)}<button class="btn ghost sm" data-adp="untop" data-id="${esc(x.id)}" title="Убрать" aria-label="Убрать проверку">${ico('trash', 16)}</button></span></div>`; };
  return `<div class="col" style="gap:14px">${topList()}<span class="t2" style="font-size:14px">Перепишите из кабинета четыре числа по кампании с одним товаром, и Hisob скажет, окупается ли она и какую ставку держать.${sum ? ` За выбранный период списаний без товара: <b>${fs(sum)} сум</b>.` : ''}</span>
<button class="btn pri sm" data-adp="top" style="align-self:flex-start">${ico('plus', 16)}Проверить кампанию</button>${list.length ? `<div class="col">${fold('adtops', list.map(row), 5)}</div>` : ''}</div>`;
}

const part = (key, title, note, body) => (body ? `<details class="diag adfold" data-keep="${key}"${S.open[key] ? ' open' : ''}><summary><b>${title}</b><span class="muted">${note}</span></summary><div class="adbody">${body}</div></details>` : '');
export function adsSection(r = S.range) {
  const now = nowT(), [from, to] = C.rangeOf(r, now), [pf, pt] = C.prevRange(r, now), R = adsReport(from, to), P = adPlan(now);
  const prev = S.loadedFrom && pf >= S.loadedFrom ? adsReport(pf, pt) : null, start = adStart(P.R, now), use = liftNow(), known = use.filter(x => !['none', 'unsure'].includes(x.kind)), h = hours(), log = read(LOG).filter(x => x.kind !== 'skip' && skusOf(x.pid).length).length, n = R.products.filter(g => g.productId).length;
  const items = v => `${fs(v)} ${plural(v, 'товар', 'товара', 'товаров')}`;
  return `${summaryTiles(R, prev)}${planCard(P)}${howCard()}<section class="card"><div class="chead"><h2>По товарам</h2><span class="muted">${n ? items(n) : 'списаний нет'}</span></div>${table(R, P)}</section><section class="card adfolds">${autoFold()}
${part('aduse', 'Польза рекламы', known.length ? `проверено ${fs(known.length)} из ${fs(use.length)}` : 'что она добавила на деле', liftFold(use, P))}
${part('adhours', 'Когда покупают', h.ok ? (hoursOn() ? 'ставки по часам включены' : span(h.plan, '+') || 'по часам и дням') : 'мало данных', hoursFold(h))}${marketFold()}
${part('adstartc', 'Кого рекламировать', start.length ? `${items(start.length)} без рекламы` : '', startCard(start))}${part('adlogc', 'Что меняли и что вышло', fs(log), logCard())}${part('adtop', 'Буст в топ', 'окупается ли кампания', topCard(R))}${keywordsCard()}</section>`;
}

// ---------------- dialogs ----------------
const steps = l => `<ol class="adsteps">${l.map(x => `<li>${x}</li>`).join('')}</ol>`;
const cab = `<a class="btn ghost sm" href="${CABINET}" target="_blank" rel="noopener">Открыть кабинет Uzum</a>`;
const bidOf = fd => Number(String(fd.get('bid')).replace(',', '.').replace(/[\s%]/g, ''));
const save = x => { write(LOG, [...read(LOG), { id: id(), t: Date.now(), ...x }]); render(); };
const done = 'Готово';
// With a sign-in to the cabinet the change is one press: it is made there, and only then it is written down.
const direct = (d, pid, run) => {
  if (!cabAds(pid).length) return; const ok = d.querySelector('button[value="ok"]'); if (!ok) return;
  const st = d.querySelector('.adsteps'), nm = document.createElement('b'), lb = d.querySelector('label .muted'); nm.textContent = cabAds(pid)[0].title; st.replaceWith(nm); if (lb) lb.textContent = 'Новая ставка, %'; ok.type = 'button'; ok.removeAttribute('value'); ok.textContent = 'Сделать в кабинете';
  ok.addEventListener('click', async () => { const f = new FormData(d.querySelector('form')), err = d.querySelector('.err'); ok.disabled = true; err.textContent = ''; const e = await run(f); ok.disabled = false; if (e) err.textContent = e; else { d.close(); d.remove(); render(); } });
};
const okText = (d, t = done) => { const b = d.querySelector('button[value="ok"]'); if (b) b.textContent = t; };
function doAction(pid, a = adPlan().actions.find(x => String(x.pid) === String(pid))) {
  if (!a) return;
  const off = ['off', 'stock', 'test'].includes(a.kind), name = `<b>${esc(a.g.title)}</b> <button type="button" class="chip" data-act="copy" data-v="${esc(a.pid)}">ID ${esc(a.pid)} ${ico('copy', 14)}</button>`;
  const d = form(`<h2 class="h2">${VERB[a.kind](a)}</h2><span class="t2">${a.text}</span>${steps([`Откройте «Продвижение» в кабинете Uzum. ${cab}`, `Найдите товар: ${name}`, off ? 'В столбце «Продвижение» переключите на «Отключено».' : a.kind === 'on' ? 'В столбце «Продвижение» включите рекламу и проверьте ставку.' : `Нажмите карандаш в столбце «Ставка» и поставьте <b>${a.to}%</b>.`])}${off ? '' : field('Какую ставку поставили, %', `<input class="input num-in" name="bid" inputmode="decimal" autocomplete="off" value="${a.to ?? ''}">`)}
<span class="muted" style="font-size:13px">${off ? 'За уже сделанные заказы Uzum ещё спишет по старой ставке.' : a.kind === 'loss' || a.kind === 'lower' ? 'Если Uzum не даёт поставить так мало, это меньше минимума категории. Тогда выгоднее выключить рекламу.' : 'Результат будет виден через 7–10 дней.'}</span>${buttons()}`, fd => {
    const to = off ? null : bidOf(fd); if (!off && !(to > 0 && to < 100)) return 'Укажите ставку от 1 до 99%.';
    save({ pid: a.pid, title: a.g.title, kind: off ? 'off' : a.kind === 'on' ? 'on' : 'bid', why: a.kind, from: a.g.cur, to }); toast('Записано. Hisob проверит по следующим списаниям'); return '';
  }); okText(d);
  direct(d, a.pid, async fd => {
    const to = off ? null : bidOf(fd); if (!off && !(to > 0 && to < 100)) return 'Укажите ставку от 1 до 99%.';
    let e = ''; if (a.kind === 'on') e = await cabDo(a.pid, 'resume'); if (!e) e = off ? await cabDo(a.pid, 'pause') : await cabDo(a.pid, 'bid', to);
    if (e) return e; save({ pid: a.pid, title: a.g.title, kind: off ? 'off' : a.kind === 'on' ? 'on' : 'bid', why: a.kind, from: a.g.cur, to }); toast('Готово, изменение в кабинете'); return '';
  });
}
function startAction(pid) {
  const x = adStart().find(y => String(y.pid) === String(pid)); if (!x) return;
  const d = form(`<h2 class="h2">Включить рекламу</h2><span class="t2">С продажи остаётся ${pctTxt(x.left)} цены, это ${fs(x.left / 100 * x.price)} сум. Чтобы сохранить ваши ${pctTxt(adTarget(pid))}, ставка должна быть не выше <b>${x.max}%</b>.</span>${steps([`Откройте «Продвижение» в кабинете Uzum. ${cab}`, `Найдите товар: <b>${esc(x.title)}</b> <button type="button" class="chip" data-act="copy" data-v="${esc(x.pid)}">ID ${esc(x.pid)} ${ico('copy', 14)}</button>`, `Включите «Буст заказов» и оставьте ставку, которую предложит Uzum. Это минимум категории. Если он выше ${x.max}%, не включайте.`])}${field('Какую ставку поставили, %', '<input class="input num-in" name="bid" inputmode="decimal" autocomplete="off">')}${buttons()}`, fd => {
    const to = bidOf(fd); if (!(to > 0 && to < 100)) return 'Укажите ставку от 1 до 99%.';
    save({ pid: x.pid, title: x.title, kind: 'start', from: null, to }); toast(to > x.max ? `Записано. Ставка выше ${x.max}%: останется меньше вашей цели` : 'Записано'); return '';
  }); okText(d);
}
function editTarget() {
  const d = form(`<h2 class="h2">Сколько оставлять себе</h2><span class="t2">Процент цены, который должен остаться после комиссии, логистики, закупки и рекламы. Чем он больше, тем ниже ставки посоветует Hisob.</span>${field('Процент цены', `<input class="input num-in" name="bid" inputmode="decimal" autocomplete="off" value="${String(adTarget()).replace('.', ',')}">`)}<span class="muted" style="font-size:13px">0 значит, что реклама может работать в ноль.</span>${buttons()}`, fd => {
    const v = bidOf(fd); if (String(fd.get('bid')).trim() === '' || !(v >= 0 && v <= 90)) return 'Укажите от 0 до 90%.';
    setAdTarget(v); render(); toast('Сохранено, советы пересчитаны'); return '';
  }); d.querySelector('input').select();
}
function info(pid) {
  const [f, t] = C.rangeOf(S.range, nowT()), g = adsReport(f, t).products.find(x => String(x.productId) === String(pid)); if (!g) return;
  const st = stockOf(pid), line = (l, v) => (v === null || v === undefined ? '' : `<div class="row" style="justify-content:space-between;gap:16px;padding:9px 0;border-top:var(--hair) solid var(--line2)"><span class="t2">${l}</span><b class="num" style="text-align:right">${v}</b></div>`), sum = v => (v === null ? null : `${fs(v)} сум`), lim = v => (v === null ? null : v < 0 ? 'нет' : pctTxt(v));
  const d = form(`<h2 class="h2">${esc(g.title)}</h2><div class="col">${line('Потрачено', sum(g.spent))}${line('Выручка с рекламы', sum(g.adRevenue))}${line('Прибыль с продажи до рекламы', sum(g.before))}${line('Прибыль с продажи после рекламы', sum(g.after))}${line('Всего осталось после рекламы', sum(g.afterSum))}${line('Последняя ставка', lim(g.cur))}${line('Средняя за период', lim(g.bid))}${line('Ставка без убытка', lim(g.even))}${line(`Ставка, чтобы осталось ${pctTxt(g.target)}`, lim(g.goal))}${line('Списания за возвращённые заказы', g.returned ? `${fs(g.returned)} на ${fs(g.retCost)} сум` : null)}${line('Нет закупки у заказов', g.noPurchase || null)}${line('Запас', st.days === null ? `${fs(st.stock)} шт` : `${fs(st.stock)} шт на ${fs(st.days)} ${dayW(Math.round(st.days))}`)}</div>${field('Цель для этого товара', `<select data-adin="pmode" data-pid="${esc(pid)}"><option value="">Как у всех: ${MODES[shopMode()].t.toLowerCase()}</option>${Object.entries(MODES).filter(([k]) => k !== 'own').map(([k, m]) => `<option value="${k}" ${ownMode(pid) === k ? 'selected' : ''}>${m.t}</option>`).join('')}</select>`)}<div class="row wrap" style="justify-content:flex-end;gap:10px">${g.sku ? `<button class="btn ghost" value="x" data-ads="kwfor" data-pid="${esc(pid)}">Ключевые фразы</button>` : ''}<button class="btn pri" value="x">Закрыть</button></div>`, () => '');
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
}
function topDialog() {
  const list = adProducts(); if (!list.length) { toast('Товары ещё не загрузились'); return; }
  const n = (k, l) => field(l, `<input class="input num-in" name="${k}" inputmode="numeric" autocomplete="off" data-money>`);
  const d = form(`<h2 class="h2">Проверить кампанию</h2><span class="t2">Кабинет Uzum: «Маркетинг» → «Буст в топ» → ваша кампания. Берите цифры за одно и то же время.</span>${field('Товар', `<select name="pid">${list.map(s => `<option value="${esc(s.productId)}">${esc(s.title.length > 60 ? s.title.slice(0, 58) + '…' : s.title)}</option>`).join('')}</select>`)}<div class="row wrap" style="gap:12px">${n('shows', 'Просмотры')}${n('clicks', 'Клики')}</div><div class="row wrap" style="gap:12px">${n('orders', 'Продажи, шт')}${n('spend', 'Расходы, сум')}</div>${buttons()}`, fd => {
    const v = {}; for (const k of ['shows', 'clicks', 'orders', 'spend']) { const x = String(fd.get(k)).trim(); v[k] = x === '' ? NaN : Math.round(C.money(x)); if (!(v[k] >= 0)) return 'Заполните все четыре числа. Если заказов нет, поставьте 0.'; }
    if (!v.shows || !v.spend) return 'Просмотры и расходы должны быть больше нуля.';
    if (v.clicks > v.shows || v.orders > v.clicks) return 'Проверьте числа: кликов не больше просмотров, продаж не больше кликов.';
    write(TOP, [...read(TOP), { id: id(), t: Date.now(), pid: String(fd.get('pid')), ...v }]); S.open.adtop = true; render(); return '';
  }); okText(d, 'Проверить');
}

if (typeof document !== 'undefined') document.addEventListener('click', e => {
  const b = e.target.closest('[data-adp]'); if (!b) return; const a = b.dataset.adp, pid = b.dataset.pid;
  if (a === 'do') doAction(pid); else if (a === 'test') testAction(pid); else if (a === 'start') startAction(pid); else if (a === 'target') editTarget(); else if (a === 'info') info(pid); else if (a === 'top') topDialog();
  else if (a === 'skip') { const was = read(LOG); save({ pid, kind: 'skip' }); toast('Совет спрятан на 14 дней', 7000, () => { write(LOG, was); render(); }); }
  else if (a === 'unlog' || a === 'untop') { const key = a === 'unlog' ? LOG : TOP, was = read(key); write(key, was.filter(x => x.id !== b.dataset.id)); render(); toast(a === 'unlog' ? 'Запись убрана' : 'Проверка убрана', 7000, () => { write(key, was); render(); }); }
});
if (typeof document !== 'undefined') document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.adin; if (!k) return;
  if (k === 'mode') { setMode(e.target.value); toast('Цель сохранена, советы пересчитаны'); render(); }
  else if (k === 'pmode') { setMode(e.target.value, e.target.dataset.pid); toast('Цель товара сохранена'); const d = e.target.closest('dialog'); if (d) { d.close(); d.remove(); } render(); }
});
