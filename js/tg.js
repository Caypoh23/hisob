// Telegram bot card on «Подключения». The bot writes while the cabinet is closed (new orders, bad reviews, products
// that ran out, sales at a loss, returns at Uzum's warehouse, a morning summary), so the server keeps the Uzum key,
// encrypted; «Отключить» erases it. Linking: the server gives a one-time code, the seller presses «Старт» in Telegram,
// this card asks the server every 3 seconds until the chat is linked.
import { tgApi, auth, LOCAL } from './api.js?v=29';
import { esc, ico, timeHM, dateDM } from './ui.js?v=29';
import { purchaseOverrides, startOfDay } from './calc.js?v=29';

const PREFS = [['morning', 'Утренняя сводка в 9:00'], ['orders', 'Новые заказы FBS'], ['reviews', 'Плохие отзывы 1–3★'], ['stock', 'Товар закончился / заканчивается'], ['loss', 'Продажа в минус'], ['warehouse', 'Возврат ждёт на складе Uzum']];
const WAIT_MS = 15 * 60000, POLL_MS = 3000, FRESH_MS = 60000, SENT = 'hisob.tgSent';
const T = { tok: null, status: null, err: '', at: 0, loading: null, wait: null, expired: false, timer: null, polling: false, busy: '', ctx: {} };

// Another key (logout, login) starts from scratch.
function sync() {
  if (T.tok === auth.token) return;
  stopPoll();
  Object.assign(T, { tok: auth.token, status: null, err: '', at: 0, loading: null, wait: null, expired: false, busy: '' });
}
const msg = e => (e && e.status === 0 ? 'Нет связи с сервером Hisob' : (e && e.detail) || (e && e.message) || 'Не получилось');
const sigOf = ov => { const j = JSON.stringify(Object.keys(ov || {}).sort().map(k => [k, ov[k]])); let h = 0; for (let i = 0; i < j.length; i++) h = (h * 31 + j.charCodeAt(i)) | 0; return j.length + ':' + h; };
const when = t => { const ms = Date.parse(t); return Number.isFinite(ms) ? (startOfDay(ms) === startOfDay(Date.now()) ? 'сегодня в ' : dateDM(ms) + ', ') + timeHM(ms) : ''; };

