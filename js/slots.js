// «Накладные и время поставки» on the page «Остатки»: supply invoices that wait for delivery, with the time booked for each,
// and a button that hands an invoice to the seller's own Telegram bot (it searches Uzum for a free time and books it).
// Hisob only reads invoices. The bot's name is kept in this browser; its token is never asked for here.
import { S, render, errText } from './app.js?v=40';
import { form, field, buttons } from './money.js?v=40';
import { created } from './draft.js?v=40';
import { api } from './api.js?v=40';
import * as C from './calc.js?v=40';
import { esc, fs, plural, dateDM, dateLong, timeHM, ico, toast, table } from './ui.js?v=40';

const BOT = 'hisob.slotbot', FRESH = 5 * 60000;
const bot = () => { const n = localStorage.getItem(BOT) || ''; return /^[A-Za-z]\w{4,31}$/.test(n) ? n : ''; };

let data = null, job = null, seq = 0; // { t, list, err, truncated }
export function resetSlots() { seq++; job = null; data = null; }
function load(force = false) {
  if (job) return job;
  if (!force && data && Date.now() - data.t < FRESH) return Promise.resolve();
  const my = ++seq;
  job = api.invoices().then(list => ({ t: Date.now(), list, truncated: !!list.truncated, err: '' }), e => ({ t: e.status === -1 ? 0 : Date.now(), list: data && data.list, truncated: !!(data && data.truncated), err: e.status === -1 ? '' : errText(e) }))
    .then(v => { if (my !== seq) return; job = null; data = v; if (S.page === 'stock') render(); });
  return job;
}
// Invoices still on their way, those without a time first.
function waiting() {
  if (!data || !data.list) return [];
  const find = C.invoiceFinder(S.allSkus), shops = new Set(S.shops.map(s => String(s.id)));
  return data.list.filter(x => (S.shopSel === 'all' ? shops.has(String(x.shopId)) : String(x.shopId) === String(S.shopSel))).map(x => C.supplyInvoice(x, find)).filter(x => x.open)
    .sort((a, b) => !!a.slot - !!b.slot || (a.slot && b.slot ? a.slot.from - b.slot.from : (b.created || 0) - (a.created || 0)));
}
// Is the invoice one of the lists collected in Hisob: the same shop, goods and quantities, made around the day of the mark.
export function fromList(inv, lists) {
  const have = {}; for (const l of inv.lines) { if (!l.sku) return false; have[l.sku.skuId] = (have[l.sku.skuId] || 0) + l.sent; }
  const n = Object.keys(have).length;
  return n > 0 && lists.some(d => String(d.shop) === String(inv.shopId) && (inv.created === null || Math.abs(inv.created - d.t) < 3 * C.DAY) && Object.keys(d.items).length === n && Object.entries(d.items).every(([k, q]) => have[k] === q));
}
export async function findCreated() {
  if (job) await job; // the running request may have begun before the invoice was made
  await load(true);
  const c = document.getElementById('slots'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const slotTxt = s => `<b>${dateLong(s.from)}</b><br><span class="muted" style="font-size:12px">${timeHM(s.from)}${s.to ? `–${timeHM(s.to)}` : ''}</span>`;
const link = x => `https://t.me/${bot()}?start=slot_${encodeURIComponent(x.shopId)}_${encodeURIComponent(x.id)}`;
export function slotsCard() {
  load();
  const list = waiting(), none = list.filter(x => !x.slot).length, lists = created(), many = S.shops.length > 1 && S.shopSel === 'all', ready = !!(data && data.list);
  const name = id => (S.shops.find(s => String(s.id) === String(id)) || {}).name || 'Магазин ' + id;
  const btn = x => (x.slot ? '' : bot() ? `<a class="btn pri sm" href="${esc(link(x))}" target="_blank" rel="noopener">Искать время</a>` : '<button class="btn pri sm" data-slot-act="bot">Искать время</button>');
  const rows = list.slice(0, 50).map(x => [`<b>№ ${esc(x.num)}</b><br><span class="muted" style="font-size:12px">${[x.created ? `от ${dateDM(x.created)}` : '', many ? esc(name(x.shopId)) : '', fromList(x, lists) ? 'собрана в Hisob' : ''].filter(Boolean).join(' · ')}</span>`,
    fs(x.sent), esc(x.stock || '—'), x.slot ? slotTxt(x.slot) : '<span class="apr">не выбрано</span>', btn(x)]);
  const body = !ready ? (data && data.err ? '' : '<span class="muted">Загружаем накладные…</span>') : rows.length ? table([{ t: 'Накладная' }, { t: 'Товара, шт', r: 1 }, { t: 'Склад' }, { t: 'Время поставки' }, { t: '', lbl: '', r: 1 }], rows, { stack: true }) : '<div class="empty">Накладных, которые ждут поставки, нет</div>';
  return `<section class="card" id="slots"><div class="chead"><h2>Накладные и время поставки</h2><div class="row wrap" style="gap:10px">${none ? `<span class="muted">без времени: ${fs(none)}</span>` : ''}<button class="btn ghost sm" data-slot-act="reload" ${job ? 'disabled' : ''}>${ico('refresh', 16)}Обновить</button></div></div>
${data && data.err ? `<div class="banner">Накладные не загрузились: ${esc(data.err)}</div>` : ''}${body}
<span class="foot">«Искать время» откроет вашего бота в Telegram: нажмите там «Старт», и он начнёт искать свободное время по своим настройкам. Бот должен быть запущен. ${bot() ? `Сейчас подключён @${esc(bot())}. ` : ''}<button class="linkbtn" data-slot-act="bot">${bot() ? 'Сменить бота' : 'Подключить бота'}</button>${list.length > 50 ? ` Показаны 50 накладных из ${fs(list.length)}.` : ''}</span></section>`;
}

function editBot() {
  form(`<h2 class="h2">Бот для поиска времени</h2><span class="t2">Впишите имя вашего бота. Оно видно в Telegram под названием бота. Токен здесь не нужен.</span>${field('Имя бота', `<input class="input" name="bot" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="60" value="${esc(bot() && '@' + bot())}">`)}${buttons()}`, f => {
    const n = String(f.get('bot') || '').trim().replace(/^(https?:\/\/)?(t\.me\/|@)/i, '');
    if (!/^[A-Za-z]\w{1,28}bot$/i.test(n)) return 'Имя бота пишется латиницей и заканчивается на bot';
    localStorage.setItem(BOT, n); render(); toast('Бот подключён. Нажмите «Искать время» у накладной');
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-slot-act]'); if (!b) return;
  if (b.dataset.slotAct === 'bot') editBot(); else if (b.dataset.slotAct === 'reload') { load(true); render(); }
});
