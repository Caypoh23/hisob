// The page «Цены»: the lowest price of every product, price suggestions by the seller's own rules, and the changes made.
// Nothing changes by itself: Uzum gets a price only after the seller's «да». Rules and lowest prices are kept in this browser.
import { S, render, head, updated, errBanner, dtable, col, C_NAME, needBtn, unitAt, writePrice, doPrice, priceLog, errText } from './app.js?v=43';
import * as C from './calc.js?v=43';
import { form, field, buttons, supply } from './money.js?v=43';
import { esc, fs, fp, plural, dateDM, timeHM, ico, toast, ask } from './ui.js?v=43';

const KEY = 'hisob.prices', STEP = 100;
const DEF = { margin: 0, up: 5, down: 5, wait: 7 }; // percent, percent, percent, days; 0 for up or down switches the rule off
const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const write = v => localStorage.setItem(KEY, JSON.stringify(v));
export const rules = () => { const v = read(), ok = (x, a, b, d) => (Number.isFinite(x) && x >= a && x <= b ? x : d); return { margin: ok(v.margin, 0, 80, DEF.margin), up: ok(v.up, 0, 30, DEF.up), down: ok(v.down, 0, 30, DEF.down), wait: ok(v.wait, 1, 60, DEF.wait), own: Number.isFinite(v.margin) }; };
const own = id => (read().sku || {})[id] || {};
const skuWord = n => plural(n, 'товар', 'товара', 'товаров');

// The lowest price: the seller's own, else the one that leaves the chosen margin (0% — without a loss). Null: cannot be counted.
export function floorOf(s, e = S.econ.get(s.skuId), r = rules(), o = own(s.skuId)) {
  if (o.min > 0) return { price: o.min, own: true };
  if (!e || !e.price || e.purchase === null || e.purchase === undefined || e.comm === null || e.comm === undefined) return null;
  const k = 1 - e.comm / e.price - r.margin / 100;
  return k > 0 ? { price: Math.ceil((e.purchase + (e.logi || 0)) / k / STEP - 1e-9) * STEP, own: false } : null;
}
// A word against a price typed by hand: blocks it when the seller has set the limit, null when the price is fine.
export function floorStop(s, price) {
  const f = floorOf(s), r = rules();
  return f && price < f.price && (f.own || r.own) ? `Ниже вашей минимальной цены ${fs(f.price)} сум. Минимум меняется в разделе «Цены».` : null;
}

// What to do with one price. → { to, kind: 'floor' | 'up' | 'down', why, promo } or null
export function suggest(s, e, { r = rules(), o = own(s.skuId), sold = 0, changed = 0, lead = 14, now = Date.now() } = {}) {
  if (s.blocked || o.off || !e || !(e.price > 0)) return null;
  const f = floorOf(s, e, r, o), cap = o.max > 0 ? o.max : Infinity, price = e.price;
  if (f && price < f.price * 0.995) return { to: f.price, kind: 'floor', why: `ниже минимальной на ${fs(f.price - price)} сум`, promo: s.price >= f.price && !s.setPrice };
  if (changed && now - changed < r.wait * C.DAY) return null; // the last change has to show itself first
  const idle = !sold, slow = e.stock > 0 && (idle || (e.days !== null && e.days > C.SLOW_DAYS));
  if (r.up && !slow && sold && e.stock > 0 && e.days !== null && e.days < lead) {
    const to = Math.min(cap, Math.ceil(price * (1 + r.up / 100) / STEP) * STEP);
    return to > price * 1.005 ? { to, kind: 'up', why: `хватит на ${fs(Math.max(1, Math.round(e.days)))} дн., а поставка идёт ${lead}` } : null;
  }
  if (r.down && slow && f) {
    const to = Math.max(f.price, Math.floor(price * (1 - r.down / 100) / STEP) * STEP);
    return to < price * 0.995 ? { to, kind: 'down', why: idle ? 'нет продаж 30 дней' : `остатка хватит на ${fs(Math.round(e.days))} дн.` } : null;
  }
  return null;
}
// The crossed-out price sent along: the card's higher price stays crossed out if the product sells below it now.
export const crossed = (e, to) => (e.listPrice && e.price && e.listPrice > e.price * 1.03 && e.listPrice > to ? e.listPrice : to);

