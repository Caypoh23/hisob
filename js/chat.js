// «Помощник»: its own tab, laid out like Telegram. Answers come from Claude Haiku through the Hisob proxy;
// the model only sees a summary of the shop's numbers, and changes happen only after the seller's «да».
import { S, doPrice, confirmOrders, errText } from './app.js?v=5';
import * as C from './calc.js?v=5';
import { api } from './api.js?v=5';
import { esc, fs, timeHM, dateLong, ico, orb, toast, ask, plural } from './ui.js?v=5';

const KEY = 'hisob.chat';
const load = () => { try { const m = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(m) ? m : []; } catch { return []; } };
const save = m => localStorage.setItem(KEY, JSON.stringify(m.slice(-60)));
export const clearChat = () => localStorage.removeItem(KEY);
let busy = false;

function context() {
  const now = Date.now();
  const P = (S.periods || []).map(p => ({ период: `${p.name} (${p.sub})`, выручка: Math.round(p.v.revenue), чистая_прибыль: Math.round(p.v.net), маржа_проц: p.v.revenue ? +(p.v.net / p.v.revenue * 100).toFixed(1) : null, заказов: Math.round(p.v.orderCount || 0), без_закупки_шт: Math.round(p.v.noPurchaseUnits || 0) }));
  const weeks = [];
  for (let i = 4; i >= 0; i--) { const to = C.startOfDay(now) + C.DAY - i * 7 * C.DAY, a = C.aggregate(S.fin, to - 7 * C.DAY, to); weeks.push({ неделя_по: new Date(to - 1).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }), выручка: Math.round(a.revenue), прибыль: Math.round(a.profit), маржа_проц: a.revenue ? +(a.profit / a.revenue * 100).toFixed(1) : null }); }
  const r1 = v => (v === null || v === undefined ? null : Math.round(v));
  const R = S.sumR, [rf, rt] = C.rangeOf(S.range);
  const sel = R ? { с: new Date(rf).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }), по: new Date(rt - 1).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }), выручка: r1(R.revenue), чистая_прибыль: r1(R.net), маржа_проц: R.netMargin === null ? null : +R.netMargin.toFixed(1), заказов: R.orderCount, расходы_uzum: r1(R.expenses),
    прошлый_такой_же_период: S.sumPrev ? { выручка: r1(S.sumPrev.revenue), чистая_прибыль: r1(S.sumPrev.net), заказов: S.sumPrev.orderCount } : null } : null;
  const prods = S.skus.map(s => ({ s, e: S.econ.get(s.skuId), st: S.stats30.get(C.skuKey(s.skuId)) }))
    .sort((a, b) => ((b.st && b.st.revenue) || 0) - ((a.st && a.st.revenue) || 0)).slice(0, 30)
    .map(({ s, e, st }) => ({ skuId: s.skuId, товар: s.title + (s.variant ? ' · ' + s.variant : ''), артикул: s.code, цена: s.price, закупка: e.purchase, комиссия_за_шт: r1(e.comm), логистика_за_шт: r1(e.logi), прибыль_с_продажи: r1(e.unit), маржа_проц: e.margin === null ? null : +e.margin.toFixed(1), продано_30дн: st ? st.units : 0, выручка_30дн: st ? Math.round(st.revenue) : 0, прибыль_30дн: st ? Math.round(st.profit) : 0, возвратов_30дн: st ? st.returns : 0, отмен_до_получения_30дн: st ? st.cancels : 0, остаток: e.stock, хватит_дней: e.days === null ? null : Math.round(e.days), abc: S.abc.get(C.skuKey(s.skuId)) || null, брак: s.defected, недостача: s.missing }));
  const causes = {}; for (const st of S.stats30.values()) for (const [c, n] of Object.entries(st.causes)) causes[c] = (causes[c] || 0) + n;
  return JSON.stringify({ сейчас: new Date(now).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }), магазин: S.shopSel === 'all' ? S.shops.map(s => s.name) : (S.shops.find(s => String(s.id) === String(S.shopSel)) || {}).name, периоды: P, выбранный_на_экране_период: sel, по_неделям: weeks, товары_топ30: prods, всего_sku: S.skus.length, новых_заказов: S.orders.length, причины_возвратов_30дн: causes, sku_без_закупки: S.skus.filter(s => C.purchaseOf(s, null) === null).length });
}

