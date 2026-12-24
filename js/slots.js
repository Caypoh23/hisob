// The time of a supply on the page «Накладные»: a button hands an invoice to the seller's own Telegram bot, which searches
// Uzum for a free time and books it. The bot's name is kept in this browser; its token is never asked for here.
import { S, render } from './app.js?v=69';
import { form, field, buttons } from './money.js?v=69';
import { created } from './draft.js?v=69';
import { loadSupply } from './supply.js?v=69';
import * as C from './calc.js?v=69';
import { esc, toast, ico } from './ui.js?v=69';

const BOT = 'hisob.slotbot';
const bot = () => { const n = localStorage.getItem(BOT) || ''; return /^[A-Za-z]\w{4,31}$/.test(n) ? n : ''; };

// Is the invoice one of the lists collected in Hisob: the same shop, goods and quantities, made around the day of the mark.
export function fromList(inv, lists) {
  const have = {}; for (const l of inv.lines) { if (!l.sku) return false; have[l.sku.skuId] = (have[l.sku.skuId] || 0) + l.sent; }
  const n = Object.keys(have).length;
  return n > 0 && lists.some(d => String(d.shop) === String(inv.shopId) && (inv.created === null || Math.abs(inv.created - d.t) < 3 * C.DAY) && Object.keys(d.items).length === n && Object.entries(d.items).every(([k, q]) => have[k] === q));
}
export async function findCreated() {
  location.hash = '#supply'; await loadSupply(); await loadSupply(true); // a request already on its way may have begun before the invoice was made
}

const link = x => `https://t.me/${bot()}?start=slot_${encodeURIComponent(x.shopId)}_${encodeURIComponent(x.id)}`;
export const seekBtn = x => (bot() ? `<a class="btn pri sm" href="${esc(link(x))}" target="_blank" rel="noopener">Искать время в Telegram ${ico('out', 16)}</a>` : '<button class="btn pri sm" data-slot-act="bot">Искать время в Telegram</button>');
export const madeHere = x => fromList(x, created());
export const botLine = () => `«Искать время» откроет вашего бота: нажмите в нём «Старт», и он начнёт искать свободное время. ${bot() ? `Сейчас подключён @${esc(bot())}. ` : ''}<button class="linkbtn" data-slot-act="bot">${bot() ? 'Сменить бота' : 'Подключить бота'}</button>`;

function editBot() {
  form(`<h2 class="h2">Бот для поиска времени</h2><span class="t2">Впишите имя вашего бота. Оно видно в Telegram под названием бота. Токен здесь не нужен.</span>${field('Имя бота', `<input class="input" name="bot" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="60" value="${esc(bot() && '@' + bot())}">`)}${buttons()}`, f => {
    const n = String(f.get('bot') || '').trim().replace(/^(https?:\/\/)?(t\.me\/|@)/i, '');
    if (!/^[A-Za-z]\w{1,28}bot$/i.test(n)) return 'Имя бота пишется латиницей и заканчивается на bot';
    localStorage.setItem(BOT, n); render(); toast('Бот подключён. Нажмите «Искать время» у накладной');
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-slot-act]'); if (!b) return;
  editBot();
});
