// «Накладные»: supply invoices to Uzum's warehouse and what was not accepted, goods lost or damaged at the warehouse, the sum
// Uzum should pay back, and the papers for a claim. Uzum's API only reads invoices, so the seller sends a claim himself.
// Counting is in calc.js; claims and «разобрано» marks live in this browser only.
import { S, derive, render, dtable, col, C_NAME, head, updated, errBanner, errText, xlsxLib, tabs, allDone, kpiTile, unitS } from './app.js?v=70';
import { form } from './money.js?v=70';
import { seekBtn, madeHere, botLine } from './slots.js?v=70';
import { api } from './api.js?v=70';
import * as C from './calc.js?v=70';
import { esc, fs, plural, dateDM, dateLong, timeHM, ico, toast, ask, table, thumb } from './ui.js?v=70';

const DAY = C.DAY, FRESH = 10 * 60000, DONE = 'hisob.supplydone', MAIL = 'partners@uzum.uz', MANUAL = 'https://seller.uzum.uz/manual/';
const invWord = n => plural(n, 'накладная', 'накладные', 'накладных');
const read = () => { try { const v = JSON.parse(localStorage.getItem(DONE) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const forTable = s => ({ sku: s, img: s.image, title: s.title, variant: s.variant || s.code });

// ---------------- data ----------------
let job = null, seq = 0;
export function resetSupply() { seq++; job = null; S.supply = null; }
export function loadSupply(force = false) {
  if (job) return job;
  if (!force && S.supply && Date.now() - S.supply.t < FRESH) return Promise.resolve();
  const my = ++seq;
  job = api.invoices().then(list => ({ t: Date.now(), list, truncated: !!list.truncated, err: null }), e => ({ t: e.status === -1 ? 0 : Date.now(), list: (S.supply && S.supply.list) || null, truncated: !!(S.supply && S.supply.truncated), err: e.status === -1 ? null : errText(e), old: e.status === 404 && /не пересылает/.test(e.detail) })) // a cancelled load (a refresh began) starts again on the next draw
    .then(v => { if (my !== seq) return; job = null; S.supply = v; if (['supply', 'home', 'stock'].includes(S.page)) render(); });
  return job;
}
// Why the invoices are missing. A server that has no invoice route yet (`old`) is not an error of the seller's or of Uzum's.
export const supplyNote = (retry = '') => (!S.supply || !S.supply.err ? '' : S.supply.old ? '<div class="empty">Накладные появятся здесь после обновления сервера Hisob. Остальные разделы работают как обычно.</div>' : `<div class="banner">Накладные не загрузились: ${esc(S.supply.err)} ${retry}</div>`);
export function invoices() {
  if (!S.supply || !S.supply.list) return [];
  const find = C.invoiceFinder(S.allSkus), shops = new Set(S.shops.map(s => String(s.id)));
  return S.supply.list.filter(x => (S.shopSel === 'all' ? shops.has(String(x.shopId)) : String(x.shopId) === String(S.shopSel))).map(x => C.supplyInvoice(x, find)).sort((a, b) => (b.created || 0) - (a.created || 0));
}
const SOON = 7, daysLeft = (x, now = Date.now()) => Math.max(0, Math.ceil((x.until - now) / DAY)), dayWord = n => plural(n, 'день', 'дня', 'дней');
// Discrepancies the seller can still argue with: accepted less than 30 days ago and not hidden with «Скрыть». Those with a week
// or less left come first (the nearest deadline on top), then the dearest; an unknown sum counts as dear.
const disputes = (list, now = Date.now()) => { const done = read(); return list.filter(x => x.done && (x.short || x.extra) && x.until !== null && x.until > now && !done.includes(String(x.id))).sort((a, b) => (daysLeft(b, now) <= SOON) - (daysLeft(a, now) <= SOON) || (daysLeft(a, now) <= SOON ? a.until - b.until : (b.shortCost ?? Infinity) - (a.shortCost ?? Infinity)) || a.until - b.until); };
// Return invoices where the warehouse packed fewer units than the seller asked back.
function shortReturns() {
  return ((S.wh && S.wh.list) || []).filter(x => ['ASSEMBLED', 'COMPLETED'].includes(x.status)).map(x => {
    const items = x.returnItems.filter(i => S.skuMap.has(String(i.skuId)) && C.num(i.packedAmount) !== null && i.packedAmount < i.amount);
    return { x, items, n: items.reduce((a, i) => a + i.amount - i.packedAmount, 0) };
  }).filter(r => r.n).sort((a, b) => C.toMs(b.x.dateCreated) - C.toMs(a.x.dateCreated));
}
export function losses(now = Date.now()) {
  const list = S.skus.filter(s => s.missing > 0 || s.defected > 0), ids = new Set(list.map(s => String(s.skuId))), rows = new Map();
  for (const it of S.fin) { const k = it._sku && String(it._sku.skuId); if (k && ids.has(k)) rows.has(k) ? rows.get(k).push(it) : rows.set(k, [it]); }
  return list.map(s => {
    const comp = C.compensation(s, rows.get(String(s.skuId)), now), claimed = C.claimed(s.skuId, 'missing');
    return { ...forTable(s), missing: s.missing, defected: s.defected, claimed, left: Math.max(0, s.missing - claimed), comp };
  }).sort((a, b) => b.left * (b.comp ? b.comp.unit : 0) - a.left * (a.comp ? a.comp.unit : 0) || b.defected - a.defected);
}
const myClaims = () => C.claims.all().filter(c => S.shopSel === 'all' || c.items.some(i => S.skuMap.has(String(i.skuId)))).sort((a, b) => b.t - a.t);

// ---------------- page ----------------
const BASIS = { 30: 'средняя цена за 30 дней', 90: 'средняя цена за 90 дней', last: 'цена последней продажи', card: 'цена из карточки, продаж не было' };
const act = (a, id, label, cls = 'ghost') => `<button class="btn ${cls} sm" data-sup-act="${a}"${id === null ? '' : ` data-id="${esc(id)}"`}>${label}</button>`;
const diffTxt = x => [x.short ? `<b class="apr">−${fs(x.short)}</b>` : '', x.extra ? `<b>+${fs(x.extra)}</b>` : ''].filter(Boolean).join(' / ') || '0';
const slotTxt = s => (s ? `${dateDM(s.from)}, ${timeHM(s.from)}${s.to ? `–${timeHM(s.to)}` : ''}` : '—');

function disputeCard(list) {
  const rows = disputes(list), back = shortReturns();
  const cols = [col('num', 'Накладная', x => String(x.num), x => `<b style="white-space:nowrap">№ ${esc(x.num)}</b><br><span class="muted" style="font-size:13px;white-space:nowrap">принята ${dateDM(x.accepted)}</span>`, { r: 0 }), col('sent', 'Отправили, шт', x => x.sent, null, { drop: 8 }), col('got', 'Приняли, шт', x => x.got, null, { drop: 9 }), col('diff', 'Разница, шт', x => x.short + x.extra, diffTxt),
    col('cost', 'Не приняли на сумму, сум', x => x.shortCost, x => (x.shortCost === null ? '<span class="muted">нет закупки</span>' : fs(x.shortCost)), { title: 'По закупочной цене' }),
    col('until', 'Спорить до', x => x.until, x => { const n = daysLeft(x); return `<span class="nw">${dateLong(x.until)}</span><br><span class="${n <= SOON ? 'apr' : 'muted'} nt nw">${n <= 1 ? 'последний день' : `осталось ${n} ${dayWord(n)}`}</span>`; }, { r: 0, d: 'asc' }),
    { k: 'act', t: '', lbl: '', v: () => null, r: 1, h: x => `<span class="acts">${act('inv', x.id, 'Открыть')}${act('done', x.id, 'Скрыть')}</span>` }];
  const t = rows.length ? dtable('dispute', cols, rows, { hl: x => daysLeft(x) <= SOON }) : '';
  const b = back.length ? `<details data-keep="shortback"${S.open.shortback ? ' open' : ''}><summary>Возврат со склада: собрали меньше, чем вы заказали <span class="muted">${fs(back.length)}</span></summary>${table([{ t: 'Накладная возврата' }, { t: 'Товар' }, { t: 'Заказали, шт', r: 1 }, { t: 'Собрали, шт', r: 1 }], back.slice(0, 10).flatMap(r => r.items.map(i => [`№ ${esc(r.x.id)} от ${dateDM(C.toMs(r.x.dateCreated))}`, esc((S.skuMap.get(String(i.skuId)) || {}).title || i.productTitle || i.skuTitle), fs(i.amount), `<b class="apr">${fs(i.packedAmount)}</b>`])), { stack: true })}</details>` : '';
  return `<section class="card"><div class="chead"><h2>Расхождения при приёмке</h2><span class="muted">${rows.length ? `${fs(rows.length)} ${invWord(rows.length)}` : 'за последние 30 дней'}</span></div>
${t || (b ? '' : allDone('Оспаривать нечего'))}${b}
<span class="foot">Если вы не согласны с актом расхождения, Uzum принимает претензию в течение ${C.CLAIM.days} дней на ${MAIL}. За каждую единицу с расхождением Uzum начисляет ${fs(C.CLAIM.fine)} сум.</span></section>`;
}

// How close the seller is to Uzum's smallest claim (the total of all goods in it).
function ready4claim(lost) {
  const min = C.CLAIM.min, ok = lost >= min;
  return `<div class="col" style="gap:8px"><span class="t2">Набралось <b>${fs(lost)}</b> из ${fs(min)} сум. ${ok ? '<b>Заявку уже можно подавать.</b>' : `До заявки не хватает ${fs(min - lost)} сум: Uzum принимает их от ${fs(min)} сум в сумме по всем товарам.`}</span><span class="w-track meter ${ok ? 'ok' : 'warn'}"><i style="width:${Math.max(2, Math.min(100, lost / min * 100)).toFixed(0)}%"></i></span></div>`;
}
const lossSum = rows => rows.reduce((a, r) => a + r.left * (r.comp ? r.comp.unit : 0), 0);

// «Срочное»: what brings money back or has a deadline, the most pressing first.
function urgentCard(dis, rows, cl, now = Date.now()) {
  const lost = lossSum(rows), out = [], soon = dis.filter(x => daysLeft(x, now) <= SOON), late = cl.filter(c => c.state === 'sent' && c.t + C.CLAIM.answer * DAY < now);
  for (const x of soon.slice(0, 5)) { const n = daysLeft(x, now); out.push(['clock', `Накладная № ${esc(x.num)}: ${n <= 1 ? 'последний день, чтобы оспорить' : `оспорить можно ещё ${n} ${dayWord(n)}`}`, `${diffTxt(x)} шт${x.shortCost ? `, не приняли на ${fs(x.shortCost)} сум по закупке` : ''}`, act('inv', x.id, 'Открыть')]); }
  for (const c of late.slice(0, 3)) out.push(['clock', `Uzum не ответил за ${C.CLAIM.answer} дней на претензию от ${dateLong(c.t)}`, `заявлено ${fs(c.sum)} сум, напомните о ней в Бизнес-поддержке`, act('claimed', c.id, 'Отметить ответ')]);
  if (lost >= C.CLAIM.min) out.push(['truck', `Можно вернуть около ${fs(lost)} сум за потерянный товар`, 'набралось достаточно для заявки', act('claim', null, 'Подготовить претензию', 'pri')]);
  if (!out.length) return '';
  return `<section class="card" id="urgent"><h2>Срочное</h2><div class="col" style="gap:0">${out.map(([ic, t, note, btn], i) => `<div class="row wrap" style="gap:10px 14px;padding:12px 0;${i ? 'border-top:var(--hair) solid var(--line2)' : ''}">${ico(ic, 20, ic === 'clock' ? 'var(--apr)' : 'var(--gain)')}<span class="col grow" style="min-width:200px;gap:2px"><b>${t}</b><span class="muted" style="font-size:14px">${note}</span></span>${btn}</div>`).join('')}</div></section>`;
}

// «Где теряется чаще»: by product, over all loaded invoices. Uzum may count one and the same shortage in both columns, so
// they are never added up; the sum is the larger of the two.
export function frequent(list, rows, unitOf) {
  const m = new Map(), at = s => { const k = String(s.skuId); if (!m.has(k)) m.set(k, { ...forTable(s), missing: 0, sent: 0, short: 0, inv: 0, bad: 0 }); return m.get(k); };
  for (const x of list) {
    if (!x.done) continue;
    const seen = new Map(); for (const l of x.lines) if (l.sku) { const v = seen.get(l.sku) || { sent: 0, short: 0, diff: 0 }; v.sent += l.sent; v.short += Math.max(0, -l.diff); v.diff += Math.abs(l.diff); seen.set(l.sku, v); }
    for (const [s, v] of seen) { const r = at(s); r.inv++; r.sent += v.sent; r.short += v.short; if (v.diff) r.bad++; }
  }
  for (const r of rows) if (r.missing) at(r.sku).missing = r.missing;
  return [...m.values()].filter(r => r.missing || r.bad).map(r => { const u = unitOf(r.sku); return { ...r, share: r.sent ? r.short / r.sent * 100 : null, sum: u === null ? null : Math.max(r.missing, r.short) * u }; }).sort((a, b) => (b.sum || 0) - (a.sum || 0));
}
function frequentCard(list, rows) {
  const known = new Map(rows.map(r => [String(r.sku.skuId), r.comp ? r.comp.unit : null]));
  const fin = new Map(); for (const it of S.fin) if (it._sku) { const k = String(it._sku.skuId); fin.has(k) ? fin.get(k).push(it) : fin.set(k, [it]); }
  const l = frequent(list, rows, s => { const k = String(s.skuId); if (known.has(k)) return known.get(k); const c = C.compensation(s, fin.get(k)); return c ? c.unit : null; });
  if (!l.length) return '';
  const cols = [C_NAME, col('bad', 'Накладных с расхождением', r => r.bad, r => (r.inv ? `${fs(r.bad)} из ${fs(r.inv)}` : '—'), { drop: 8 }), col('short', 'Не приняли, шт', r => r.short, r => (r.short ? `${fs(r.short)}<br><span class="muted nt">${r.share < 1 ? '<1' : Math.round(r.share)}% от отправленного</span>` : '0')),
    col('missing', 'Пропало на складе, шт', r => r.missing), col('sum', 'Не меньше, сум', r => r.sum, r => (r.sum === null ? '<span class="muted">нет цены</span>' : `<b>${fs(r.sum)}</b>`), { title: 'Большее из двух чисел × возмещение за штуку' })];
  return `<section class="card"><div class="chead"><h2>Где теряется чаще</h2><span class="muted">${fs(l.length)} ${plural(l.length, 'товар', 'товара', 'товаров')}</span></div>${dtable('often', cols, l, { sort: { k: 'sum', dir: 'desc' } })}
<span class="foot">По всем принятым накладным, которые отдал Uzum. Одну и ту же недостачу Uzum может показать и при приёмке, и на складе, поэтому Hisob их не складывает и берёт большее число.</span></section>`;
}

function lossCard(rows) {
  const lost = lossSum(rows), cols = [C_NAME,
    col('missing', 'Пропало, шт', r => r.missing, r => (r.missing ? `<b class="apr">${fs(r.missing)}</b>` : '0')), col('def', 'Брак, шт', r => r.defected, null, { drop: 6 }),
    col('unit', 'За 1 шт, сум', r => (r.comp ? r.comp.unit : null), r => (r.comp ? `<span title="${esc(`${BASIS[r.comp.basis]}: ${fs(r.comp.value)} − комиссия ${fs(r.comp.commission)}`)}">${fs(r.comp.unit)}</span><br><span class="muted nt">${BASIS[r.comp.basis]}</span>` : '<span class="muted">нет цены</span>'), { title: 'Цена продажи минус комиссия Uzum' }),
    col('claimed', 'Уже заявлено, шт', r => r.claimed, null, { drop: 8 }), col('sum', 'К возмещению, сум', r => (r.comp ? r.left * r.comp.unit : null), r => (r.comp ? `<b>${fs(r.left * r.comp.unit)}</b>` : '—'), { title: 'Пропавшие и ещё не заявленные штуки' })];
  const low = lost > 0 ? ready4claim(lost) : '';
  return `<section class="card"><div class="chead"><h2>Потери на складе Uzum</h2>${rows.length ? act('claim', null, 'Подготовить претензию', lost > 0 ? 'pri' : 'ghost') : ''}</div>
${rows.length ? low + dtable('loss', cols, rows, { sort: { k: 'sum', dir: 'desc' }, total: ['<b>Итого</b>', fs(rows.reduce((a, r) => a + r.missing, 0)), fs(rows.reduce((a, r) => a + r.defected, 0)), '', fs(rows.reduce((a, r) => a + r.claimed, 0)), `<b>${fs(lost)}</b>`] }) : allDone('Uzum не показывает ни брака, ни недостачи')}
<span class="foot">Сумма — примерная, по правилам Uzum: средняя цена продажи за 30 дней минус комиссия. Решает Uzum: он может взять цену конкурентов. Брак в сумму не входит: туда попадают и возвраты покупателей с претензией к качеству, а возмещают только повреждённое по вине склада. Такие штуки добавьте в претензию сами. <a href="${MANUAL}3.tariffs/" target="_blank" rel="noopener">Правила Uzum</a></span></section>`;
}

const STATE = { sent: ['Ждём ответа', 'idle'], answered: ['Одобрена, ждём выплату', 'idle'], paid: ['Выплачена', 'ok'], refused: ['Отказ', 'bad'] };
const waits = c => c.state === 'sent' || c.state === 'answered';
function claimsCard(list) {
  if (!list.length) return '';
  const sum = (l, k) => l.reduce((a, c) => a + (c[k] || 0), 0), paid = list.filter(c => c.state === 'paid'), refused = list.filter(c => c.state === 'refused'), wait = list.filter(waits);
  const money = [`просили <b>${fs(sum(list, 'sum'))}</b>`, `вернули <b>${fs(sum(paid, 'paid'))}</b>`, wait.length ? `ждём <b>${fs(sum(wait, 'sum'))}</b>` : '', refused.length ? `отказали в <b>${fs(sum(refused, 'sum'))}</b>` : ''].filter(Boolean).join(' · ');
  const step = c => (c.state === 'sent' ? 'Отметить ответ' : c.state === 'answered' ? 'Отметить выплату' : 'Изменить');
  return `<section class="card"><div class="chead"><h2>Ваши претензии</h2><span class="muted">${money} сум</span></div>${table([{ t: 'Путь' }, { t: 'Товаров, шт', r: 1 }, { t: 'Просили, сум', r: 1 }, { t: 'Вернули, сум', r: 1 }, { t: 'Статус' }, { t: '', lbl: '', r: 1 }], list.map(c => {
    const until = c.t + C.CLAIM.answer * DAY, late = c.state === 'sent' && until < Date.now(), st = STATE[c.state] || STATE.sent;
    const way = [`Отправлена ${dateDM(c.t)}`, c.answered && c.state !== 'sent' ? `ответ ${dateDM(c.answered)}` : '', c.closed && c.state === 'paid' ? `выплата ${dateDM(c.closed)}` : ''].filter(Boolean).join('<br>');
    return [way, fs(c.items.reduce((a, i) => a + i.qty, 0)), fs(c.sum), c.state === 'paid' ? `${fs(c.paid)}${c.sum ? `<br><span class="muted nt">${Math.round(c.paid / c.sum * 100)}% от суммы</span>` : ''}` : '—', `<span class="pill ${late ? 'bad' : st[1]}">${late ? `Срок вышел ${dateDM(until)}` : st[0]}</span>${c.state === 'sent' && !late ? `<br><span class="muted nt">до ${dateLong(until)}</span>` : ''}`, act('claimed', c.id, step(c))];
  }), { stack: true })}<span class="foot">Отметки ставите вы, Hisob не видит ответ Uzum. По правилам Uzum на ответ и выплату даётся ${C.CLAIM.answer} дней, один раз срок могут продлить на 10.</span></section>`;
}

let invPart = ''; // the chosen part of the list: wait — on their way, all; empty — those on their way if there are any
function invoiceCard(list) {
  const sup = S.supply, wait = list.filter(x => x.open), cur = invPart && (invPart === 'all' || wait.length) ? invPart : wait.length ? 'wait' : 'all', shown = cur === 'wait' ? wait : list, small = t => `<br><span class="muted nt">${t}</span>`;
  const cols = [col('num', 'Накладная', x => String(x.num), x => `<button class="linkbtn" data-sup-act="inv" data-id="${esc(x.id)}"><b>№ ${esc(x.num)}</b></button>${madeHere(x) ? small('собрана в Hisob') : ''}`, { r: 0 }), col('created', 'Создана', x => x.created, x => (x.created ? dateDM(x.created) : '—'), { r: 0, drop: 7 }), col('stock', 'Склад', x => x.stock, x => esc(x.stock || '—'), { r: 0, d: 'asc', drop: 8 }),
    col('slot', 'Время поставки', x => (x.slot ? x.slot.from : null), x => (x.slot || !x.open ? slotTxt(x.slot) : seekBtn(x)), { r: 0, w: 1 }), col('status', 'Статус', x => x.status, x => `<span class="pill ${x.done ? 'ok' : x.canceled ? 'bad' : 'idle'}">${esc(x.status)}</span>`, { r: 0, d: 'asc', w: 1 }),
    col('sent', 'Отправили, шт', x => x.sent), ...(cur === 'wait' ? [] : [col('got', 'Приняли, шт', x => (x.done ? x.got : null), x => (x.done ? fs(x.got) : '—')), col('diff', 'Разница, шт', x => (x.done ? x.short + x.extra : null), x => (x.done ? diffTxt(x) : '—'))])];
  const body = !sup || !sup.list ? (sup && sup.err ? '' : '<div class="empty"><span class="spin"></span></div>') : list.length ? dtable('invoices', cols, shown, { sort: { k: 'created', dir: 'desc' }, lim: 20 }) : '<div class="empty"><b>Накладных поставки нет</b></div>';
  const seg = list.length ? `<div class="seg" role="group" aria-label="Какие накладные">${[['wait', 'Ждут приёмки', wait.length], ['all', 'Все', list.length]].map(([k, t, n]) => `<button data-sup-act="part" data-id="${k}" aria-pressed="${cur === k}" ${n ? '' : 'disabled'}>${t} <span class="muted">${fs(n)}</span></button>`).join('')}</div>` : '';
  return `<section class="card"><div class="chead"><h2>Накладные поставки</h2>${seg}</div>
${supplyNote(act('retry', null, 'Повторить'))}${body}
<span class="foot">${sup && sup.truncated ? 'Показаны первые 500 накладных, которые отдал Uzum. ' : ''}Нажмите на номер, чтобы увидеть состав. Создать накладную здесь нельзя: Uzum разрешает это только в своём кабинете — соберите список в разделе <a href="#stock">«Остатки»</a>. ${botLine()}</span></section>`;
}

// «Накладные и потери» in two tabs: supplies (#supply), goods lost at the warehouse and the claims (#supply/losses).
export function pageSupply(tab = '') {
  loadSupply();
  const list = invoices(), open = list.filter(x => x.open), dis = disputes(list), rows = losses(), cl = myClaims(), wait = cl.filter(waits), paid = cl.filter(c => c.state === 'paid');
  const ready = !!(S.supply && S.supply.list), sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0), none = S.supply && S.supply.err ? '—' : '…';
  const left = sum(rows, r => r.left), short = sum(dis, x => x.short), noTime = open.filter(x => !x.slot).length, bad = (v, html = fs(v)) => `<span class="${v ? 'apr' : ''}">${html}</span>`, claimsN = n => `${fs(n)} ${plural(n, 'претензия', 'претензии', 'претензий')}`;
  const nav = tabs('supply', tab, [['', 'Накладные', dis.length + noTime, 1, [dis.length ? `${fs(dis.length)} ${plural(dis.length, 'расхождение', 'расхождения', 'расхождений')} можно оспорить` : '', noTime ? `${fs(noTime)} без времени поставки` : ''].filter(Boolean).join(', ')], ['losses', 'Потери и претензии', left, 1, 'Штук к возмещению']]);
  const page = tab === 'losses'
    ? `<div class="kpis three">${kpiTile('Пропало на складе', bad(left) + unitS('шт'), '', `к возмещению ≈ ${fs(lossSum(rows))} сум`)}${kpiTile('Ждём от Uzum', fs(sum(wait, c => c.sum)) + unitS('сум'), '', wait.length ? claimsN(wait.length) : 'претензий в работе нет')}${kpiTile('Уже вернули', `<span class="${paid.length ? 'gain' : ''}">${fs(sum(paid, c => c.paid))}</span>` + unitS('сум'), '', paid.length ? claimsN(paid.length) : 'пока ничего')}</div>${lossCard(rows)}${claimsCard(cl)}${ready ? frequentCard(list, rows) : ''}`
    : `<div class="kpis three">${kpiTile('Ждут приёмки', ready ? fs(sum(open, x => x.sent)) + unitS('шт') : none, '', ready ? `${fs(open.length)} ${invWord(open.length)}` : '')}${kpiTile('Без времени поставки', ready ? bad(noTime) : none, '', ready ? (noTime ? 'выберите время' : 'всё назначено') : '')}${kpiTile('Не приняли', ready ? bad(short) + unitS('шт') : none, '', 'ещё можно оспорить')}</div>${urgentCard(dis, rows, cl)}${ready && (dis.length || shortReturns().length) ? disputeCard(list) : ''}${invoiceCard(list)}`;
  return `${head('Накладные и потери', updated())}${nav}${errBanner(['products', 'finance'])}${page}`;
}

// Lines for «Нужно сделать»: [icon, text, note, link].
export function supplyTodo() {
  const out = [], dis = disputes(invoices()), late = myClaims().filter(c => c.state === 'sent' && c.t + C.CLAIM.answer * DAY < Date.now());
  if (dis.length) out.push([ico('truck', 20, 'var(--apr)'), `Расхождения при приёмке: ${fs(dis.length)} ${invWord(dis.length)}`, `ближайший срок ${dateLong(Math.min(...dis.map(x => x.until)))}`, '#supply', '', dis.some(x => daysLeft(x) <= SOON) ? 'Открыть' : '']);
  if (late.length) out.push([ico('clock', 20, 'var(--apr)'), 'Uzum не ответил на претензию в срок', `отправлена ${dateLong(late[late.length - 1].t)}`, '#supply/losses']);
  return out;
}

// ---------------- dialogs ----------------
function dialog(html, width = 760) {
  const d = document.createElement('dialog'); d.style.maxWidth = width + 'px';
  d.innerHTML = `<div class="col" style="gap:14px">${html}</div>`;
  d.addEventListener('click', e => { if (e.target.closest('[data-x="close"]')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d); d.showModal(); return d;
}
const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok); } catch { dialog(`<h2 class="h2">Скопируйте текст</h2><textarea class="input" rows="12" readonly>${esc(text)}</textarea><button class="btn ghost" data-x="close">Закрыть</button>`); } };
function save(name, type, body) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

function invoiceLetter(x) {
  const bad = x.lines.filter(l => l.diff);
  return `Здравствуйте!\n\nПо накладной № ${x.num}${x.created ? ` от ${dateLong(x.created)}` : ''}${x.accepted ? `, принятой ${dateLong(x.accepted)}` : ''}, не согласен(на) с актом расхождения. Отправлено ${fs(x.sent)} шт, принято ${fs(x.got)} шт.\n\n${bad.map((l, i) => `${i + 1}. ${l.title}${l.variant ? ` (${l.variant})` : ''}: отправлено ${fs(l.sent)}, принято ${fs(l.got)}, разница ${l.diff > 0 ? '+' : '−'}${fs(Math.abs(l.diff))} шт`).join('\n')}\n\nПрошу провести пересчёт, найти непринятый товар и отменить начисление за расхождение, если ошибка не моя.\n\nПриложения: \nФИО / ИП / ООО: \nТелефон: `;
}
function openInvoice(id) {
  const x = invoices().find(i => String(i.id) === String(id)); if (!x) return;
  const own = C.ownStock.all(), shipped = own.shipped.includes(String(x.id)), take = x.canceled || shipped ? [] : takeFromOwn(x), units = take.reduce((a, c) => a - c.d, 0);
  const rows = x.lines.slice().sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const d = dialog(`<h2 class="h2">Накладная № ${esc(x.num)}</h2><div class="row wrap" style="gap:8px 14px"><span class="pill ${x.done ? 'ok' : x.canceled ? 'bad' : 'idle'}">${esc(x.status)}</span><span class="muted">${[x.stock && `Склад ${esc(x.stock)}`, x.slot && `поставка ${slotTxt(x.slot)}`, x.accepted && `принята ${dateLong(x.accepted)}`].filter(Boolean).join(' · ')}</span></div>
${rows.length ? table([{ t: 'Товар' }, { t: 'Отправили', r: 1 }, { t: 'Приняли', r: 1 }, { t: 'Разница', r: 1 }], rows.map(l => [`<span class="pname">${thumb(l.sku ? l.sku.image : '')}<span class="col" style="min-width:0"><b>${esc(l.title)}</b>${l.variant ? `<span class="muted" style="font-size:13px">${esc(l.variant)}</span>` : ''}</span></span>`, fs(l.sent), x.done ? fs(l.got) : '—', x.done ? (l.diff ? `<b class="${l.diff < 0 ? 'apr' : ''}">${l.diff > 0 ? '+' : '−'}${fs(Math.abs(l.diff))}</b>` : '0') : '—']), { stack: true, hl: i => rows[i].diff < 0 }) : '<span class="muted">Uzum не отдал состав этой накладной.</span>'}
${x.done && (x.short || x.extra) ? `<span class="t2">За расхождение Uzum может начислить до ${fs(x.fine)} сум (${fs(x.short + x.extra)} шт × ${fs(C.CLAIM.fine)}). ${x.until > Date.now() ? `Претензию отправьте до ${dateLong(x.until)} на <b>${MAIL}</b>, приложите акт расхождения из кабинета Uzum и фото или видео упаковки.` : '30 дней на претензию уже прошли.'}</span>` : ''}
${shipped ? '<span class="muted">Товар этой накладной уже списан с вашего склада.</span>' : ''}
<div class="row wrap" style="gap:10px;justify-content:flex-end">${units ? `<button class="btn ghost" data-ship>Списать со своего склада ${fs(units)} шт</button>` : ''}<button class="btn ghost" data-x="close">Закрыть</button>${x.done && (x.short || x.extra) && rows.length ? '<button class="btn pri" data-letter>Скопировать претензию</button>' : ''}</div>`);
  const l = d.querySelector('[data-letter]'), s = d.querySelector('[data-ship]');
  if (l) l.addEventListener('click', () => copy(invoiceLetter(x), 'Текст скопирован'));
  if (s) s.addEventListener('click', () => { C.ownStock.move(take, `Накладная № ${x.num}`, x.id); d.close(); derive(); render(); toast(`Списано ${fs(units)} шт`); });
}
// What leaves the seller's own warehouse with an invoice: what was sent, but not more than there is.
function takeFromOwn(x) {
  const need = new Map(); for (const l of x.lines) if (l.sku) need.set(l.sku.skuId, (need.get(l.sku.skuId) || 0) + l.sent);
  return [...need].map(([id, n]) => ({ id, d: -Math.min(n, C.ownStock.get(id)) })).filter(c => c.d);
}

// The claim in the layout of Uzum's own form: goods, barcode, cause, sum per unit, units, total.
const HEADS = ['Название товара', 'Штрихкод', 'Причина', 'Размер возмещения, сум', 'Кол-во, шт', 'Итого, сум'], CAUSE = { missing: 'утеря', defected: 'повреждение' };
const claimRows = items => items.map(i => [i.title, i.barcode, CAUSE[i.kind], i.unit, i.qty, i.unit * i.qty]);
const total = items => items.reduce((a, i) => a + i.unit * i.qty, 0);
function claimWord(items) {
  const td = v => `<td style="border:1px solid #000;padding:4px">${esc(typeof v === 'number' ? fs(v) : v)}</td>`, line = '______________________________';
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Претензия</title></head><body style="font-family:'Times New Roman';font-size:12pt"><p style="text-align:right">${['ОТ (ФИО)', 'ИП/ООО', 'ИНН/ПИНФЛ', 'РАСЧЁТНЫЙ СЧЁТ', 'МФО'].map(t => `${t}: ${line}`).join('<br>')}</p><h2 style="text-align:center">Претензия</h2><p>Прошу вас сделать возврат денежных средств за потерянные/повреждённые товары:</p><table style="border-collapse:collapse;font-size:10pt"><tr>${HEADS.map(h => `<th style="border:1px solid #000;padding:4px">${h}</th>`).join('')}</tr>${claimRows(items).map(r => `<tr>${r.map(td).join('')}</tr>`).join('')}<tr>${['Итого', '', '', '', items.reduce((a, i) => a + i.qty, 0), total(items)].map(td).join('')}</tr></table><p>Размер возмещения = действительная стоимость товара − комиссия маркетплейса.</p><p>Итоговая сумма к выплате: ${fs(total(items))} сум.</p><p>Дата: ${line}&nbsp;&nbsp;Подпись: ${line}</p></body></html>`;
}
const claimText = items => `Претензия\n\nПрошу сделать возврат денежных средств за потерянные/повреждённые товары:\n\n${items.map((i, n) => `${n + 1}. ${i.title}${i.barcode ? `, штрихкод ${i.barcode}` : ''}: ${CAUSE[i.kind]}, ${fs(i.qty)} шт × ${fs(i.unit)} = ${fs(i.qty * i.unit)} сум`).join('\n')}\n\nИтоговая сумма к выплате: ${fs(total(items))} сум.\n\nФИО / ИП / ООО: \nИНН/ПИНФЛ: \nРасчётный счёт: \nМФО: `;
async function claimExcel(items) {
  let X; try { X = await xlsxLib(); } catch (e) { toast(errText(e)); return; }
  const ws = X.utils.aoa_to_sheet([HEADS, ...claimRows(items), ['Итого', '', '', '', items.reduce((a, i) => a + i.qty, 0), total(items)]]); ws['!cols'] = [60, 18, 14, 24, 12, 16].map(wch => ({ wch }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Претензия'); X.writeFile(wb, 'Претензия Uzum.xlsx');
}
function openClaim() {
  const opts = losses().flatMap(r => ['missing', 'defected'].filter(k => r[k] > 0).map(kind => ({ r, kind, max: r[kind], qty: kind === 'missing' && r.comp ? r.left : 0, unit: r.comp ? r.comp.unit : 0 })));
  const field = (o, i) => `<div class="row wrap" style="gap:8px 12px;padding:10px 0;border-top:var(--hair) solid var(--line2)"><span class="col grow" style="min-width:200px;gap:1px"><b>${esc(o.r.title)}</b><span class="muted" style="font-size:13px">${[esc(o.r.variant), `${CAUSE[o.kind]}, по данным Uzum ${fs(o.max)} шт`].filter(Boolean).join(' · ')}</span></span>
<label class="row" style="gap:6px"><input class="input num-in" style="width:76px" type="number" min="0" max="${o.max}" step="1" inputmode="numeric" data-n="${i}" value="${o.qty}" aria-label="Сколько штук: ${esc(o.r.title)}, ${CAUSE[o.kind]}"><span class="muted">шт ×</span></label><label class="row" style="gap:6px"><input class="input num-in" style="width:110px" inputmode="numeric" data-money data-u="${i}" value="${fs(o.unit)}" aria-label="Возмещение за штуку: ${esc(o.r.title)}"><span class="muted">сум</span></label></div>`;
  const d = dialog(`<h2 class="h2">Претензия на возмещение</h2><span class="t2">Проверьте количество и сумму за штуку. Брак указывайте, только если товар повредил склад Uzum.</span><div class="col" style="max-height:44vh;overflow:auto">${opts.map(field).join('')}</div>
<div class="row wrap" style="gap:8px 14px"><b>Итого: <span data-total></span></b><span class="apr" data-err role="alert" style="font-size:14px"></span></div>
<div class="row wrap" style="gap:10px"><button class="btn pri" data-do="word">${ico('download', 18)}Для Word</button><button class="btn ghost" data-do="excel">${ico('download', 18)}Excel</button><button class="btn ghost" data-do="copy">Скопировать текст</button></div>
<span class="foot">Впишите в документ свои реквизиты и отправьте его в Бизнес-поддержку Uzum или своему менеджеру. Ещё Uzum просит подписанное дополнительное соглашение в головной офис. Бланк соглашения: <a href="${MANUAL}3.tariffs/" target="_blank" rel="noopener">инструкция Uzum, раздел о компенсации</a>.</span>
<div class="row wrap" style="gap:10px;justify-content:flex-end"><button class="btn ghost" data-x="close">Закрыть</button><button class="btn ghost" data-do="sent">Отметить отправленной</button></div>`);
  const items = () => opts.map((o, i) => ({ skuId: String(o.r.sku.skuId), kind: o.kind, title: o.r.title + (o.r.variant ? `, ${o.r.variant}` : ''), barcode: o.r.sku.barcode || '', qty: Number(d.querySelector(`[data-n="${i}"]`).value), unit: Math.round(C.money(d.querySelector(`[data-u="${i}"]`).value) || 0), max: o.max })).filter(x => x.qty !== 0);
  const check = () => { const l = items(); return !l.length ? 'Укажите количество хотя бы у одного товара.' : l.some(x => !Number.isInteger(x.qty) || x.qty < 0 || x.qty > x.max) ? 'Количество не может быть больше, чем показывает Uzum.' : l.some(x => !x.unit) ? 'Укажите сумму за штуку.' : ''; };
  const sync = () => { const t = total(items()); d.querySelector('[data-total]').textContent = `${fs(t)} сум`; d.querySelector('[data-err]').textContent = check() || (t < C.CLAIM.min ? `Uzum принимает заявки от ${fs(C.CLAIM.min)} сум.` : ''); };
  sync(); d.addEventListener('input', sync);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'); if (!b) return;
    if (check()) { sync(); toast(check()); return; }
    const l = items().map(({ max, ...x }) => x), k = b.dataset.do;
    if (k === 'word') save('Претензия Uzum.doc', 'application/msword', claimWord(l));
    else if (k === 'excel') claimExcel(l);
    else if (k === 'copy') copy(claimText(l), 'Текст скопирован');
    else { C.claims.put({ id: 'p' + Date.now().toString(36), t: Date.now(), items: l, sum: total(l), state: 'sent', paid: null }); d.close(); render(); toast('Претензия записана'); }
  });
}
const isoDay = t => new Date(t + C.TZ_OFF).toISOString().slice(0, 10);
function editClaim(id) {
  const c = C.claims.all().find(x => x.id === id); if (!c) return;
  const now = Date.now(), next = c.state === 'sent' ? 'answered' : c.state === 'answered' ? 'paid' : c.state, day = (c.state === next && (next === 'paid' ? c.closed : c.answered)) || now;
  const d = form(`<h2 class="h2">Претензия от ${dateLong(c.t)}</h2><span class="t2">${c.items.map(i => `${esc(i.title)}: ${fs(i.qty)} шт`).join('<br>')}<br>Просили ${fs(c.sum)} сум</span>
<label class="col" style="gap:6px"><span class="muted" style="font-size:13px">Что ответил Uzum</span><select name="state">${Object.entries(STATE).map(([k, [t]]) => `<option value="${k}" ${next === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
<label class="col" style="gap:6px" data-day><span class="muted" style="font-size:13px">Когда</span><input class="input" type="date" name="day" min="${isoDay(c.t)}" max="${isoDay(now)}" value="${isoDay(day)}"></label>
<label class="col" style="gap:6px" data-paid><span class="muted" style="font-size:13px">Сколько выплатили, сум</span><input class="input num-in" name="paid" inputmode="numeric" autocomplete="off" data-money value="${esc(c.paid ?? c.sum)}"></label>
<div class="row wrap" style="justify-content:flex-end;gap:10px"><button type="button" class="btn ghost" data-del style="margin-right:auto"><span class="apr">Удалить</span></button><button type="button" class="btn ghost" data-x="cancel">Отмена</button><button class="btn pri" value="ok">Сохранить</button></div>`, fd => {
    const state = fd.get('state'), paid = Math.round(C.money(fd.get('paid')) || 0), v = String(fd.get('day') || '');
    if (state === 'paid' && !(paid > 0)) return 'Укажите, сколько выплатили.';
    if (state !== 'sent' && (!v || v < isoDay(c.t) || v > isoDay(now))) return 'Дата должна быть не раньше отправки и не позже сегодня.';
    const at = Date.parse(v + 'T00:00:00Z') - C.TZ_OFF;
    C.claims.put({ ...c, state, paid: state === 'paid' ? paid : null, answered: state === 'sent' ? null : state === 'paid' ? (c.answered && c.answered <= at ? c.answered : null) : at, closed: state === 'paid' ? at : null }); render(); toast('Сохранено'); return '';
  });
  const sel = d.querySelector('[name="state"]'), sync = () => { d.querySelector('[data-paid]').style.display = sel.value === 'paid' ? '' : 'none'; d.querySelector('[data-day]').style.display = sel.value === 'sent' ? 'none' : ''; }; sync(); sel.addEventListener('change', sync);
  d.querySelector('[data-del]').addEventListener('click', async () => {
    d.close();
    if (await ask('Удалить запись о претензии?', 'Её штуки снова станут незаявленными. На саму претензию в Uzum это не влияет.', [{ t: 'Отмена', v: '' }, { t: 'Удалить', v: 'ok', kind: 'del' }]) === 'ok') { C.claims.remove(id); render(); }
  });
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-sup-act]'); if (!b) return;
  const a = b.dataset.supAct, id = b.dataset.id;
  if (a === 'inv') openInvoice(id); else if (a === 'claim') openClaim(); else if (a === 'claimed') editClaim(id);
  else if (a === 'done') { const save = l => { localStorage.setItem(DONE, JSON.stringify(l.slice(-500))); render(); }; save([...read(), String(id)]); toast('Расхождение скрыто, накладная осталась в таблице', 7000, () => save(read().filter(x => x !== String(id)))); }
  else if (a === 'part') { invPart = id; delete S.dlim.invoices; render(); }
  else if (a === 'retry') { loadSupply(true); S.supply = { ...S.supply, err: null }; render(); }
});
