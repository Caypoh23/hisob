// «Помощник»: its own tab, laid out like Telegram. Answers come from Claude Haiku through the Hisob proxy;
// the model only sees a summary of the shop's numbers, and changes happen only after the seller's «да».
import { S, doPrice, confirmOrders } from './app.js';
import * as C from './calc.js';
import { api } from './api.js';
import { esc, fs, fp, timeHM, ico, orb, toast, ask } from './ui.js';

const KEY = 'hisob.chat';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const save = m => localStorage.setItem(KEY, JSON.stringify(m.slice(-60)));
let busy = false;

function context() {
  const now = Date.now();
  const P = (S.periods || []).map(p => ({ период: `${p.name} (${p.sub})`, выручка: Math.round(p.v.revenue), чистая_прибыль: Math.round(p.v.net), маржа_проц: p.v.revenue ? +(p.v.net / p.v.revenue * 100).toFixed(1) : null, заказов: Math.round(p.v.orderCount || 0), без_закупки_шт: Math.round(p.v.noPurchaseUnits || 0) }));
  const weeks = [];
  for (let i = 4; i >= 0; i--) { const to = C.startOfDay(now) + C.DAY - i * 7 * C.DAY, a = C.aggregate(S.fin, S.skuMap, to - 7 * C.DAY, to); weeks.push({ неделя_по: new Date(to - 1).toLocaleDateString('ru-RU'), выручка: Math.round(a.revenue), прибыль: Math.round(a.profit), маржа_проц: a.revenue ? +(a.profit / a.revenue * 100).toFixed(1) : null }); }
  const prods = S.skus.map(s => ({ s, e: S.econ.get(s.skuId), st: S.stats30.get(s.skuId) }))
    .sort((a, b) => ((b.st && b.st.revenue) || 0) - ((a.st && a.st.revenue) || 0)).slice(0, 30)
    .map(({ s, e, st }) => ({ skuId: s.skuId, товар: s.title + (s.variant ? ' · ' + s.variant : ''), артикул: s.code, цена: s.price, закупка: e.purchase, комиссия_за_шт: e.comm && Math.round(e.comm), логистика_за_шт: e.logi && Math.round(e.logi), прибыль_с_продажи: e.unit && Math.round(e.unit), маржа_проц: e.margin && +e.margin.toFixed(1), продано_30дн: st ? st.units : 0, выручка_30дн: st ? Math.round(st.revenue) : 0, прибыль_30дн: st ? Math.round(st.profit) : 0, возвратов_30дн: st ? st.returns : 0, остаток: e.stock, хватит_дней: e.days === null ? null : Math.round(e.days), abc: S.abc.get(s.skuId) || null, брак: s.defected, недостача: s.missing }));
  const causes = {}; for (const st of (S.stats30 || new Map()).values()) for (const [c, n] of Object.entries(st.causes)) causes[c] = (causes[c] || 0) + n;
  return JSON.stringify({ сейчас: new Date(now).toLocaleString('ru-RU'), магазин: S.shopSel === 'all' ? S.shops.map(s => s.name) : (S.shops.find(s => String(s.id) === String(S.shopSel)) || {}).name, периоды: P, по_неделям: weeks, товары_топ30: prods, всего_sku: S.skus.length, новых_заказов_FBS: S.orders.length, причины_возвратов_30дн: causes, sku_без_закупки: S.skus.filter(s => C.purchaseOf(s, null) === null).length });
}

const SYSTEM = `Ты — Hisob AI, помощник продавца на маркетплейсе Uzum Market. Тебе пишут в чат, как в Telegram.
Правила:
- Отвечай на языке вопроса (русский или узбекский), коротко: 2–6 предложений. Можно короткий список или маленькую таблицу в Markdown.
- Деньги — в сумах, тысячи через пробел: 1 250 000 сум. Никаких выдуманных цифр: используй только данные из блока ДАННЫЕ. Если данных не хватает — скажи, чего не хватает.
- Чистая прибыль уже учитывает комиссию, логистику, возвраты, закупку и расходы Uzum. Если у товаров нет закупки, предупреди, что прибыль по ним завышена.
- Ты можешь предложить действие. Добавь его ПОСЛЕДНЕЙ строкой, ровно в таком виде:
ACTION {"type":"price","skuId":<число>,"price":<новая цена в сумах>}
или
ACTION {"type":"confirm_orders"}
- Не пиши, что действие выполнено: его выполнит продавец кнопкой после подтверждения.`;

