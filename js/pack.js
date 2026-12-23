// FBS orders on the page «Заказы»: packing with a barcode scanner, control of what is already in the parcel, labels,
// cancelling, and reminders of deadlines. What is packed is kept in this browser only; labels and cancelling go to Uzum.
import { S, render, errText, ordersOf, needOrders, dropOrder } from './app.js?v=43';
import { api } from './api.js?v=43';
import * as C from './calc.js?v=43';
import { form, field } from './money.js?v=43';
import { esc, fs, plural, dateDM, timeHM, ico, thumb, toast, ask } from './ui.js?v=43';

const KEY = 'hisob.pack', SIZE = 'hisob.label', REMIND = 'hisob.remind', TOLD = 'hisob.reminded', KEEP = 14 * C.DAY, HOUR = 3600000;
const read = (k, dflt) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? dflt; } catch { return dflt; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
export const orderWord = n => plural(n, 'заказ', 'заказа', 'заказов');
const until = o => C.toMs(o.deliverUntil) || Infinity;

// ---------------- what is in the parcel ----------------
// { orderId: { t, got: { line: units } } }; a line is the order item's own id, or its place when Uzum gave none.
const lineKey = (it, i) => String(it.id ?? 'n' + i);
export function linesOf(o, state = read(KEY, {})) {
  const got = (state[o.id] || {}).got || {};
  return (o.orderItems || []).map((it, i) => {
    const s = it._sku, need = Math.max(0, (C.num(it.amount) || 1) - (C.num(it.cancelled) || 0));
    return { key: lineKey(it, i), s, need, got: Math.min(need, got[lineKey(it, i)] || 0), title: it.productTitle || (s && s.title) || it.skuTitle || it.title || 'Товар', variant: it.skuCharValue || (s && s.variant) || '',
      codes: [s && s.barcode, it.barcode, s && s.sellerItemCode, s && s.article, it.sellerSkuCode, it.sellerItemCode, s && s.skuId].filter(Boolean).map(norm), barcode: (s && s.barcode) || it.barcode || '' };
  }).filter(l => l.need > 0);
}
const norm = v => String(v).trim().toLowerCase();
export const packed = (o, state) => { const l = linesOf(o, state), sum = f => l.reduce((a, x) => a + f(x), 0); return { got: sum(x => x.got), need: sum(x => x.need), done: l.length > 0 && l.every(x => x.got >= x.need) }; };
function setGot(o, key, n) {
  const all = read(KEY, {}), now = Date.now();
  for (const k of Object.keys(all)) if (now - all[k].t > KEEP) delete all[k];
  const cur = all[o.id] || { got: {} }; cur.t = now; if (n > 0) cur.got[key] = n; else delete cur.got[key];
  if (Object.keys(cur.got).length) all[o.id] = cur; else delete all[o.id];
  write(KEY, all);
}
// One scan. With an order in hand the item must belong to it; otherwise the most urgent order that still needs it is taken.
// → { ok, order, line, done } or { ok: false, why, order }
export function scan(code, orders, current, state = read(KEY, {})) {
  const c = norm(code), has = o => linesOf(o, state).filter(l => l.codes.includes(c));
  if (!c) return { ok: false, why: '' };
  if (current) {
    const mine = has(current), line = mine.find(l => l.got < l.need);
    if (line) return { ok: true, order: current, line, done: linesOf(current, state).every(l => (l.key === line.key ? l.got + 1 : l.got) >= l.need) };
    if (mine.length) return { ok: false, order: current, why: `Лишняя штука: «${mine[0].title}» уже собран полностью` };
    const other = orders.find(o => has(o).some(l => l.got < l.need));
    return { ok: false, order: current, why: `Этого товара нет в заказе № ${current.id}${other ? `. Он нужен в заказе № ${other.id}` : ''}` };
  }
  const list = orders.slice().sort((a, b) => until(a) - until(b)), o = list.find(x => has(x).some(l => l.got < l.need));
  if (o) return scan(code, orders, o, state);
  return { ok: false, why: list.some(x => has(x).length) ? 'Все заказы с этим товаром уже собраны' : `Код ${String(code).trim()} не найден в заказах на сборке` };
}
// What to take from the shelf for all the orders not packed yet.
export function pickList(orders, state = read(KEY, {})) {
  const m = new Map();
  for (const o of orders) for (const l of linesOf(o, state)) { const n = l.need - l.got; if (n <= 0) continue; const k = l.s ? 's' + l.s.skuId : l.title + l.variant, r = m.get(k) || { ...l, n: 0, orders: 0 }; r.n += n; r.orders++; m.set(k, r); }
  return [...m.values()].sort((a, b) => b.n - a.n || a.title.localeCompare(b.title, 'ru'));
}

// ---------------- parts of the page «Заказы» ----------------
const labelled = o => (o.scheme || 'FBS') === 'FBS';
export function packHead(key, list) {
  if (key !== 'packing' && key !== 'pending') return '';
  const labels = list.filter(labelled).length;
  return `${key === 'packing' ? `<button class="btn pri" data-pack-act="open">${ico('box', 18)}Собрать со сканером</button>` : ''}${labels > 1 ? `<button class="btn ghost" data-pack-act="labels" data-v="${key}">Этикетки · ${fs(labels)}</button>` : ''}`;
}
export function packCell(key, o) {
  const id = `data-id="${esc(o.id)}"`, cancel = `<button class="btn ghost sm" data-pack-act="cancel" ${id}>Отменить</button>`, label = labelled(o) ? `<button class="btn ghost sm" data-pack-act="label" ${id}>Этикетка</button>` : '';
  if (key === 'new') return cancel;
  if (key === 'pending') return label;
  if (key !== 'packing') return '';
  const p = packed(o);
  return `<button class="btn ${p.done ? 'ghost' : 'pri'} sm" data-pack-act="open" ${id}>${p.done ? ico('check', 16) + 'Собран' : p.got ? `Собрано ${p.got} из ${p.need}` : 'Собрать'}</button>${label}${cancel}`;
}
export const packNote = o => (o.identifierRequired ? '<br><span class="apr" style="font-size:12px">нужен код маркировки: внесите его в кабинете Uzum</span>' : '');

// ---------------- packing window ----------------
let audio = null;
function beep(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const g = audio.createGain(), t = audio.currentTime; g.connect(audio.destination); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + (ok ? 0.15 : 0.5));
    const o = audio.createOscillator(); o.type = ok ? 'sine' : 'square'; o.frequency.value = ok ? 1050 : 190; o.connect(g); o.start(t); o.stop(t + (ok ? 0.15 : 0.5));
  } catch { /* no sound */ }
}
async function openPack(id) {
  const orders = () => ordersOf('packing').slice().sort((a, b) => until(a) - until(b));
  let cur = id ? orders().find(o => String(o.id) === String(id)) || null : null, msg = null;
  const d = document.createElement('dialog'); d.className = 'packdlg'; document.body.appendChild(d);
  const line = l => `<div class="row packline ${l.got >= l.need ? 'full' : ''}">${thumb(l.s && l.s.image)}<span class="col grow" style="min-width:0;gap:0"><b>${esc(l.title)}</b><span class="muted" style="font-size:13px">${esc([l.variant, l.barcode ? `штрихкод ${l.barcode}` : 'штрихкода нет'].filter(Boolean).join(' · '))}</span></span><b class="num ${l.got >= l.need ? 'gain' : ''}" style="font-size:18px">${l.got} из ${l.need}</b><span class="row" style="gap:6px"><button class="btn ghost sm" data-p="minus" data-n="${esc(l.key)}" aria-label="Убрать 1 шт: ${esc(l.title)}" ${l.got ? '' : 'disabled'}>−</button><button class="btn ghost sm" data-p="plus" data-n="${esc(l.key)}" aria-label="Добавить 1 шт без сканера: ${esc(l.title)}" ${l.got < l.need ? '' : 'disabled'}>+</button></span></div>`;
  const draw = () => {
    const list = orders(), state = read(KEY, {}), left = list.filter(o => !packed(o, state).done);
    let body;
    if (cur) {
      const p = packed(cur, state), du = C.toMs(cur.deliverUntil);
      body = `<div class="row wrap" style="justify-content:space-between;gap:8px 16px"><b style="font-size:18px">Заказ № ${esc(cur.id)}</b><span class="t2">${du ? `сдать до ${dateDM(du)}, ${timeHM(du)}` : ''}</span></div><div class="col" style="gap:0">${linesOf(cur, state).map(line).join('')}</div>${packNote(cur).replace('<br>', '')}
<div class="row wrap" style="gap:10px">${p.done && labelled(cur) ? '<button class="btn pri" data-p="label">Этикетка заказа</button>' : ''}<button class="btn ghost" data-p="next">${p.done ? 'Следующий заказ' : 'Отложить заказ'}</button></div>`;
    } else {
      const take = pickList(list, state);
      body = `<b style="font-size:18px">Взять с полки</b>${take.length ? `<div class="col" style="gap:0">${take.map(l => `<div class="row packline">${thumb(l.s && l.s.image)}<span class="col grow" style="min-width:0;gap:0"><b>${esc(l.title)}</b><span class="muted" style="font-size:13px">${esc(l.variant)}</span></span><b class="num" style="font-size:18px">${fs(l.n)} шт</b><span class="muted packin">в ${fs(l.orders)} ${plural(l.orders, 'заказе', 'заказах', 'заказах')}</span></div>`).join('')}</div>` : '<div class="empty">Всё собрано</div>'}`;
    }
    d.innerHTML = `<div class="col" style="gap:14px"><div class="row" style="justify-content:space-between;gap:12px"><h2 class="h2">Сборка заказов</h2><button class="btn ghost sm" data-p="close">Закрыть</button></div>
<span class="t2">Собрано ${fs(list.length - left.length)} из ${fs(list.length)} ${plural(list.length, 'заказа', 'заказов', 'заказов')}. Проведите сканером по товару: Hisob сам найдёт заказ и проверит, то ли вы кладёте.</span>
<input class="input" name="scan" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Штрихкод или код товара, затем Enter" aria-label="Штрихкод товара">
<div class="packmsg ${msg ? (msg.ok ? 'ok' : 'bad') : ''}" role="alert">${msg ? esc(msg.t) : 'Жду сканер'}</div>${body}</div>`;
    d.querySelector('input').focus();
  };
  const put = (o, l, n) => { setGot(o, l.key, n); draw(); };
  d.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.name !== 'scan') return;
    e.preventDefault(); const v = e.target.value.trim(); if (!v) return;
    if (cur && packed(cur).done) cur = null; // the parcel in hand is complete: the next item opens the next order
    const r = scan(v, orders(), cur); beep(r.ok);
    if (!r.ok) { msg = { ok: false, t: r.why }; draw(); return; }
    cur = r.order; msg = { ok: true, t: r.done ? `Заказ № ${r.order.id} собран` : `Верно: ${r.line.title}, ${r.line.got + 1} из ${r.line.need}` };
    put(r.order, r.line, r.line.got + 1);
  });
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-p]'); if (!b) return; const a = b.dataset.p;
    if (a === 'close') d.close(); else if (a === 'next') { cur = null; msg = null; draw(); } else if (a === 'label') { const o = cur; printLabels([o]); }
    else { const l = linesOf(cur).find(x => x.key === b.dataset.n), n = l.got + (a === 'plus' ? 1 : -1); msg = null; put(cur, l, n); }
  });
  d.addEventListener('close', () => { d.remove(); render(); });
  draw(); d.showModal(); d.querySelector('input').focus();
}