function rows() {
  const r = rules(), all = read().sku || {}, lead = supply().lead, now = S.now || Date.now(), last = new Map();
  for (const x of priceLog()) last.set(x.sku, Math.max(last.get(x.sku) || 0, x.t));
  return S.skus.map(s => {
    const e = S.econ.get(s.skuId) || {}, o = all[s.skuId] || {}, st = S.stats30.get(C.skuKey(s.skuId)), f = floorOf(s, e, r, o);
    const g = suggest(s, e, { r, o, sold: st ? st.units : 0, changed: last.get(String(s.skuId)) || 0, lead, now });
    const can = e.purchase !== null && e.purchase !== undefined && e.comm !== null && e.comm !== undefined;
    return { sku: s, img: s.image, title: s.title, variant: s.variant || s.code, e, o, f, g, was: can && e.price ? unitAt(e, e.price) : null, will: g && can ? unitAt(e, g.to) : null };
  });
}
const todoRows = () => rows().filter(x => x.g);
const big = x => Math.abs(x.g.to / x.e.price - 1) > 0.5; // a purchase typed with an extra zero looks like this too
const skipped = new Set(), touched = new Set(); // ticks: all suggestions except promo ones and jumps over 50%, unless the seller changed them
const ticked = x => (touched.has(String(x.sku.skuId)) ? !skipped.has(String(x.sku.skuId)) : !x.g.promo && !big(x));