const SYSTEM = `Ты — Hisob AI, помощник продавца на маркетплейсе Uzum Market. Тебе пишут в чат, как в Telegram.
Правила:
- Отвечай на языке вопроса (русский или узбекский), коротко: 2–6 предложений. Можно короткий список или маленькую таблицу в Markdown.
- Деньги — в сумах, тысячи через пробел: 1 250 000 сум. Никаких выдуманных цифр: используй только данные из блока ДАННЫЕ. Если данных не хватает — скажи, чего не хватает.
- Чистая прибыль уже учитывает комиссию, логистику, возвраты, закупку и расходы Uzum. Если у товаров нет закупки, предупреди, что прибыль по ним завышена.
- Ты можешь предложить действие. Добавь его ПОСЛЕДНЕЙ строкой, ровно в таком виде:
ACTION {"type":"price","skuId":<число из данных>,"price":<новая цена в сумах, целое число>}
или
ACTION {"type":"confirm_orders"}
- Не пиши, что действие выполнено: его выполнит продавец кнопкой после подтверждения.
- skuId нужен только для строки ACTION: в тексте ответа называй товар по названию, без skuId.`;

function md(text) {
  const lines = esc(text).replace(/```[a-z]*\n?|```/g, '').split('\n');
  const out = []; let tbl = [];
  const flush = () => { if (!tbl.length) return; const rows = tbl.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r)).map(r => r.replace(/^\s*\||\|\s*$/g, '').split('|').map(c => c.trim())); out.push(`<table>${rows.map((r, i) => `<tr>${r.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table>`); tbl = []; };
  for (const l of lines) { if (/^\s*\|.*\|\s*$/.test(l)) { tbl.push(l); continue; } flush(); out.push(l.replace(/^#{1,4}\s*(.*)$/, '<b>$1</b>').replace(/^\s*[-*]\s+/, '• ')); }
  flush();
  return out.join('\n').replace(/\n*(<table>)/g, '$1').replace(/(<\/table>)\n*/g, '$1').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n{3,}/g, '\n\n').trim();
}

// Lines like «ACTION {...}» (also in backticks or with a colon) become buttons; everything else is the answer.
function parse(text) {
  const actions = []; const keep = [];
  for (const l of String(text || '').split('\n')) {
    const m = l.match(/^\s*`*\s*ACTION\s*:?\s*(\{.*\})\s*`*\s*$/i);
    if (m) { try { const a = JSON.parse(m[1]); if (a && typeof a === 'object') actions.push(a); } catch { /* not an action */ } } else keep.push(l);
  }
  return { text: keep.join('\n').trim(), actions };
}

const validPrice = a => { const p = Number(a.price); return Number.isFinite(p) && p > 0 && p < 1e10 ? Math.round(p) : null; };
function actionLabel(a) {
  if (a.type === 'price') { const s = S.skuMap.get(String(a.skuId)), p = validPrice(a); return s && p ? `Изменить цену: ${fs(p)} сум` : null; }
  if (a.type === 'confirm_orders') return S.orders.length ? `Подтвердить ${S.orders.length} ${plural(S.orders.length, 'заказ', 'заказа', 'заказов')}` : null;
  return null;
}

function msgHtml(m, i, msgs) {
  const prev = msgs[i - 1], day = C.startOfDay(m.t);
  const pill = !prev || C.startOfDay(prev.t) !== day ? `<span class="datepill">${day === C.startOfDay(Date.now()) ? 'Сегодня' : dateLong(m.t)}</span>` : '';
  if (m.role === 'user') return `${pill}<div class="b-out"><span>${esc(m.text)}</span><span class="b-time">${timeHM(m.t)} ${ico('check', 14, 'var(--out-meta)', 2.4)}</span></div>`;
  const acts = (m.actions || []).map((a, j) => ({ a, j, l: actionLabel(a) })).filter(x => x.l && !m.done);
  const kb = acts.length ? `<div class="kb">${acts.map(x => `<button class="pri" data-run="${i}:${x.j}">${esc(x.l)}</button>`).join('')}<button data-run="${i}:no">Не сейчас</button></div>` : '';
  return `${pill}<div class="b-in ${m.err ? 'apr' : ''}"><span>${md(m.text || '')}</span><span class="b-time">${timeHM(m.t)}</span></div>${kb}`;
}

const CHIPS = ['Почему изменилась маржа?', 'Что скоро закончится?', 'Какие товары в минусе?', 'Итоги вчерашнего дня'];
function bodyHtml() {
  const msgs = load();
  const hello = !msgs.length ? `<span class="datepill">Сегодня</span><div class="b-in"><span><b>Привет! Я Hisob AI.</b>\nЗнаю продажи, прибыль, остатки и возвраты вашего магазина. Спросите что угодно — отвечу цифрами. Могу изменить цену или подтвердить заказы, но только после вашего «да».</span><span class="b-time">${timeHM(Date.now())}</span></div>` : '';
  return hello + msgs.map((m, i) => msgHtml(m, i, msgs)).join('') + (busy ? `<div class="b-in" style="padding:12px 14px"><span class="typing"><i></i><i></i><i></i></span></div>` : '');
}
const status = () => busy ? '<span class="ai">печатает…</span>' : 'бот · отвечает по данным вашего магазина';

export function renderChat() {
  const last = load().slice(-1)[0];
  return `<div class="tg"><aside class="tg-list" aria-label="Чаты"><div class="row" style="padding:14px 14px 10px"><span class="row grow" style="gap:8px;height:42px;border-radius:21px;background:var(--s2);padding:0 14px;color:var(--t3)">${ico('search', 18)}Поиск</span></div>
<div class="tg-item" aria-current="true"><span class="tg-av" style="background:var(--ai-fill)">${orb(50)}</span><span class="col grow" style="gap:3px;min-width:0"><span class="row" style="gap:6px"><b>Hisob AI</b><span style="font-size:11px;font-weight:700;border:1px solid currentColor;border-radius:5px;padding:0 4px;opacity:.85">бот</span><span class="muted" style="margin-left:auto;font-size:12px">${last ? timeHM(last.t) : ''}</span></span><span class="muted ellipsis" id="tgLast" style="font-size:14px">${esc(last ? (last.text || '').replace(/\n/g, ' ').slice(0, 60) : 'Спросите о магазине')}</span></span></div>
<a class="tg-item" href="#orders" style="text-decoration:none"><span class="tg-av" style="background:var(--lime);color:#0B0B0D">${ico('bag', 22, '#0B0B0D')}</span><span class="col grow" style="gap:3px"><b>Новые заказы</b><span class="muted ellipsis" style="font-size:14px">${S.orders.length ? S.orders.length + ' ждут подтверждения' : 'новых нет'}</span></span>${S.orders.length ? `<span class="pill" style="background:var(--ai-fill);color:#fff">${S.orders.length}</span>` : ''}</a>
<span class="muted" style="margin-top:auto;padding:18px;font-size:13px">Помощник видит только сводку ваших цифр из Uzum — без данных покупателей. История чата хранится в этом браузере.</span></aside>
<section class="tg-chat" aria-label="Чат с Hisob AI"><header class="tg-head">${orb(44)}<span class="col grow" style="gap:2px;min-width:0"><b style="font-size:17px">Hisob AI</b><span class="muted ellipsis" id="tgStatus" style="font-size:14px">${status()}</span></span><button class="btn ghost sm" data-act="chatclear" title="Очистить чат" aria-label="Очистить чат">${ico('trash', 16)}<span class="hide-sm">Очистить</span></button></header>
<div class="tg-body" id="tgBody"><div class="tg-msgs" id="tgMsgs" aria-live="polite">${bodyHtml()}</div></div>
<div style="background:var(--chat-bg);padding-top:6px"><div class="chips">${CHIPS.map(c => `<button data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
<form class="tg-comp" id="tgForm"><div class="tg-input"><textarea id="tgText" rows="1" maxlength="2000" placeholder="Сообщение" aria-label="Сообщение помощнику"></textarea></div><button class="tg-send" type="submit" id="tgSend" aria-label="Отправить">${ico('send', 22, '#fff')}</button></form></div></section></div>`;
}

function redraw() {
  const m = document.getElementById('tgMsgs'); if (!m) return;
  m.innerHTML = bodyHtml();
  const st = document.getElementById('tgStatus'); if (st) st.innerHTML = status();
  const last = load().slice(-1)[0], lt = document.getElementById('tgLast');
  if (lt) lt.textContent = last ? (last.text || '').replace(/\n/g, ' ').slice(0, 60) : 'Спросите о магазине';
  const b = document.getElementById('tgBody'); if (b) b.scrollTop = b.scrollHeight;
}

async function send(text) {
  text = String(text || '').trim(); if (!text || busy) return;
  if (!S.periods || S.loading) { toast('Данные ещё загружаются'); return; }
  const msgs = load(); msgs.push({ role: 'user', text, t: Date.now() }); save(msgs);
  busy = true; redraw();
  try {
    const hist = msgs.filter(m => !m.err && (m.text || '').trim()).slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
    hist[hist.length - 1] = { role: 'user', content: `ДАННЫЕ:\n${context()}\n\nВОПРОС: ${text}` };
    while (hist.length && hist[0].role !== 'user') hist.shift();
    const reply = await api.ai(SYSTEM, hist);
    const p = parse(reply);
    const m2 = load(); m2.push({ role: 'bot', text: p.text || (p.actions.length ? 'Предлагаю так:' : '…'), actions: p.actions, t: Date.now() }); save(m2);
  } catch (e) {
    const m2 = load(); m2.push({ role: 'bot', text: `Не получилось ответить: ${errText(e)}`, err: true, t: Date.now() }); save(m2);
  }
  busy = false; redraw();
}

async function run(i, j) {
  const msgs = load(), m = msgs[i]; if (!m || m.done) return;
  if (j === 'no') { m.done = true; save(msgs); redraw(); return; }
  const a = (m.actions || [])[Number(j)]; if (!a) return;
  let result = '';
  if (a.type === 'price') {
    const p = validPrice(a), s = S.skuMap.get(String(a.skuId)); if (!p || !s) return;
    const r = await doPrice(s.skuId, p); // the same dialog as on «Товары»: the seller sees and can correct the price
    if (!r) return;
    result = r.ok ? `✓ Цена «${s.title}» изменена: ${fs(r.price)} сум.` : `Не получилось изменить цену: ${r.err}`;
  } else if (a.type === 'confirm_orders') {
    const ids = S.orders.map(o => o.id); if (!ids.length) return;
    if (await ask(`Подтвердить ${ids.length} ${plural(ids.length, 'заказ', 'заказа', 'заказов')}?`, 'Подтверждение уйдёт в Uzum. После него заказы нужно собрать и сдать вовремя.', [{ t: 'Отмена', v: '' }, { t: 'Подтвердить', v: 'ok', kind: 'pri' }]) !== 'ok') return;
    const r = await confirmOrders(ids); result = r.fail.length ? `Подтверждено ${r.ok}. Не прошло ${r.fail.length}: ${r.fail[0].msg}` : `✓ Подтверждено заказов: ${r.ok}.`;
  } else return;
  const now = load(); if (now[i]) now[i].done = true; now.push({ role: 'bot', text: result, t: Date.now() }); save(now);
  if (location.hash === '#ai') redraw();
}

export function bindChat() {
  const f = document.getElementById('tgForm'), ta = document.getElementById('tgText');
  const b = document.getElementById('tgBody'); b.scrollTop = b.scrollHeight;
  f.addEventListener('submit', e => { e.preventDefault(); const v = ta.value; if (!v.trim() || busy) return; ta.value = ''; send(v); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } });
  document.querySelector('.tg').addEventListener('click', async e => {
    const c = e.target.closest('[data-chip]'); if (c) send(c.dataset.chip);
    const r = e.target.closest('[data-run]'); if (r) { const [i, j] = r.dataset.run.split(':'); run(Number(i), j); }
    if (e.target.closest('[data-act="chatclear"]')) { clearChat(); redraw(); }
  });
  const q = sessionStorage.getItem('hisob.q');
  if (q && S.periods && !S.loading) { sessionStorage.removeItem('hisob.q'); send(q); } // otherwise asked after the data loads
}