// ---------------- labels ----------------
const pdfLib = async () => { // only to put several labels into one file
  if (!window.PDFLib) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js'; sc.integrity = 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI'; sc.crossOrigin = 'anonymous'; sc.onload = res; sc.onerror = () => { sc.remove(); rej(new Error('не загрузилась библиотека для печати, проверьте интернет')); }; document.head.appendChild(sc); });
  return window.PDFLib;
};
const bytes = b64 => Uint8Array.from(atob(String(b64).replace(/^data:[^,]*,/, '').replace(/\s/g, '')), c => c.charCodeAt(0));
async function printLabels(orders) {
  const size = localStorage.getItem(SIZE) === 'BIG' ? 'BIG' : 'LARGE', n = orders.length;
  const d = form(`<h2 class="h2">${n > 1 ? `Этикетки: ${fs(n)} ${orderWord(n)}` : `Этикетка заказа № ${esc(orders[0].id)}`}</h2>${field('Размер наклейки', `<select class="input" name="size"><option value="LARGE" ${size === 'LARGE' ? 'selected' : ''}>58 × 40 мм</option><option value="BIG" ${size === 'BIG' ? 'selected' : ''}>43 × 25 мм</option></select>`)}<div class="col" data-out style="gap:8px"></div>
<div class="row wrap" style="justify-content:flex-end;gap:10px"><button type="button" class="btn ghost" data-x="cancel">Закрыть</button><button class="btn pri" value="ok">Подготовить</button></div>`, f => { make(f.get('size')); return ' '; });
  let url = null; const out = d.querySelector('[data-out]'), go = d.querySelector('[value=ok]');
  d.addEventListener('close', () => { if (url) setTimeout(() => URL.revokeObjectURL(url), 60000); });
  async function make(s) {
    localStorage.setItem(SIZE, s); go.disabled = true; const parts = [], bad = [];
    for (const [i, o] of orders.entries()) {
      out.innerHTML = `<span class="muted">Получаем из Uzum: ${i + 1} из ${n}</span>`;
      try { const doc = [].concat(await api.label(o.id, s)).filter(Boolean); if (!doc.length) throw new Error('Uzum не прислал этикетку'); parts.push(...doc.map(bytes)); } catch (e) { bad.push(`№ ${o.id}: ${errText(e)}`); }
      if (!d.open) return;
    }
    try {
      let file = parts[0];
      if (parts.length > 1) { const L = await pdfLib(), all = await L.PDFDocument.create(); for (const p of parts) { const x = await L.PDFDocument.load(p); (await all.copyPages(x, x.getPageIndices())).forEach(pg => all.addPage(pg)); } file = await all.save(); }
      if (url) URL.revokeObjectURL(url); url = file ? URL.createObjectURL(new Blob([file], { type: 'application/pdf' })) : null;
    } catch (e) { bad.push(errText(e)); url = null; }
    go.disabled = false; go.textContent = 'Подготовить ещё раз'; go.className = 'btn ghost';
    out.innerHTML = `${url ? `<a class="btn pri" href="${url}" target="_blank" rel="noopener">Открыть и напечатать</a>` : ''}${bad.length ? `<div class="banner">Не получилось: ${bad.slice(0, 5).map(esc).join('<br>')}${bad.length > 5 ? `<br>и ещё ${bad.length - 5}` : ''}</div>` : ''}`;
  }
}