const KIND = { floor: ['bad', 'до минимальной'], up: ['ok', 'поднять'], down: ['idle', 'снизить'] };
const small = t => `<br><span class="muted" style="font-size:12px">${t}</span>`;
const money = v => (v === null ? '—' : `<span class="${v < 0 ? 'apr' : ''}">${fs(v)}</span>`);
export function pagePrices() {
  const r = rules(), all = rows(), sug = all.filter(x => x.g), below = sug.filter(x => x.g.kind === 'floor'), noP = all.filter(x => !x.f && !x.sku.blocked), sel = sug.filter(ticked), log = priceLog().filter(x => S.skuMap.has(x.sku)).sort((a, b) => b.t - a.t);
  const month = log.filter(x => Date.now() - x.t < 30 * C.DAY).length;
  const kpi = (l, v, t) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span><span class="muted" style="font-size:14px">${t}</span></div>`;
  const kpis = `<div class="kpis">${kpi('Ниже минимальной', `<span class="${below.length ? 'apr' : ''}">${fs(below.length)}</span>`, skuWord(below.length))}${kpi('Есть что изменить', fs(sug.length), skuWord(sug.length))}${kpi('Минимум не посчитать', fs(noP.length), 'нет закупки или комиссии')}${kpi('Изменено за 30 дней', fs(month), `${plural(month, 'раз', 'раза', 'раз')}, из Hisob`)}</div>`;
  const pick = { ...C_NAME, h: x => `<span class="row pickrow"><label class="pick"><input type="checkbox" data-price-pick="${esc(x.sku.skuId)}" ${ticked(x) ? 'checked' : ''} aria-label="Выбрать: ${esc(x.title)}, ${esc(x.variant)}"></label>${C_NAME.h(x)}</span>` };
  const sCols = [pick, col('price', 'Сейчас, сум', x => x.e.price), col('to', 'Предлагаем, сум', x => x.g.to, x => `<b>${fs(x.g.to)}</b>${small(`${x.g.to > x.e.price ? '+' : ''}${fp((x.g.to / x.e.price - 1) * 100, 0)}`)}`),
    col('will', 'С продажи, сум', x => x.will, x => (x.will === null ? needBtn(x.sku) : `${money(x.will)}${small(`сейчас ${fs(x.was)}`)}`)),
    col('why', 'Почему', x => ({ floor: 0, up: 1, down: 2 })[x.g.kind], x => `<span class="pill ${KIND[x.g.kind][0]}">${KIND[x.g.kind][1]}</span>${small(x.g.why + (x.g.promo ? '; в карточке цена выше, возможно, идёт акция' : '') + (big(x) ? '; большой скачок, проверьте закупку' : ''))}`, { r: 0, d: 'asc' }),
    { k: 'act', t: '', lbl: '', v: () => null, r: 1, h: x => `<button class="btn ghost sm" data-price-act="one" data-id="${esc(x.sku.skuId)}">Изменить</button>` }];
  const rule = [`минимум: ${r.margin ? `маржа ${r.margin}%` : 'без убытка'}`, r.up ? `кончается раньше поставки (${supply().lead} ${plural(supply().lead, 'день', 'дня', 'дней')}): +${r.up}%` : '', r.down ? `залежался: −${r.down}%` : '', `не чаще раза в ${r.wait} ${plural(r.wait, 'день', 'дня', 'дней')}`].filter(Boolean).join(' · ');
  const sugCard = `<section class="card"><div class="chead"><h2>Предложения по ценам</h2><button class="btn ghost sm" data-price-act="rules">Правила</button></div><span class="muted">${rule}</span>
${sug.length ? `<div class="row"><button class="btn pri sm" data-price-act="apply" ${sel.length ? '' : 'disabled'}>Изменить выбранные${sel.length ? ` · ${fs(sel.length)}` : ''}</button></div>${dtable('suggest', sCols, sug, { sort: { k: 'why', dir: 'asc' }, hl: x => x.g.kind === 'floor' })}` : '<div class="empty">Менять цены сейчас незачем</div>'}
<span class="foot">Сами цены не меняются: в Uzum они уходят после вашего «да». «С продажи» — это цена минус закупка, комиссия и логистика. Как изменятся продажи, Hisob не знает, поэтому меняйте понемногу. Срок поставки меняется в разделе «Остатки».</span></section>`;
  const fCols = [C_NAME, col('price', 'Цена, сум', x => x.e.price), col('min', 'Минимальная, сум', x => (x.f ? x.f.price : null), x => (x.f ? `${fs(x.f.price)}${small(x.f.own ? 'ваша' : r.margin ? `маржа ${r.margin}%` : 'без убытка')}` : needBtn(x.sku))),
    col('gap', 'Запас, сум', x => (x.f && x.e.price ? x.e.price - x.f.price : null), x => (x.f && x.e.price ? money(x.e.price - x.f.price) : '—'), { d: 'asc' }), col('max', 'Не выше, сум', x => x.o.max || null, x => (x.o.max ? fs(x.o.max) : '—')),
    { k: 'act', t: '', lbl: '', v: () => null, r: 1, h: x => `<button class="btn ghost sm" data-price-act="limits" data-id="${esc(x.sku.skuId)}">${x.o.off ? 'Не предлагать' : 'Настроить'}</button>` }];
  const minCard = `<section class="card"><div class="chead"><h2>Минимальные цены</h2><span class="muted">${fs(all.length)} ${skuWord(all.length)}</span></div>${dtable('floors', fCols, all, { sort: { k: 'gap', dir: 'asc' }, hl: x => x.f && x.e.price && x.e.price < x.f.price * 0.995 })}
<span class="foot">${r.own ? 'Ниже минимальной цены Hisob не даст изменить цену ни вручную, ни через помощника.' : 'Пока вы не задали свой минимум или маржу в «Правилах», Hisob только предупреждает о цене в убыток. Когда зададите, ниже минимума цену изменить не даст.'} Скидки и акции, которые включены в кабинете Uzum, он остановить не может.</span></section>`;
  const lCols = [C_NAME, col('t', 'Когда', x => x.t, x => `${dateDM(x.t)}, ${timeHM(x.t)}`, { r: 0 }), col('from', 'Было, сум', x => x.from), col('to', 'Стало, сум', x => x.to), { k: 'act', t: '', lbl: '', v: () => null, r: 1, h: x => (x.from > 0 && x.last ? `<button class="btn ghost sm" data-price-act="back" data-id="${esc(x.sku.skuId)}" data-n="${x.from}">Вернуть</button>` : '') }];
  const seen = new Set(), hist = log.slice(0, 50).map(x => { const s = S.skuMap.get(x.sku), last = !seen.has(x.sku); seen.add(x.sku); return { sku: s, img: s.image, title: s.title, variant: s.variant || s.code, ...x, sku: s, last }; });
  const logCard = hist.length ? `<section class="card"><div class="chead"><h2>Изменения цен</h2><span class="muted">сделанные в Hisob</span></div>${dtable('pricelog', lCols, hist, { sort: { k: 't', dir: 'desc' } })}</section>` : '';
  return `${head('Цены', updated())}${errBanner(['products', 'finance'])}${kpis}${sugCard}${minCard}${logCard}`;
}
export function priceTodo() {
  const n = todoRows(), f = n.filter(x => x.g.kind === 'floor').length;
  return n.length ? [[ico('percent', 20, f ? 'var(--apr)' : 'var(--gain)'), `Проверьте цены: ${fs(n.length)} ${skuWord(n.length)}`, f ? `${fs(f)} ниже минимальной` : 'есть предложения по вашим правилам', '#prices']] : [];
}

function editRules() {
  const r = rules(), n = (k, l, a, b) => field(l, `<input class="input num-in" type="number" name="${k}" min="${a}" max="${b}" step="1" inputmode="numeric" value="${r[k]}">`);
  form(`<h2 class="h2">Правила для цен</h2>${n('margin', 'Минимальная маржа, %. 0: без убытка', 0, 80)}${n('up', 'Товар кончается раньше поставки: поднять на, %', 0, 30)}${n('down', 'Товар залежался: снизить на, %', 0, 30)}${n('wait', 'Менять цену товара не чаще, чем раз в, дней', 1, 60)}<span class="muted" style="font-size:13px">0 выключает повышение или снижение. Ниже минимальной цены Hisob не предложит никогда.</span>${buttons()}`, f => {
    const v = {}; for (const [k, a, b] of [['margin', 0, 80], ['up', 0, 30], ['down', 0, 30], ['wait', 1, 60]]) { const raw = String(f.get(k)).trim(), x = Number(raw); if (raw === '' || !Number.isInteger(x) || x < a || x > b) return `Нужны целые числа: от ${a} до ${b}`; v[k] = x; }
    write({ ...read(), ...v }); render(); toast('Правила сохранены');
  });
}
function editLimits(id) {
  const s = S.skuMap.get(String(id)); if (!s) return;
  const o = own(s.skuId), f = floorOf(s, undefined, rules(), {});
  form(`<h2 class="h2">Границы цены</h2><span class="t2">${esc(s.title)}${s.variant ? ' · ' + esc(s.variant) : ''}</span>${field('Не ниже, сум', `<input class="input num-in" name="min" inputmode="numeric" autocomplete="off" data-money value="${o.min || ''}" placeholder="${f ? `${fs(f.price)} по правилам` : 'не задана'}">`)}${field('Не выше, сум', `<input class="input num-in" name="max" inputmode="numeric" autocomplete="off" data-money value="${o.max || ''}" placeholder="без ограничения">`)}<label class="row" style="gap:10px"><input type="checkbox" name="off" ${o.off ? 'checked' : ''}> Не предлагать новую цену</label>${buttons()}`, d => {
    const min = Math.round(C.money(d.get('min')) || 0), max = Math.round(C.money(d.get('max')) || 0);
    if (min && max && max < min) return '«Не выше» меньше, чем «Не ниже»';
    const v = read(), all = { ...(v.sku || {}) }, x = { ...(min ? { min } : {}), ...(max ? { max } : {}), ...(d.get('off') ? { off: 1 } : {}) };
    if (Object.keys(x).length) all[s.skuId] = x; else delete all[s.skuId];
    write({ ...v, sku: all }); render(); toast('Сохранено');
  });
}
async function apply(list) {
  if (!list.length) return;
  const row = x => `<div class="row" style="justify-content:space-between;gap:12px;padding:6px 0"><span class="ellipsis">${esc(x.title)}${x.sku.variant ? ', ' + esc(x.sku.variant) : ''}</span><span class="num" style="white-space:nowrap">${fs(x.e.price)} → <b>${fs(x.g.to)}</b></span></div>`;
  const cross = list.filter(x => crossed(x.e, x.g.to) > x.g.to).length;
  const go = await ask(`Изменить ${fs(list.length)} ${plural(list.length, 'цену', 'цены', 'цен')} в Uzum?`, `<div style="max-height:40vh;overflow:auto">${list.map(row).join('')}</div>Покупатели увидят новые цены сразу.${list.some(big) ? '<br><b class="apr">Есть цены, которые меняются больше чем наполовину: проверьте закупку и нули.</b>' : ''}${cross ? ` У ${fs(cross)} ${plural(cross, 'товара', 'товаров', 'товаров')} цена из карточки останется зачёркнутой.` : ''}`, [{ t: 'Отмена', v: '' }, { t: 'Да, изменить', v: 'ok', kind: 'pri' }]);
  if (go !== 'ok') return;
  let ok = 0; const bad = [];
  for (const [i, x] of list.entries()) {
    toast(`Меняем цены: ${i + 1} из ${list.length}`, 60000);
    try { await writePrice(x.sku, x.g.to, crossed(x.e, x.g.to), x.e.price); ok++; } catch (e) { bad.push(`${x.title}: ${errText(e, true)}`); if (e.status === 401 || e.status === 403 || e.daily) break; }
  }
  render(); toast(bad.length || ok < list.length ? `Изменено ${ok} из ${list.length}. ${bad[0] || ''}` : `Изменено цен: ${ok}`, bad.length ? 8000 : 3000);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-price-act]'); if (!b) return; const a = b.dataset.priceAct, id = b.dataset.id;
  if (a === 'rules') editRules(); else if (a === 'limits') editLimits(id); else if (a === 'back') doPrice(id, Number(b.dataset.n));
  else if (a === 'one') apply(todoRows().filter(x => String(x.sku.skuId) === id)); else if (a === 'apply') apply(todoRows().filter(ticked));
});
document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.pricePick; if (!id) return;
  touched.add(id); if (e.target.checked) skipped.delete(id); else skipped.add(id); render();
});