// For the key card: is the key also kept on the server for the bot?
export const tgLinked = () => { sync(); return !!(T.status && T.status.linked); };
const head = pill => `<div class="chead"><h2>Telegram-бот</h2>${pill}</div>`;
export function tgCard() {
  sync();
  const s = T.status;
  if (!s && T.err) return `<section class="card">${head('')}<div class="banner">Не получилось узнать, подключён ли бот: ${esc(T.err)}</div><div class="row"><button class="btn ghost sm" data-act="tgRetry">Повторить</button></div></section>`;
  if (!s) return `<section class="card">${head('')}<span class="muted">Проверяем…</span></section>`;
  if (!s.configured) return `<section class="card">${head('<span class="pill idle">Недоступен</span>')}<span class="muted">${LOCAL ? 'Telegram-бот работает в онлайн-версии Hisob: ему нужен сервер, который проверяет магазин, когда кабинет закрыт.' : 'Бот ещё не настроен на сервере Hisob.'}</span></section>`;
  if (s.linked) {
    const p = s.prefs || {}, any = PREFS.some(([k]) => p[k] !== false);
    return `<section class="card">${head('<span class="pill ok">Подключён</span>')}
<span class="t2">Пишет в Telegram${s.name ? ` — <b>${esc(s.name)}</b>` : ''}${s.bot ? ` через <a href="https://t.me/${esc(s.bot)}" target="_blank" rel="noopener">@${esc(s.bot)}</a>` : ''}. Проверяет магазин каждые 30 минут, даже когда кабинет закрыт.</span>
<div class="col" style="gap:8px"><span class="muted" style="font-size:13px">Что присылать</span><div class="row wrap" style="gap:8px">${PREFS.map(([k, l]) => `<button class="chip" data-act="tgPref" data-v="${k}" aria-pressed="${p[k] !== false}">${l}</button>`).join('')}</div>${any ? '' : '<span class="muted" style="font-size:13px">Всё выключено — бот будет молчать.</span>'}</div>
<div class="row wrap" style="gap:10px"><button class="btn pri sm" data-act="tgTest" ${T.busy === 'test' ? 'disabled' : ''}>${T.busy === 'test' ? 'Отправляем…' : 'Прислать сводку сейчас'}</button><button class="btn ghost sm" data-act="tgUnlink" ${T.busy === 'unlink' ? 'disabled' : ''}>Отключить и стереть ключ</button></div>
<span class="foot">${s.error ? `<span class="apr">Последняя проверка не удалась: ${esc(s.error)}.</span> ` : s.lastRun ? `Последняя проверка: ${esc(when(s.lastRun))}. ` : ''}Команды в Telegram: /svodka — сводка, /stop — отключить.</span></section>`;
  }
  if (T.wait) {
    const cmd = '/start ' + T.wait.code;
    return `<section class="card">${head('<span class="pill idle">Ждём «Старт» в Telegram</span>')}
<span class="t2">Откройте бота и нажмите «Старт» — Hisob подключится сам, эту страницу можно не закрывать.</span>
<div class="row wrap" style="gap:10px"><a class="btn pri" href="${esc(T.wait.url)}" target="_blank" rel="noopener" style="min-height:52px">Открыть бота</a><button class="btn ghost sm" data-act="tgCancel">Отмена</button></div>
<span class="muted" style="font-size:14px">или найдите в Telegram <b>@${esc(T.wait.bot)}</b> и отправьте ему <button class="chip" data-act="copy" data-v="${esc(cmd)}" title="Скопировать"><b>${esc(cmd)}</b>${ico('copy', 14)}</button></span>
<span class="foot">Код одноразовый и действует 15 минут.</span></section>`;
  }
  return `<section class="card">${head('<span class="pill idle">Не подключён</span>')}
<span class="t2">Бот пришлёт новые заказы, плохие отзывы, закончившиеся товары, продажи в минус и утреннюю сводку — даже когда кабинет закрыт.</span>
${T.expired ? '<span class="muted" style="font-size:14px">Код устарел — нажмите «Подключить Telegram» ещё раз.</span>' : ''}
<div class="row wrap"><button class="btn pri" data-act="tgLink" ${T.busy === 'link' ? 'disabled' : ''}>${T.busy === 'link' ? 'Подключаем…' : 'Подключить Telegram'}</button></div>
<span class="foot">Чтобы бот писал, когда кабинет закрыт, ключ Uzum хранится на сервере Hisob в зашифрованном виде. Отключение его стирает.</span></section>`;
}

// Asks the server when the settings page opens: at most once a minute (force: now), then redraws with render.
// Safe to call on every render of the settings page.
export function tgLoad(render, force = false) {
  sync();
  if (!auth.token) return Promise.resolve(null);
  if (T.loading) return T.loading;
  if ((T.status || T.err) && !force && Date.now() - T.at < FRESH_MS) return Promise.resolve(T.status);
  const tok = T.tok;
  T.loading = tgApi.status().then(s => { if (tok === T.tok) { T.status = s; T.err = ''; } return s; }, e => { if (tok === T.tok) T.err = msg(e); return null; })
    .finally(() => { if (tok === T.tok) { T.loading = null; T.at = Date.now(); } if (render) render(); });
  return T.loading;
}

function stopPoll() { clearInterval(T.timer); T.timer = null; }
function startPoll() {
  stopPoll();
  T.timer = setInterval(async () => {
    if (!T.wait || T.tok !== auth.token) { stopPoll(); return; }
    if (Date.now() > T.wait.until) { stopPoll(); T.wait = null; T.expired = true; if (T.ctx.render) T.ctx.render(); return; }
    if (document.hidden || T.polling) return;
    T.polling = true;
    try {
      const s = await tgApi.status();
      if (s && s.linked && T.wait) { T.status = s; T.wait = null; stopPoll(); if (T.ctx.toast) T.ctx.toast('Telegram подключён'); if (T.ctx.render) T.ctx.render(); }
    } catch { /* try again in 3 seconds */ } finally { T.polling = false; }
  }, POLL_MS);
}