// ---------------- cancelling ----------------
const REASONS = [['OUT_OF_STOCK', 'Нет в наличии'], ['OUT_OF_PACKAGE', 'Нет упаковки'], ['OUT_OF_TIME', 'Не успеваю собрать'], ['OTHER', 'Другая причина']];
function cancelOrder(o) {
  const d = form(`<h2 class="h2">Отменить заказ № ${esc(o.id)}?</h2><span class="t2">${linesOf(o, {}).map(l => `${esc(l.title)}: ${l.need} шт`).join('<br>')}</span>
<label class="col" style="gap:6px"><span class="muted" style="font-size:13px">Причина</span><select class="input" name="reason">${REASONS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
${field('Комментарий для Uzum', '<input class="input" name="comment" maxlength="300" autocomplete="off" placeholder="необязательно">')}<span class="apr" style="font-size:14px">Отмена уйдёт в Uzum сразу, вернуть заказ будет нельзя.</span>
<div class="row wrap" style="justify-content:flex-end;gap:10px"><button type="button" class="btn ghost" data-x="cancel">Не отменять</button><button class="btn pri" value="ok">Отменить заказ</button></div>`, f => {
    const reason = String(f.get('reason')), comment = String(f.get('comment') || '').trim();
    if (reason === 'OTHER' && !comment) return 'Напишите причину в комментарии';
    api.cancelOrder(o.id, reason, comment).then(() => { dropOrder(o.id); toast(`Заказ № ${o.id} отменён`); }, e => toast('Не получилось: ' + errText(e, true), 7000));
    return '';
  });
  return d;
}

