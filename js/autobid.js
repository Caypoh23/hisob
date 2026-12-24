// Автоставка: this page decides how much a product may pay for ads, the local Hisob server (autobid.py) changes the bids
// in the cabinet, where it has a sign-in of its own. The page gives it the ceiling of the bid and the days of stock of
// every product, shows what it did and lets the seller start or stop it. The published site has no such server: there
// the card only says where the autobid lives, and everything else in «Реклама» works as before.
import { S, render, dtable, col } from './app.js?v=54';
import { form, field, buttons, adBudget } from './money.js?v=54';
import { skusOf, pctTxt } from './ads.js?v=54';
import { capOf, evenOf, stockOf, mergeLog, goods, fold } from './adplan.js?v=54';
import { adMode, adTarget } from './adrules.js?v=54';
import { hours } from './adlab.js?v=54';
import { esc, fs, fp, plural, ico, toast, ask, dateDM } from './ui.js?v=54';

const HERE = ['localhost', '127.0.0.1'].includes(location.hostname) || !!window.HISOB_LOCAL, LOCAL = 'http://localhost:8787/app.html#ads', EVERY = 60e3, RESEND = 30 * 60e3;
export const auto = { on: null, data: null, busy: false, at: 0, sent: '', sentAt: 0 };
const onPage = () => location.hash.startsWith('#ads');
const quiet = () => { if (onPage() && !document.querySelector('dialog[open]')) render(); };