function md(text) {
  const lines = esc(text).replace(/```[a-z]*\n?|```/g, '').split('\n');
  const out = []; let tbl = [];
  const flush = () => { if (!tbl.length) return; const rows = tbl.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r)).map(r => r.replace(/^\s*\||\|\s*$/g, '').split('|').map(c => c.trim())); out.push(`<table>${rows.map((r, i) => `<tr>${r.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table>`); tbl = []; };
  for (const l of lines) { if (/^\s*\|.*\|\s*$/.test(l)) { tbl.push(l); continue; } flush(); out.push(l.replace(/^#{1,4}\s*(.*)$/, '<b>$1</b>').replace(/^\s*[-*]\s+/, '• ')); }
  flush();
  return out.join('\n').replace(/\n*(<table>)/g, '$1').replace(/(<\/table>)\n*/g, '$1').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n{3,}/g, '\n\n').trim();
}

function parse(text) {
  const actions = []; const keep = [];
  for (const l of text.split('\n')) { const m = l.match(/^\s*ACTION\s*(\{.*\})\s*$/); if (m) { try { actions.push(JSON.parse(m[1])); } catch { } } else keep.push(l); }
  return { text: keep.join('\n').trim(), actions };
}

function actionLabel(a) {
  if (a.type === 'price') { const s = S.skuMap.get(Number(a.skuId)); return s ? `Изменить цену: ${fs(a.price)} сум` : null; }
  if (a.type === 'confirm_orders') return S.orders.length ? `Подтвердить ${S.orders.length} заказ(ов)` : null;
  return null;
}

function msgHtml(m, i, msgs) {
  const prev = msgs[i - 1], day = new Date(m.t).toDateString();
  const pill = !prev || new Date(prev.t).toDateString() !== day ? `<span class="datepill">${day === new Date().toDateString() ? 'Сегодня' : new Date(m.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</span>` : '';
  if (m.role === 'user') return `${pill}<div class="b-out"><span>${esc(m.text)}</span><span class="b-time">${timeHM(m.t)} ${ico('check', 14, 'var(--out-meta)', 2.4)}</span></div>`;
  const acts = (m.actions || []).map((a, j) => ({ a, j, l: actionLabel(a) })).filter(x => x.l && !m.done);
  const kb = acts.length ? `<div class="kb">${acts.map(x => `<button class="pri" data-run="${i}:${x.j}">${esc(x.l)}</button>`).join('')}<button data-run="${i}:no">Не сейчас</button></div>` : '';
  return `${pill}<div class="b-in ${m.err ? 'apr' : ''}"><span>${m.html || md(m.text)}</span><span class="b-time">${timeHM(m.t)}</span></div>${kb}`;
}

const CHIPS = ['Почему изменилась маржа?', 'Что скоро закончится?', 'Какие товары в минусе?', 'Итоги вчерашнего дня'];
function bodyHtml() {
  const msgs = load();
  const hello = !msgs.length ? `<span class="datepill">Сегодня</span><div class="b-in"><span><b>Привет! Я Hisob AI.</b>\nЗнаю продажи, прибыль, остатки и возвраты вашего магазина. Спросите что угодно — отвечу цифрами. Могу изменить цену или подтвердить заказы, но только после вашего «да».</span><span class="b-time">${timeHM(Date.now())}</span></div>` : '';
  return hello + msgs.map((m, i) => msgHtml(m, i, msgs)).join('') + (busy ? `<div class="b-in" style="padding:12px 14px"><span class="typing"><i></i><i></i><i></i></span></div>` : '');
}

export function renderChat() {
  const last = load().slice(-1)[0];
  return `<div class="tg"><aside class="tg-list" aria-label="Чаты"><div class="row" style="padding:14px 14px 10px"><span class="row grow" style="gap:8px;height:42px;border-radius:21px;background:var(--s2);padding:0 14px;color:var(--t3)">${ico('search', 18)}Поиск</span></div>
<div class="tg-item" aria-current="true"><span class="tg-av" style="background:var(--ai-fill)">${orb(50)}</span><span class="col grow" style="gap:3px"><span class="row" style="gap:6px"><b>Hisob AI</b><span style="font-size:11px;font-weight:700;border:1px solid currentColor;border-radius:5px;padding:0 4px;opacity:.85">бот</span><span class="muted" style="margin-left:auto;font-size:12px">${last ? timeHM(last.t) : ''}</span></span><span class="muted ellipsis" style="font-size:14px">${esc(last ? (last.text || '').replace(/\n/g, ' ').slice(0, 60) : 'Спросите о магазине')}</span></span></div>
<a class="tg-item" href="#orders" style="text-decoration:none"><span class="tg-av" style="background:var(--lime);color:#0B0B0D">${ico('bag', 22, '#0B0B0D')}</span><span class="col grow" style="gap:3px"><b>Новые заказы</b><span class="muted ellipsis" style="font-size:14px">${S.orders.length ? S.orders.length + ' ждут подтверждения' : 'новых нет'}</span></span>${S.orders.length ? `<span class="pill" style="background:var(--ai-fill);color:#fff">${S.orders.length}</span>` : ''}</a>
<span class="muted" style="margin-top:auto;padding:18px;font-size:13px">Помощник видит только сводку ваших цифр из Uzum. История чата хранится в этом браузере.</span>
<button class="btn ghost sm" data-act="chatclear" style="margin:0 18px 18px">Очистить чат</button></aside>
<section class="tg-chat" aria-label="Чат с Hisob AI"><header class="tg-head">${orb(44)}<span class="col grow" style="gap:2px"><b style="font-size:17px">Hisob AI</b><span class="muted" style="font-size:14px">${busy ? '<span class="ai">печатает…</span>' : 'бот · отвечает по данным вашего магазина'}</span></span></header>
<div class="tg-body" id="tgBody"><div class="tg-msgs" id="tgMsgs">${bodyHtml()}</div></div>
<div style="background:var(--chat-bg);padding-top:6px"><div class="chips">${CHIPS.map(c => `<button data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
<form class="tg-comp" id="tgForm"><div class="tg-input"><textarea id="tgText" rows="1" placeholder="Сообщение" aria-label="Сообщение помощнику"></textarea></div><button class="tg-send" type="submit" id="tgSend" aria-label="Отправить">${ico('send', 22, '#fff')}</button></form></div></section></div>`;
}

function redraw() {
  const m = document.getElementById('tgMsgs'); if (!m) return;
  m.innerHTML = bodyHtml();
  const b = document.getElementById('tgBody'); b.scrollTop = b.scrollHeight;
}

async function send(text) {
  text = text.trim(); if (!text || busy) return;
  if (!S.periods) { toast('Данные ещё загружаются'); return; }
  const msgs = load(); msgs.push({ role: 'user', text, t: Date.now() }); save(msgs);
  busy = true; redraw();
  try {
    const hist = msgs.slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text || ' ' }));
    hist[hist.length - 1] = { role: 'user', content: `ДАННЫЕ:\n${context()}\n\nВОПРОС: ${text}` };
    while (hist.length && hist[0].role !== 'user') hist.shift();
    const reply = await api.ai(SYSTEM, hist);
    const p = parse(reply);
    const m2 = load(); m2.push({ role: 'bot', text: p.text || '…', actions: p.actions, t: Date.now() }); save(m2);
  } catch (e) {
    const m2 = load(); m2.push({ role: 'bot', text: e.status === 0 ? 'Нет связи с сервером Hisob. Он запущен?' : `Не получилось ответить: ${e.message}`, err: true, t: Date.now() }); save(m2);
  }
  busy = false; redraw();
}

async function run(i, j) {
  const msgs = load(), m = msgs[i]; if (!m) return;
  if (j === 'no') { m.done = true; save(msgs); redraw(); return; }
  const a = m.actions[Number(j)]; let result = '';
  if (a.type === 'price') {
    const s = S.skuMap.get(Number(a.skuId)); if (!s) return;
    if (await ask('Изменить цену в Uzum?', `«${esc(s.title)}»: ${fs(s.price)} → <b>${fs(a.price)} сум</b>.<br>Покупатели увидят новую цену сразу.`, [{ t: 'Отмена', v: '' }, { t: 'Да, изменить', v: 'ok', kind: 'pri' }]) !== 'ok') return;
    try { await api.sendPrice(s.shopId, s.productId, [{ skuId: s.skuId, skuTitle: s.variant || s.title, fullPrice: a.price, sellPrice: a.price }]); s.price = a.price; result = `✓ Цена «${s.title}» изменена: ${fs(a.price)} сум.`; }
    catch (e) { result = `Не получилось изменить цену: ${e.message}`; }
  } else if (a.type === 'confirm_orders') {
    const ids = S.orders.map(o => o.id);
    if (await ask(`Подтвердить ${ids.length} заказ(ов)?`, 'Подтверждение уйдёт в Uzum.', [{ t: 'Отмена', v: '' }, { t: 'Подтвердить', v: 'ok', kind: 'pri' }]) !== 'ok') return;
    const r = await confirmOrders(ids); result = r.fail.length ? `Подтверждено ${r.ok}. Ошибка: ${r.fail[0]}` : `✓ Подтверждено заказов: ${r.ok}.`;
  }
  m.done = true; msgs.push({ role: 'bot', text: result, t: Date.now() }); save(msgs); redraw();
}

export function bindChat() {
  const f = document.getElementById('tgForm'), ta = document.getElementById('tgText');
  const b = document.getElementById('tgBody'); b.scrollTop = b.scrollHeight;
  f.addEventListener('submit', e => { e.preventDefault(); const v = ta.value; ta.value = ''; send(v); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
  document.querySelector('.tg').addEventListener('click', async e => {
    const c = e.target.closest('[data-chip]'); if (c) send(c.dataset.chip);
    const r = e.target.closest('[data-run]'); if (r) { const [i, j] = r.dataset.run.split(':'); run(Number(i), j); }
    if (e.target.closest('[data-act="chatclear"]')) { localStorage.removeItem(KEY); redraw(); }
  });
  const q = sessionStorage.getItem('hisob.q'); if (q) { sessionStorage.removeItem('hisob.q'); send(q); }
}