// ---------------- deadlines ----------------
const left = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };
// Line for «Нужно сделать»: orders to hand over within a day.
export function packTodo(now = Date.now()) {
  needOrders('packing');
  const l = ordersOf('packing').filter(o => until(o) - now < C.DAY); if (!l.length) return [];
  const t = Math.min(...l.map(until));
  return [[ico('clock', 20, 'var(--apr)'), `Сдать за сутки: ${fs(l.length)} ${orderWord(l.length)}`, t > now ? `ближайший через ${left(t - now)}` : 'у первого срок уже прошёл', '#orders', '', 'packing']];
}
// What to remind of now: each order once at every mark. told: { "id:kind:minutes": time }.
export function dueNow(fresh, packing, told, now = Date.now()) {
  const out = [], look = (list, at, kind, marks) => { for (const o of list) { const t = C.toMs(at(o)), m = t ? (t - now) / 60000 : null; if (m === null || m <= 0) continue; const mark = marks.find(x => m <= x); if (mark && !told[`${o.id}:${kind}:${mark}`]) out.push({ o, kind, key: `${o.id}:${kind}:${mark}`, left: t - now }); } };
  look(fresh, o => o.acceptUntil, 'accept', [15, 60]); look(packing, o => o.deliverUntil, 'deliver', [60, 180]);
  return out.sort((a, b) => a.left - b.left);
}
const remindOn = () => localStorage.getItem(REMIND) === '1';
export const remindBtn = () => `<button class="btn ghost" data-pack-act="remind" aria-pressed="${remindOn()}" title="За 60 и 15 минут до конца подтверждения, за 3 часа и за час до сдачи. Работает, пока Hisob открыт">${ico('clock', 18)}${remindOn() ? 'Напоминания включены' : 'Напоминать о сроках'}</button>`;
let lastPull = 0, pulling = false;
async function tick() {
  if (!remindOn() || !S.shops.length || S.loading || S.refreshing) return;
  const now = Date.now();
  if (now - lastPull > 5 * 60000 && !pulling) { pulling = true; lastPull = now; try { await needOrders('packing', true); } catch { /* the next time */ } pulling = false; }
  const told = read(TOLD, {}), l = dueNow(ordersOf('new'), ordersOf('packing'), told, Date.now()); if (!l.length) return;
  for (const k of Object.keys(told)) if (now - told[k] > KEEP) delete told[k];
  l.forEach(x => { told[x.key] = now; }); write(TOLD, told);
  const part = k => { const a = l.filter(x => x.kind === k); return a.length ? `${k === 'accept' ? 'Подтвердить' : 'Сдать'}: ${a.length} ${orderWord(a.length)}, первый через ${left(a[0].left)}` : ''; }, text = [part('accept'), part('deliver')].filter(Boolean).join('. ');
  beep(false); toast(text, 8000);
  if ('Notification' in window && Notification.permission === 'granted') try { const n = new Notification('Hisob: сроки заказов', { body: text, tag: 'hisob-orders' }); n.onclick = () => { window.focus(); location.hash = '#orders'; n.close(); }; } catch { /* phones allow it only for installed apps */ }
}
setInterval(tick, 60000);

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pack-act]'); if (!b) return;
  const a = b.dataset.packAct, find = () => [...ordersOf('new'), ...ordersOf('packing'), ...ordersOf('pending')].find(o => String(o.id) === b.dataset.id);
  if (a === 'open') openPack(b.dataset.id);
  else if (a === 'label') { const o = find(); if (o) printLabels([o]); }
  else if (a === 'labels') printLabels(ordersOf(b.dataset.v).filter(labelled).sort((x, y) => until(x) - until(y)));
  else if (a === 'cancel') { const o = find(); if (o) cancelOrder(o); }
  else if (a === 'remind') {
    if (remindOn()) { localStorage.removeItem(REMIND); render(); toast('Напоминания выключены'); return; }
    const p = 'Notification' in window ? await Notification.requestPermission().catch(() => 'denied') : 'none';
    localStorage.setItem(REMIND, '1'); render(); tick();
    if (p !== 'granted') await ask('Напоминания включены', 'Hisob подаст звук и покажет строку внизу страницы. Уведомления поверх других окон запрещены в браузере: их можно разрешить в настройках сайта.', [{ t: 'Понятно', v: 'ok', kind: 'pri' }]);
    else toast('Напомним, пока Hisob открыт');
  }
});