async function call(path, body) {
  const r = await fetch(path.slice(1), { method: body ? 'POST' : 'GET', headers: { 'X-Hisob': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path === '/ads/revert' ? 6e5 : body ? 60e3 : 5e3) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(new Error((j && j.error) || 'Hisob не ответил'), { said: !!j });
  return j;
}
const take = d => { auto.on = true; auto.data = d; mergeLog(d.log); };

// Bids by the hour: a switch in this browser, the plan itself goes to the server with the ceilings.
const HOURS = 'hisob.adhours';
export const hoursOn = () => localStorage.getItem(HOURS) === '1';
// What the autobid may do with each product. One selected shop of several is not the whole picture, so nothing is sent then.
function limits() {
  if (!S.econ.size || !S.payments.length || (S.shopSel !== 'all' && S.shops.length > 1)) return null;
  const out = [];
  for (const pid of new Set(S.skus.map(s => String(s.productId)))) {
    const st = stockOf(pid), cap = capOf(pid);
    out.push({ pid: Number(pid), title: (skusOf(pid)[0] || {}).title || '', max: cap === null ? null : Math.max(-1000, Math.min(99, cap)), days: !(st.stock > 0) ? 0 : st.days === null ? 365 : Math.floor(st.days), goal: adMode(pid), even: evenOf(pid) });
  }
  const b = adBudget(), h = hoursOn() ? hours() : null;
  return { limits: out, shops: S.shops.map(s => Number(s.id)).filter(Boolean), hours: h && h.ok ? h.plan : '', budget: b ? { limit: b.limit, spent: Math.round(b.spent), tail: Math.round(b.tail), rate: Math.round(b.rate), month: new Date(b.from + 864e5).toISOString().slice(0, 7) } : null };
}
async function sync(force = false) {
  if (!HERE || auto.busy || (!force && Date.now() - auto.at < EVERY)) return;
  auto.busy = true; auto.at = Date.now(); const was = JSON.stringify(auto.data), wasOn = auto.on;
  try {
    take(await call('/ads'));
    if (!auto.data.signed) throw Object.assign(new Error(''), { said: true });
    const l = limits(), key = JSON.stringify(l);
    if (l && (key !== auto.sent || Date.now() - auto.sentAt > RESEND)) { take(await call('/ads/config', l)); auto.sent = key; auto.sentAt = Date.now(); }
  } catch (e) { if (!e.said) { auto.on = false; auto.data = null; } }
  auto.busy = false; if (auto.on !== wasOn || JSON.stringify(auto.data) !== was) quiet();
}
async function set(body, said) {
  try { take(await call('/ads/config', body)); toast(said); } catch (e) { toast(e.said ? e.message : 'Hisob на компьютере не отвечает'); if (!e.said) auto.on = false; }
  render(); for (const ms of [4e3, 15e3, 40e3]) setTimeout(() => sync(true), ms); // a pass starts at once
}

export const cabAds = pid => (auto.data ? auto.data.ads.filter(a => String(a.pid) === String(pid)) : []);
// The autobid looks after this product, so the page gives no advice about its bid.
export const isAuto = pid => !!auto.data && auto.data.mode === 'on' && !auto.data.skip.map(String).includes(String(pid)) && cabAds(pid).some(a => a.status === 'ACTIVE');
// A change by a press: it is made in the cabinet now. Returns the text of an error or ''.
export async function cabDo(pid, kind, bid) {
  try { take(await call('/ads/bid', { pid: Number(pid), kind, ...(bid ? { bid } : {}) })); return ''; } catch (e) { return e.said ? e.message : 'Нет ответа. Проверьте ставку в кабинете.'; }
}

// ---------------- the card ----------------
const MODE = { off: ['idle', 'Выключена'], trial: ['ai', 'Пробный режим'], on: ['ok', 'Работает'] };
const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'только что' : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : dateDM(t); };
const btn = (a, t, k = 'ghost', extra = '') => `<button class="btn ${k} sm" data-auto="${a}"${extra}>${t}</button>`;
const TEXT = {
  off: 'Hisob сам подберёт ставки под вашу цель и не выйдет за потолок товара.',
  trial: 'Hisob считает ставки и показывает, что сделал бы. В кабинете ничего не меняется.',
  on: 'Каждые полчаса Hisob проверяет ставки и меняет их в кабинете. Поднимает не чаще раза в 6 часов.',
};
function shareAt(a) { const r = (a.rows || []).filter(x => x.bid !== null && x.share !== null && x.bid <= a.bid + 0.01).sort((x, y) => y.bid - x.bid)[0]; return r ? r.share : null; }
function plan(a) {
  if (auto.data.mode === 'off') return a.status === 'ACTIVE' ? ['ok', 'Идёт'] : ['idle', 'Выключена'];
  if (a.act === 'bid') return ['ai', `${pctTxt(a.bid)} → ${pctTxt(a.to)}`];
  if (a.act === 'pause') return ['bad', 'Выключить'];
  if (a.act === 'resume') return ['ok', 'Включить'];
  return a.status !== 'ACTIVE' ? [/товара на|минимальная/.test(a.why || '') ? 'bad' : 'idle', 'Выключена'] : /потолок|потолк/.test(a.why || '') ? ['bad', 'Упёрлась в потолок'] : /берегу лимит/.test(a.why || '') ? ['idle', 'Бережёт лимит'] : /долю|доля/.test(a.why || '') && !/не показал/.test(a.why) ? ['ok', 'Держит цель'] : ['idle', 'Не трогает'];
}
function autoTable(D) {
  const dash = '<span class="muted">—</span>', n = v => (v === null || v === undefined ? dash : fs(v)), st = k => a => (a.stat ? a.stat[k] : null), skip = new Set(D.skip.map(String));
  const cols = [col('name', 'Товар', a => a.title, a => `<span class="pname">${goods(skusOf(a.pid)[0], a.title, D.mode === 'off' ? '' : esc(a.why || ''))}</span>`, { r: 0, d: 'asc' }),
    col('bid', 'Ставка', a => a.bid, a => fp(a.bid, 1)), col('cap', 'Потолок', a => capOf(a.pid), a => { const c = capOf(a.pid); return c === null ? dash : c < 1 ? 'нет' : fp(c, 0); }, { title: 'Самая высокая ставка, при которой вам остаётся ваша доля цены' }),
    col('share', 'Доля показов', shareAt, a => { const s = shareAt(a); return s === null ? dash : `до ${fp(s, 0)}`; }, { title: 'Прогноз Uzum для нынешней ставки' }),
    col('imp', 'Показы', st('impressions'), a => n(st('impressions')(a)), { title: 'За 30 дней' }), col('clk', 'Клики', st('clicks'), a => (a.stat ? `${fs(a.stat.clicks)}${a.stat.impressions ? ` <span class="muted">(${fp(a.stat.clicks / a.stat.impressions * 100, 1)})</span>` : ''}` : dash)),
    col('ord', 'Заказы', st('ordered'), a => n(st('ordered')(a))),
    col('do', 'Состояние', a => plan(a)[1], a => { const [c, t] = plan(a), own = D.mode !== 'off' && skip.has(String(a.pid)); if (D.mode === 'off') return `<span class="pill ${c}">${t}</span>`; return `<span class="col" style="gap:6px;align-items:flex-end"><span class="pill ${own ? 'idle' : c}">${own ? 'Ведёте сами' : t}</span><button class="linkbtn muted" style="font-size:13px" data-auto="skip" data-pid="${esc(a.pid)}">${own ? 'Вернуть автоставке' : 'Вести самому'}</button></span>`; }, { d: 'asc' })];
  return dtable('botads', cols, D.ads, { sort: { k: 'imp', dir: 'desc' } });
}
const pillOf = ([c, t]) => `<span class="pill ${c}">${t}</span>`, row = (t, sub, acts) => `<div class="adset"><span class="col grow" style="gap:4px"><span>${t}</span>${sub}</span>${acts ? `<span class="adbtns" style="padding-left:0">${acts}</span>` : ''}</div>`, small = t => `<span class="muted" style="font-size:13px">${t}</span>`;
const ready = () => HERE && auto.on && auto.data && auto.data.signed;
export const autoPill = () => { if (typeof fetch === 'function') setTimeout(sync, 0); return ready() && auto.data.mode !== 'off' ? pillOf(MODE[auto.data.mode] || MODE.off) : ''; };
// The rows of «Как вести рекламу»: who changes the bids and what is going on now.
export function autoRows(own) {
  if (HERE && auto.on === null) return '';
  if (!HERE) return row('Автоставка', small(`Работает в Hisob на вашем компьютере: <a href="${LOCAL}">localhost:8787</a>. Здесь, на сайте, есть советы и отчёт.`));
  if (!auto.on) return row('Автоставка', small('Hisob на компьютере ещё не обновился. Закройте его окно и снова откройте start.command.'), btn('retry', 'Проверить ещё раз'));
  if (!auto.data.signed) return row('Автоставка', small('Чтобы менять ставки, Hisob нужен вход в кабинет Uzum. Он хранится только на этом компьютере.'), btn('signin', 'Войти в кабинет', 'pri'));
  const D = auto.data, live = D.ads.filter(a => a.status === 'ACTIVE').length, todo = D.mode === 'trial' ? D.ads.filter(a => a.act && a.act !== 'hold').length : 0;
  const acts = D.mode === 'off' ? btn('trial', 'Включить пробный режим', 'pri') + btn('signout', 'Выйти') : D.mode === 'trial' ? btn('on', 'Менять ставки по-настоящему', 'pri') + btn('off', 'Выключить') : btn('off', 'Остановить', 'pri');
  const note = D.problem ? `<span class="apr">${esc(D.problem)}</span>${/войдите/.test(D.problem) ? ` ${btn('signin', 'Войти в кабинет')}` : ''}` : D.mode === 'off' ? '' : D.checked ? `Проверено ${ago(D.checked)}, реклама включена у ${fs(live)} ${plural(live, 'товара', 'товаров', 'товаров')}${D.mode === 'trial' ? (todo ? `. Hisob поменял бы ${fs(todo)}` : '. Менять нечего') : ''}${{ '+': '. Сейчас час пик', '-': '. Сейчас тихие часы' }[D.hour] || ''}` : 'Первая проверка идёт';
  const old = D.mode !== 'off' && D.limitsAt && Date.now() - D.limitsAt > 6 * 864e5;
  return `${own ? row(`Держать долю показов: <b class="num">${pctTxt(D.share)}</b>`, small('По прогнозу Uzum для каждой ставки'), btn('share', 'Изменить')) : ''}${row('Автоставка', `${small(TEXT[D.mode] || '')}${note ? small(note) : ''}${old ? '<span class="apr" style="font-size:13px">Потолки устарели. Выберите все магазины и обновите данные.</span>' : ''}`, acts)}${D.changed ? row(`Автоставка поменяла рекламу у ${fs(D.changed)} ${plural(D.changed, 'товара', 'товаров', 'товаров')}`, small('Можно вернуть ставки, какие были до автоставки'), btn('revert', 'Вернуть как было')) : ''}`;
}
const part = (key, title, note, body) => `<details class="diag adfold" data-keep="${key}"${S.open[key] ? ' open' : ''}><summary><b>${title}</b><span class="muted">${note}</span></summary><div class="adbody">${body}</div></details>`;
export function autoFold() {
  if (!ready() || !auto.data.ads.length) return ''; const D = auto.data, todo = D.ads.filter(a => a.act && a.act !== 'hold').length;
  const far = D.others && D.others.ads ? `<span class="muted" style="font-size:13px">Ещё ${fs(D.others.ads)} ${plural(D.others.ads, 'объявление', 'объявления', 'объявлений')} в других магазинах кабинета. Hisob их не видит и не трогает.</span>` : '';
  const noStat = D.statError && !D.ads.some(a => a.stat) ? `<span class="muted" style="font-size:13px">Показы и клики из кабинета не загрузились: ${esc(D.statError)}</span>` : '';
  return part('botads', 'Ставки в кабинете', D.mode === 'trial' && todo ? `Hisob поменял бы ${fs(todo)}` : `${fs(D.ads.length)} ${plural(D.ads.length, 'объявление', 'объявления', 'объявлений')}`, `${autoTable(D)}${far}${noStat}${D.mode === 'off' ? '' : `<span class="foot">Потолок считается от вашей закупки и цели, сейчас это не меньше ${pctTxt(adTarget())} цены вам. Товар без закупки автоставка не трогает. Если запаса меньше 7 дней или реклама в минус, она её выключит, а потом включит обратно. Ставку, которую вы поменяли сами, не трогает сутки, если она не выше потолка. Товары, которые ведёте сами, не остановит и лимит. Работает, пока Hisob открыт на компьютере.</span>`}`);
}
// What others pay: Uzum names no sellers, it only says which share of shows each bid gives. When the same share costs more
// than a week ago, others have raised their bids.
const need = (rows, share) => (rows || []).filter(x => x.bid !== null && x.share !== null && x.share >= share).sort((a, b) => a.bid - b.bid)[0] || null;
export function marketFold() {
  if (!ready() || auto.data.mode === 'off') return ''; const list = auto.data.ads.filter(a => a.status === 'ACTIVE' && (a.rows || []).length); if (!list.length) return '';
  const move = a => { const s = shareAt(a), was = a.was && s !== null ? need(a.was.rows, s) : null, now = s === null ? null : need(a.rows, s); return was && now && Math.abs(now.bid - was.bid) >= 0.5 ? { s, a: was.bid, b: now.bid, d: a.was.d } : null; };
  const line = a => {
    const s = shareAt(a), rows = a.rows.filter(x => x.bid !== null && x.share !== null).sort((x, y) => x.bid - y.bid), next = rows.find(x => x.share > (s || 0) && x.bid > a.bid), cap = capOf(a.pid), m = move(a), mine = rows.filter(x => x.bid <= a.bid + 0.01).pop();
    const text = `Ваша ставка ${pctTxt(a.bid)}${s === null ? ' ниже первой ступени' : `, это до ${pctTxt(s)} показов`}.${next ? ` Чтобы получить до ${pctTxt(next.share)}, нужно ${pctTxt(next.bid)}${cap !== null && next.bid > cap ? `, но ваш потолок ${cap < 1 ? 'ниже минимума' : `${cap}%`}` : ''}.` : ' Выше уже некуда.'}`;
    const chips = `<span class="adrungs">${rows.map(x => `<span class="${x === mine ? 'me' : cap !== null && x.bid > cap ? 'far' : ''}"><b class="num">${pctTxt(x.bid)}</b> до ${pctTxt(x.share)}</span>`).join('')}</span>`;
    return `<div class="adrow">${goods(skusOf(a.pid)[0], a.title, text, `${m ? `<span class="${m.b > m.a ? 'apr' : 'gain'}" style="font-size:13px">С ${dateDM(Date.parse(m.d + 'T00:00:00+05:00'))} те же показы ${m.b > m.a ? 'подорожали' : 'подешевели'}: ${pctTxt(m.a)} → ${pctTxt(m.b)}</span>` : ''}${chips}`)}</div>`;
  };
  const up = list.filter(a => { const m = move(a); return m && m.b > m.a; }).length;
  return part('admarket', 'Ставки конкурентов', up ? `подорожало у ${fs(up)} ${plural(up, 'товара', 'товаров', 'товаров')}` : 'сколько стоит каждая доля показов', `<div class="col">${fold('admarkets', list.sort((a, b) => !!move(b) - !!move(a)).map(line), 5)}</div><span class="foot">Uzum не показывает, кто сколько ставит. Он даёт прогноз: какую долю показов получит товар при каждой ставке. Если за ту же долю просят больше, значит, другие продавцы подняли ставки.</span>`);
}

// «Буст в топ»: the campaigns themselves, read in the cabinet
export function topList() {
  const D = auto.data; if (!D || (!D.top.length && !D.topError)) return '';
  if (D.topError && !D.top.length) return `<span class="muted" style="font-size:14px">Кампании из кабинета не загрузились: ${esc(D.topError)}</span>`;
  const row = c => {
    const on = c.status === 'ACTIVE', lim = c.held || (D.mode === 'trial' && c.plan === 'pause'), drr = c.revenue ? c.spend / c.revenue * 100 : null, bad = c.clicks >= 100 && !c.orders;
    return `<div class="adrow"><span class="col grow" style="gap:3px;min-width:0"><b class="adname">${esc(c.title)}</b><span class="t2" style="font-size:14px">${fs(c.shows)} показов, ${fs(c.clicks)} ${plural(c.clicks, 'клик', 'клика', 'кликов')}, ${fs(c.orders)} ${plural(c.orders, 'заказ', 'заказа', 'заказов')}. Расход ${fs(c.spend)} сум${drr === null ? '' : `, это ${fp(drr, 1)} выручки`}</span>${bad ? '<span class="apr" style="font-size:13px">Больше 100 кликов и ни одного заказа</span>' : ''}${lim ? `<span class="muted" style="font-size:13px">${c.held ? 'Остановлена до нового месяца: лимит потрачен' : 'Hisob остановил бы: лимит месяца потрачен'}</span>` : ''}</span><span class="adbtns"><span class="pill ${on ? 'ok' : 'idle'}">${on ? 'Идёт' : c.status === 'PAUSED' ? 'На паузе' : c.status === 'COMPLETED' ? 'Завершена' : c.status === 'LIMIT_REACHED' ? 'Лимит потрачен' : c.status === 'SCHEDULED' ? 'Запланирована' : 'Не идёт'}</span>${on || c.status === 'PAUSED' ? btn('camp', on ? 'Остановить' : 'Продолжить', bad ? 'pri' : 'ghost', ` data-id="${esc(c.id)}" data-kind="${on ? 'pause' : 'resume'}"`) : ''}</span></div>`;
  };
  return `<div class="col"><span class="muted" style="font-size:13px">Из кабинета, за 30 дней${D.others && D.others.shops ? '. Здесь кампании всех магазинов кабинета, поэтому лимит месяца их не останавливает' : ''}</span>${fold('bottop', D.top.map(row), 5)}</div>`;
}

function editShare() {
  const d = form(`<h2 class="h2">Доля показов</h2><span class="t2">Сколько показов из возможных должен получать товар. Чем больше доля, тем выше ставка, но выше потолка товара она не поднимется.</span>${field('Доля, %', `<input class="input num-in" name="v" inputmode="numeric" autocomplete="off" value="${esc(auto.data.share)}">`)}${buttons()}`, fd => {
    const v = Number(String(fd.get('v')).replace(',', '.').replace(/[\s%]/g, '')); if (!(v >= 5 && v <= 100)) return 'Укажите от 5 до 100%.';
    set({ share: v }, 'Сохранено'); return '';
  }); d.querySelector('input').select();
}
// The usual sign-in of the cabinet. The local server passes the password to Uzum and does not keep it.
function signIn() {
  const d = form(`<h2 class="h2">Войти в кабинет Uzum</h2><span class="t2">Введите то же, что на seller.uzum.uz.</span>${field('Телефон или e-mail', '<input class="input" name="login" autocomplete="username" autocapitalize="off" spellcheck="false">')}${field('Пароль', '<input class="input" name="password" type="password" autocomplete="current-password">')}<span class="muted" style="font-size:13px">Пароль уходит только в Uzum и не сохраняется. На этом компьютере останется вход в кабинет, удалить его можно кнопкой «Выйти».</span>${buttons()}`, () => '');
  const ok = d.querySelector('button[value="ok"]'), err = d.querySelector('.err'), f = d.querySelector('form'); ok.textContent = 'Войти';
  f.addEventListener('submit', async e => {
    if (!e.submitter || e.submitter !== ok) return; e.preventDefault(); if (ok.disabled) return;
    const v = new FormData(f); ok.disabled = true; ok.textContent = 'Вхожу…'; err.textContent = '';
    try { take(await call('/ads/signin', { login: v.get('login'), password: v.get('password') })); d.close(); d.remove(); set({ mode: 'trial', ...(limits() || {}) }, 'Вход выполнен, пробный режим включён'); }
    catch (x) { err.textContent = x.said ? x.message[0].toUpperCase() + x.message.slice(1) : 'Hisob на компьютере не отвечает'; ok.disabled = false; ok.textContent = 'Войти'; }
  });
  d.querySelector('input').focus();
}
async function start() {
  const D = auto.data, todo = D.ads.filter(a => a.act && a.act !== 'hold').length;
  if (await ask('Менять ставки по-настоящему?', `Hisob начнёт сразу${todo ? `: сейчас он поменял бы ${fs(todo)} ${plural(todo, 'товар', 'товара', 'товаров')}` : ''}. Выше потолка ставка не поднимется, каждое изменение видно в журнале. Остановить можно в любой момент.<br><br>Uzum запрещает сторонние программы в кабинете без согласования (пункт 2.11 оферты) и может ограничить доступ.`, [{ t: 'Отмена', v: '0' }, { t: 'Включить', v: '1', kind: 'pri' }]) === '1') set({ mode: 'on', ...(limits() || {}) }, 'Автоставка работает');
}
if (typeof document !== 'undefined') document.addEventListener('click', async e => {
  const b = e.target.closest('[data-auto]'); if (!b) return; const a = b.dataset.auto;
  if (a === 'retry') { await sync(true); if (!auto.on) toast('Пока не отвечает'); }
  else if (!auto.data) return;
  else if (a === 'signin') signIn();
  else if (a === 'signout') { if (await ask('Выйти из кабинета?', 'Hisob удалит вход с этого компьютера. Чтобы снова включить автоставку, нужно будет войти ещё раз.', [{ t: 'Отмена', v: '0' }, { t: 'Выйти', v: '1', kind: 'pri' }]) !== '1') return; try { take(await call('/ads/signout', {})); } catch { toast('Не получилось выйти'); } render(); }
  else if (a === 'trial') set({ mode: 'trial', ...(limits() || {}) }, 'Пробный режим включён');
  else if (a === 'on') start();
  else if (a === 'off') set({ mode: 'off' }, 'Автоставка остановлена');
  else if (a === 'revert') {
    if (await ask('Вернуть как было?', 'Автоставка выключится, а ставки и паузы вернутся к тем, что были до неё.', [{ t: 'Отмена', v: '0' }, { t: 'Вернуть', v: '1', kind: 'pri' }]) !== '1') return;
    toast('Возвращаю ставки…'); try { take(await call('/ads/revert', {})); toast('Ставки вернулись'); } catch (x) { toast(x.said ? x.message : 'Не всё успело вернуться. Нажмите ещё раз.'); } render();
  }
  else if (a === 'share') editShare();
  else if (a === 'hours') { const v = !hoursOn(); localStorage.setItem(HOURS, v ? '1' : '0'); set(limits() || {}, !v ? 'Ставки больше не зависят от часа' : auto.data.mode === 'off' ? 'Сохранено. Заработает вместе с автоставкой' : 'Ставки по часам включены'); }
  else if (a === 'skip') { const l = auto.data.skip.map(String), p = b.dataset.pid, own = l.includes(p); set({ skip: (own ? l.filter(x => x !== p) : [...l, p]).map(Number) }, own ? 'Товар ведёт автоставка' : 'Товар ведёте вы'); }
  else if (a === 'camp') {
    const stop = b.dataset.kind === 'pause'; if (await ask(stop ? 'Остановить кампанию?' : 'Продолжить кампанию?', 'Изменение сразу появится в кабинете Uzum.', [{ t: 'Отмена', v: '0' }, { t: stop ? 'Остановить' : 'Продолжить', v: '1', kind: 'pri' }]) !== '1') return;
    try { take(await call('/ads/campaign', { id: b.dataset.id, kind: b.dataset.kind })); toast(stop ? 'Кампания остановлена' : 'Кампания продолжена'); } catch (x) { toast(x.said ? x.message : 'Нет ответа. Проверьте кампанию в кабинете.'); } render();
  }
});
if (typeof setInterval === 'function' && typeof document !== 'undefined') setInterval(() => { if (onPage() && !document.hidden) sync(); }, 20e3);