// The card's buttons (data-act starting with «tg»). Returns false for anything else.
export async function tgAction(act, el, { ask, toast = () => {}, render = () => {} } = {}) {
  sync();
  T.ctx = { toast, render };
  const s = T.status;
  if (act === 'tgRetry') { tgLoad(render, true); return true; }
  if (act === 'tgCancel') { stopPoll(); T.wait = null; render(); return true; }
  if (act === 'tgLink') {
    if (T.busy) return true;
    T.busy = 'link'; T.expired = false; render();
    try {
      const ov = purchaseOverrides.all(), r = await tgApi.link({ purchase: ov });
      T.wait = { code: r.code, url: r.url, bot: r.bot, until: Date.now() + WAIT_MS - 5000 };
      try { localStorage.setItem(SENT, sigOf(ov)); } catch { /* full storage: sent again next time */ }
      startPoll();
    } catch (e) { toast('Не получилось подключить: ' + msg(e), 6000); }
    T.busy = ''; render();
    return true;
  }
  if (!s || !s.linked) return act.startsWith('tg');
  if (act === 'tgPref') {
    const k = el && el.dataset.v; if (!PREFS.some(([x]) => x === k)) return true;
    const on = (s.prefs || {})[k] !== false;
    s.prefs = { ...s.prefs, [k]: !on }; render();
    try { const r = await tgApi.prefs({ prefs: { [k]: !on } }); if (r && r.prefs && T.status === s) { s.prefs = r.prefs; render(); } }
    catch (e) { s.prefs = { ...s.prefs, [k]: on }; render(); toast('Не сохранилось: ' + msg(e), 5000); }
    return true;
  }
  if (act === 'tgTest') {
    if (T.busy) return true;
    T.busy = 'test'; render();
    try { await tgApi.test(); toast('Сводка отправлена в Telegram'); }
    catch (e) { toast(msg(e), 6000); if (e && (e.status === 404 || e.status === 410)) { T.busy = ''; await tgLoad(render, true); } }
    T.busy = ''; render();
    return true;
  }
  if (act === 'tgUnlink') {
    if (T.busy) return true;
    const go = ask ? await ask('Отключить Telegram-бота?', 'Бот перестанет писать, а ключ Uzum будет стёрт с сервера Hisob. Подключить снова можно в любой момент.', [{ t: 'Отмена', v: '' }, { t: 'Отключить', v: 'ok', kind: 'pri' }]) : 'ok';
    if (go !== 'ok') return true;
    T.busy = 'unlink'; render();
    try {
      await tgApi.unlink();
      T.status = { ...s, linked: false, name: null, lastRun: null, error: null };
      try { localStorage.removeItem(SENT); } catch { /* nothing to remove */ }
      toast('Бот отключён, ключ стёрт с сервера');
    } catch (e) { toast('Не получилось отключить: ' + msg(e), 6000); }
    T.busy = ''; render();
    return true;
  }
  return act.startsWith('tg');
}

// Purchase prices set in Hisob reach the bot, so its profit matches the cabinet. Sent only when linked and changed.
export async function tgSyncPurchase(overrides) {
  if (LOCAL || !auth.token) return;
  const ov = overrides || purchaseOverrides.all();
  const s = await tgLoad(null);
  if (!s || !s.linked) return;
  const sig = sigOf(ov);
  try { if (localStorage.getItem(SENT) === sig) return; } catch { /* no storage: send */ }
  try { await tgApi.prefs({ purchase: ov }); localStorage.setItem(SENT, sig); } catch { /* the next change or load tries again */ }
}
