// «Конкуренты»: what the browser extension (extension/) has remembered from Uzum Market pages the seller opened himself.
// The history is kept by the extension in this browser; this page asks for it through extension/bridge.js.
// Only the pairs «competitor — my product» are kept here, in localStorage.
import { S, render, dtable, col, head } from './app.js?v=58';
import * as M from './marketcalc.js?v=58';
import * as C from './calc.js?v=58';
import { esc, fs, fm, fp, plural, dateDM, timeHM, ico, thumb, table, toast, ask } from './ui.js?v=58';

export const EXT_VERSION = '1.0.1', ZIP = 'extension/hisob-extension.zip';
const PAIRS = 'hisob.rivals', X = { data: null, err: '', tab: 'products', mine: '' };
const installed = () => document.documentElement.dataset.hisobExt || '';
const older = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };

// ---------------- talking to the extension ----------------
let seq = 0; const waits = new Map();
function call(cmd, args) {
  return new Promise((ok, no) => {
    const id = ++seq, timer = setTimeout(() => { waits.delete(id); no(new Error('silent')); }, 5000);
    waits.set(id, { ok, no, timer }); window.postMessage({ hisob: 'ask', id, cmd, args }, location.origin);
  });
}
async function load() {
  if (!installed()) return;
  try { X.data = await call('all'); X.err = ''; } catch (e) { X.err = e.message; }
  if (S.page === 'market' || (S.page === 'home' && S.periods && marketTodo().length)) redraw();
}
// a list being read, a dialog or an open drop-down is not pulled from under the seller's hands
const redraw = () => { if (!document.querySelector('dialog[open]') && !(document.activeElement && document.activeElement.tagName === 'SELECT')) render(); };
let later = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('message', e => {
    const m = e.data; if (e.source !== window || e.origin !== location.origin || !m) return;
    if (m.hisob === 'answer' && waits.has(m.id)) { const w = waits.get(m.id); waits.delete(m.id); clearTimeout(w.timer); m.ok ? w.ok(m.v) : w.no(new Error(m.error || 'error')); }
    if (m.hisob === 'changed') { clearTimeout(later); later = setTimeout(load, 300); }
    if (m.hisob === 'hello') { X.mine = ''; marketMine(); load(); }
  });
  setTimeout(load, 0);
}
// the extension marks the seller's own goods in the search results; called after every load of the shop's data
export function marketMine() {
  if (!installed()) return;
  const ids = ownIds(), key = ids.join(); if (!ids.length || key === X.mine) return;
  X.mine = key; call('mine', { ids, home: location.href.split('#')[0] + '#market' }).catch(() => { X.mine = ''; });
}
const ownIds = () => [...new Set((S.allSkus && S.allSkus.length ? S.allSkus : S.skus).map(s => Number(s.productId)).filter(Boolean))].sort((a, b) => a - b);

// ---------------- numbers ----------------
const now = () => Date.now();
const spanText = d => (d < 1 ? `${Math.max(1, Math.round(d * 24))} ч` : `${fs(Math.round(d))} ${plural(Math.round(d), 'день', 'дня', 'дней')}`);
const ago = t => { const a = C.startOfDay(now()), b = C.startOfDay(t); return b === a ? `сегодня, ${timeHM(t)}` : b === a - C.DAY ? `вчера, ${timeHM(t)}` : dateDM(t); };
const goodsWord = n => plural(n, 'товар', 'товара', 'товаров');
function facts(p) {
  const last = p.looks[p.looks.length - 1] || null, s = M.sales(p.looks, now()), stock = M.stockOf(last);
  return { p, id: p.id, title: p.title, last, s, stock, move: M.priceMove(p.looks, now()), price: last ? last.pr : null, pace: s.perDay ?? (s.week !== null ? s.week / 7 : null), days: s.perDay > 0 && stock !== null ? stock / s.perDay : null, seen: last ? last.t : null, pair: pairOf(p.id) };
}
const pairOf = id => { const sku = read(PAIRS, {})[id]; return sku ? S.skuMap.get(String(sku)) || S.skus.find(s => String(s.skuId) === String(sku)) || null : null; };
// what one sale of my product would leave at the competitor's price: my purchase and logistics, Uzum's share of the price
function atPrice(sku, price) {
  const e = S.econ.get(sku.skuId); if (!e || e.purchase === null || e.purchase === undefined || !(e.price > 0) || e.comm === null) return null;
  return price - e.purchase - price * e.comm / e.price - (e.logi || 0);
}
const moveHtml = m => (m ? `<span class="delta ${m.to < m.from ? 'down' : 'flat'}" title="Было ${fs(m.from)} сум, ${esc(dateDM(m.since))}">${m.to < m.from ? '↓' : '↑'} ${fp(Math.abs(m.pct), 0)}</span>` : '');
const small = t => `<span class="muted" style="font-size:12px">${t}</span>`;
function paceHtml(f) {
  const s = f.s;
  if (s.source === 'stock') return `<b>≈ ${fs(s.perDay < 1 && s.perDay > 0 ? 1 : s.perDay)} в день</b><br>${small(`${fs(s.units)} шт за ${spanText(s.span)}`)}${s.odd ? `<br><span class="apr" style="font-size:12px" title="Со склада ушло намного больше, чем покупателей за неделю на странице Uzum. Скорее всего, часть товара вывезли.">похоже на вывоз</span>` : ''}`;
  if (s.week !== null) return `<b>${fs(s.week)}</b> ${small('покупателей<br>за неделю')}`;
  return small('нужен ещё<br>один просмотр');
}
const mln = v => (v >= 1e6 ? `${fm(v)} млн` : fs(v >= 1e4 ? Math.round(v / 1e3) * 1e3 : v)); // an estimate is not given to the last sum
const few = v => (v >= 10 ? fs(v) : fp(v).replace('%', ''));
const moneyHtml = f => (f.s.source === 'stock' ? `≈ ${mln(f.s.perDayMoney)}<br>${small('в день')}` : f.s.week !== null && f.price ? `от ${mln(f.s.week * f.price)}<br>${small('за неделю')}` : '<span class="muted">—</span>');
const name = (p, sub, href = `#market/${p.id}`) => `<a class="plink pname" href="${href}">${thumb(p.img)}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:240px" title="${esc(p.title)}">${esc(p.title || 'Товар ' + p.id)}</b>${sub ? `<span class="muted" style="font-size:13px">${sub}</span>` : ''}</span></a>`;
const uzum = (url, t, cls = 'btn ghost sm') => (/^https:\/\/uzum\.uz\//.test(url || '') ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${t}</a>` : '');
const followBtn = (kind, id, on) => `<button class="btn ${on ? 'ghost' : 'pri'} sm" data-mk="follow" data-kind="${kind}" data-id="${esc(id)}" data-on="${on ? '' : 1}">${on ? 'Не следить' : 'Следить'}</button>`;

// ---------------- page ----------------
const route = () => { const [, a = '', b = ''] = location.hash.slice(1).split('/'); let key = b; try { key = decodeURIComponent(b); } catch { /* as is */ } return { a, key }; };
export function pageMarket() {
  if (!installed()) return head('Конкуренты', 'Цены, остатки и продажи других продавцов') + installCard();
  if (X.err) return head('Конкуренты', '') + `<section class="card"><div class="empty">${X.err === 'reload' || X.err === 'silent' ? 'Расширение обновилось или выключено. Обновите эту страницу.' : 'Не удалось прочитать данные расширения.'}<br><br><button class="btn pri" data-mk="reload">Обновить страницу</button></div></section>`;
  if (!X.data) return head('Конкуренты', '') + '<section class="card" aria-busy="true"><div class="empty"><span class="spin"></span></div></section>';
  const { a, key } = route();
  if (a === 'q') { const q = X.data.queries.find(x => `${x.type}:${x.key}` === key); if (q) return pageQuery(q); }
  else if (a) { const p = X.data.products.find(x => String(x.id) === a); if (p) return pageRival(p); }
  return pageLists();
}
const upd = () => (older(installed(), EXT_VERSION) ? `<div class="banner info">Вышла новая версия расширения (${EXT_VERSION}, у вас ${esc(installed())}). <a href="${ZIP}" download>Скачайте архив</a>, замените файлы в папке и нажмите «Обновить» на странице chrome://extensions. История сохранится.</div>` : '');

function installCard() {
  const li = (t, d) => `<li><b>${t}</b><br><span class="t2">${d}</span></li>`;
  // invented goods: what the page looks like once the extension works
  const ex = [['Кольцо «Волна», серебристое', 'Магазин А', 54000, -9, '≈ 12 в день', 'остаток 140', '59 000', '<span class="apr">дороже на 5 000</span>'], ['Кольцо «Волна», чёрное', 'Магазин Б', 61000, 0, '≈ 7 в день', 'остаток 38', '59 000', '<span class="gain">дешевле на 2 000</span>'], ['Цепочка «Фигаро», 50 см', 'Магазин В', 118000, 0, '≈ 4 в день', '<span class="gain">закончился</span>', '109 000', '<span class="gain">дешевле на 9 000</span>']];
  const sample = table([{ t: 'Товар' }, { t: 'Цена', r: 1 }, { t: 'Продаёт', r: 1 }, { t: 'У вас', r: 1 }], ex.map(([t, shop, p, d, pace, left, my, mine]) => [`<span class="pname">${thumb('')}<span class="col" style="min-width:0"><b class="ellipsis" style="max-width:170px">${t}</b><span class="muted" style="font-size:13px">${shop}</span></span></span>`, `<b>${fs(p)}</b>${d ? `<br><span class="delta down">↓ ${-d}%</span>` : ''}`, `<b>${pace}</b><br>${small(left)}`, `${my}<br><span style="font-size:12px">${mine}</span>`]), { stack: true });
  return `<div class="grid2 mk-install"><section class="card"><div class="chead"><h2>Поставьте расширение</h2><a class="btn pri sm" href="${ZIP}" download>${ico('download', 16)}Скачать</a></div>
<ol class="mk-steps">${li('Скачайте архив и распакуйте его', 'Папку не удаляйте: браузер запускает расширение из неё.')}${li('Откройте <button class="linkbtn" data-mk="copy" data-v="chrome://extensions" title="Скопировать адрес">chrome://extensions</button>', 'Нажмите на адрес — он скопируется. Подойдёт Chrome, Edge или Яндекс Браузер на компьютере.')}${li('Включите «Режим разработчика»', 'Переключатель справа вверху.')}${li('Нажмите «Загрузить распакованное расширение»', 'Выберите папку hisob-extension.')}${li('Обновите эту страницу', 'Потом открывайте товары конкурентов на uzum.uz как обычно.')}</ol>
<div class="row wrap" style="gap:10px;margin-top:auto"><button class="btn ghost" data-mk="reload">Готово, обновить страницу</button></div></section>
<section class="card"><div class="chead"><h2>Что вы увидите</h2><span class="pill idle">пример</span></div>${sample}
<div class="elines"><div class="eline"><span>${ico('eye', 18, 'var(--t3)')}</span><span class="grow">Цена, остаток каждого варианта и число покупателей — с первого просмотра</span></div><div class="eline"><span>${ico('chart', 18, 'var(--t3)')}</span><span class="grow">Сколько конкурент продаёт в день — со второго просмотра</span></div><div class="eline"><span>${ico('tag', 18, 'var(--t3)')}</span><span class="grow">Сколько вы заработаете, если поставите его цену</span></div></div>
<span class="foot" style="margin-top:auto">Расширение читает только страницы uzum.uz, которые открыли вы сами, и само запросов к Uzum не делает. Данные лежат в вашем браузере и никуда не отправляются. С телефона не работает.</span></section></div>`;
}

function pageLists() {
  const D = X.data, P = D.products.filter(p => p.tracked).map(facts), seen = D.products.filter(p => !p.tracked && !ownIds().includes(p.id)).sort((a, b) => b.t - a.t).slice(0, 12), sh = D.shops.slice().sort((a, b) => (b.tracked - a.tracked) || b.t - a.t), Q = D.queries.slice().sort((a, b) => b.t - a.t);
  const tabs = [['products', 'Товары', P.length], ['shops', 'Магазины', sh.length], ['search', 'Поиск', Q.length]];
  const seg = `<div class="seg" role="group" aria-label="Что показать">${tabs.map(([k, t, n]) => `<button data-mk="tab" data-v="${k}" aria-pressed="${X.tab === k}">${t} · ${fs(n)}</button>`).join('')}</div>`;
  const any = D.products.length + sh.length + Q.length;
  return head('Конкуренты', 'По страницам Uzum, которые вы открывали') + upd() + `<div class="toolbar">${seg}</div>`
    + (!any ? `<section class="card"><div class="empty">Расширение работает. Откройте на Uzum товар конкурента, его магазин или поиск по вашему запросу: данные появятся здесь сами.<br><br><a class="btn pri" href="https://uzum.uz/ru" target="_blank" rel="noopener">Открыть Uzum</a></div></section>`
      : X.tab === 'shops' ? shopsCard(sh) : X.tab === 'search' ? searchCard(Q) : productsCard(P) + seenCard(seen, P.length))
    + (any ? `<section class="card"><div class="row wrap" style="gap:10px 16px;justify-content:space-between"><span class="foot" style="flex:1 1 320px">Продажи — оценка: Hisob сравнивает остатки каждого варианта между вашими просмотрами. Если между ними товар пополнили, на деле продали больше; если часть вывезли со склада — меньше. Чем чаще открываете товар, тем точнее.</span><button class="btn ghost sm" data-mk="clear">${ico('trash', 16)}Стереть историю</button></div></section>` : '');
}

function productsCard(P) {
  if (!P.length) return '<section class="card"><h2>Вы пока ни за кем не следите</h2><span class="t2">Откройте товар конкурента на Uzum и нажмите «Следить» в панели Hisob слева внизу. Или выберите ниже из тех, что уже открывали.</span></section>';
  const day = C.startOfDay(now()), stale = P.filter(f => !f.seen || f.seen < day).sort((a, b) => (a.seen || 0) - (b.seen || 0)), cheaper = P.filter(f => f.move && f.move.to < f.move.from).length, out = P.filter(f => f.stock === 0).length;
  const k = (l, v, d) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span><span class="kd muted">${d}</span></div>`;
  const cols = [{ k: 'name', t: 'Товар', v: f => f.title, h: f => name(f.p, esc((f.p.shop && f.p.shop.title) || 'откройте страницу товара')), d: 'asc' },
    col('price', 'Цена', f => f.price, f => `<b>${fs(f.price)}</b>${f.move ? '<br>' + moveHtml(f.move) : ''}`, { lbl: 'Цена, сум', title: 'Самая низкая цена среди вариантов в наличии, без скидки по карте Uzum. Стрелка — изменение за неделю' }),
    col('pace', 'Продаёт', f => f.pace, paceHtml, { title: 'По остаткам между просмотрами. Пока просмотр один — число покупателей за неделю со страницы Uzum' }),
    col('money', 'Выручка', f => f.s.perDayMoney ?? (f.s.week !== null && f.price ? f.s.week * f.price / 7 : null), moneyHtml, { lbl: 'Выручка, сум', title: 'Проданные штуки × цена варианта, в сумах' }),
    col('stock', 'Остаток', f => f.stock, f => (f.stock === null ? '<span class="muted">—</span>' : f.stock === 0 ? '<b class="gain" title="Товара нет в продаже: спрос может перейти к вам">закончился</b>' : `${fs(f.stock)}${f.days !== null ? `<br>${small(`на ${spanText(f.days)}`)}` : ''}`), { lbl: 'Остаток, шт', title: 'Сумма по всем вариантам. Ниже — на сколько хватит при таких продажах' }),
    col('mine', 'У вас', f => (f.pair && f.price ? (S.econ.get(f.pair.skuId) || {}).price - f.price : null), mineCell, { title: 'Ваша цена на такой же товар. Выбирается на странице конкурента' }),
    col('seen', 'Смотрели', f => f.seen, f => `${f.seen ? ago(f.seen) : 'ещё нет'}<br>${uzum(f.p.url, 'Открыть', 'mk-open')}`)];
  return `<div class="kpis three">${k('Следите', `${fs(P.length)} <small>${goodsWord(P.length)}</small>`, `${fs(P.length - stale.length)} открывали сегодня`)}${k('Подешевели за неделю', fs(cheaper), cheaper ? 'проверьте свою цену' : 'цены на месте')}${k('Закончились', fs(out), out ? 'спрос может перейти к вам' : 'все в продаже')}</div>
<section class="card"><div class="chead"><h2>За кем следите</h2>${stale.length ? `<span class="row wrap" style="gap:8px 12px"><span class="muted">Сегодня не открывали: ${fs(stale.length)}</span>${uzum(stale[0].p.url, 'Открыть следующий', 'btn pri sm')}</span>` : '<span class="pill ok">Сегодня всё открыли</span>'}</div>
${dtable('rivals', cols, P, { sort: { k: 'pace', dir: 'desc' }, hl: f => !!(f.pair && f.price && (S.econ.get(f.pair.skuId) || {}).price > f.price && f.move && f.move.to < f.move.from) })}</section>`;
}
function mineCell(f) {
  if (!f.pair) return `<a class="muted" href="#market/${f.id}" style="font-size:13px">сравнить</a>`;
  const my = (S.econ.get(f.pair.skuId) || {}).price; if (!my || !f.price) return '<span class="muted">—</span>';
  const d = my - f.price; return `${fs(my)}<br><span class="${d > 0 ? 'apr' : 'gain'}" style="font-size:12px">${Math.abs(d) < 1 ? 'цена та же' : `${d > 0 ? 'дороже' : 'дешевле'} на ${fs(Math.abs(d))}`}</span>`;
}
function seenCard(list, n) {
  if (!list.length) return '';
  return `<section class="card"><div class="chead"><h2>Недавно открывали</h2><span class="muted">${n ? 'ещё не следите' : 'выберите, за кем следить'}</span></div>${table([{ t: 'Товар' }, { t: 'Цена', lbl: 'Цена, сум', r: 1 }, { t: 'Покупателей за неделю', r: 1 }, { t: 'Остаток', lbl: 'Остаток, шт', r: 1 }, { t: 'Смотрели', r: 1 }, { t: '', r: 1 }], list.map(p => { const f = facts(p); return [name(p, esc((p.shop && p.shop.title) || '')), fs(f.price), f.s.week === null ? '<span class="muted">—</span>' : fs(f.s.week), fs(f.stock), ago(p.t), followBtn('product', p.id, false)]; }), { stack: true })}</section>`;
}
function shopsCard(list) {
  if (!list.length) return '<section class="card"><div class="empty">Откройте на Uzum страницу магазина конкурента. Там указано точное число заказов: со второго просмотра Hisob покажет, сколько заказов прибавилось.</div></section>';
  const rows = list.map(s => ({ s, title: s.title, img: '', o: M.shopOrders(s.looks, now()), last: s.looks[s.looks.length - 1] }));
  const cols = [{ k: 'name', t: 'Магазин', v: r => r.title, h: r => `<span class="col" style="gap:2px"><b>${esc(r.title)}</b>${r.s.tracked ? '<span class="gain" style="font-size:13px">следите</span>' : ''}</span>`, d: 'asc' },
    col('new', 'Новых заказов', r => (r.o ? r.o.orders : null), r => (r.o ? `<b class="${r.o.orders ? 'gain' : ''}">+${fs(r.o.orders)}</b><br>${small('за ' + spanText(r.o.span))}` : small('нужен ещё<br>один просмотр')), { title: 'Разница между двумя просмотрами страницы магазина. Uzum показывает там точное число' }),
    col('day', 'В день', r => (r.o ? r.o.perDay : null), r => (r.o && r.o.perDay !== null ? `≈ ${fs(r.o.perDay)}` : '<span class="muted">—</span>'), { title: 'Считается, когда между просмотрами прошло не меньше 12 часов' }),
    col('all', 'Заказов всего', r => r.last.o), col('goods', 'Товаров', r => r.last.g ?? null, r => (r.last.g ? fs(r.last.g) : '<span class="muted">—</span>')),
    col('rate', 'Оценка', r => r.last.r, r => `★ ${fp(r.last.r).replace('%', '')}<br>${small(`${fs(r.last.n)} ${plural(r.last.n || 0, 'отзыв', 'отзыва', 'отзывов')}`)}`),
    col('seen', 'Смотрели', r => r.s.t, r => `${ago(r.s.t)}<br>${uzum(r.s.url, 'Открыть', 'mk-open')}`),
    { k: 'act', t: '', lbl: '', r: 1, v: () => null, h: r => followBtn('shop', r.s.id, r.s.tracked) }];
  return `<section class="card"><div class="chead"><h2>Магазины</h2></div>${dtable('rshops', cols, rows, { sort: { k: 'new', dir: 'desc' } })}</section>`;
}

const qHref = q => '#market/q/' + encodeURIComponent(`${q.type}:${q.key}`);
function placesOfMany(q, ids) { const d = q.days[q.days.length - 1], out = []; for (const id of ids) for (const p of M.placesOf(d, id)) out.push(p); return out.sort((a, b) => a - b); }
const placeList = (list, n) => (list.length ? list.slice(0, 4).join(', ') + (list.length > 4 ? '…' : '') : `<span class="muted">нет в первых ${fs(n)}</span>`);
function searchCard(Q) {
  if (!Q.length) return '<section class="card"><div class="empty">Наберите на Uzum запрос, по которому ищут ваш товар, или откройте категорию. Hisob запомнит, на каких местах вы и конкуренты.</div></section>';
  const own = ownIds(), riv = X.data.products.filter(p => p.tracked).map(p => p.id);
  const rows = Q.map(q => { const d = q.days[q.days.length - 1], st = M.listStats(d); return { q, title: q.title || q.key, d, st, my: placesOfMany(q, own), rv: placesOfMany(q, riv) }; });
  const cols = [{ k: 'name', t: 'Запрос или категория', v: r => r.title, d: 'asc', h: r => `<a class="plink pname" href="${qHref(r.q)}"><span class="col" style="gap:2px"><b>${esc(r.title)}</b><span class="muted" style="font-size:13px">${r.q.type === 'search' ? 'поиск' : 'категория'} · ${fs(r.d.total)} ${goodsWord(r.d.total || 0)}</span></span></a>` },
    col('my', 'Ваши места', r => r.my[0] ?? 9999, r => `<b>${placeList(r.my, r.st.shown)}</b>`, { d: 'asc' }), col('rv', 'Места конкурентов', r => r.rv[0] ?? 9999, r => placeList(r.rv, r.st.shown), { d: 'asc', title: 'Тех, за кем вы следите' }),
    col('med', 'Средняя цена', r => r.st.median, null, { lbl: 'Средняя цена, сум', title: 'Половина товаров в выдаче дешевле, половина дороже' }), col('ads', 'Реклама', r => (r.st.shown ? r.st.ads / r.st.shown : null), r => `${fs(r.st.ads)} из ${fs(r.st.shown)}`, { title: 'Сколько товаров в выдаче Uzum помечает словом «Реклама»' }),
    col('seen', 'Смотрели', r => r.q.t, r => `${ago(r.q.t)}<br>${uzum(r.q.url, 'Открыть', 'mk-open')}`)];
  return `<section class="card"><div class="chead"><h2>Поиск и категории</h2></div>${dtable('rsearch', cols, rows, { sort: { k: 'seen', dir: 'desc' } })}<span class="foot">Места считаются в том порядке, в каком Uzum показал товары вам: у другого покупателя порядок может отличаться. С фильтром или сортировкой места не запоминаются.</span></section>`;
}

const back = `<a class="backlink" href="#market">${ico('back', 18)}Конкуренты</a>`;
function pageQuery(q) {
  const d = q.days[q.days.length - 1], st = M.listStats(d), own = new Set(ownIds()), riv = new Set(X.data.products.filter(p => p.tracked).map(p => p.id));
  const prev = q.days.length > 1 ? q.days[q.days.length - 2] : null, places = Object.keys(d.items).map(Number).sort((a, b) => a - b), first = new Map();
  if (prev) for (const p of Object.keys(prev.items).map(Number).sort((a, b) => a - b)) if (!first.has(prev.items[p][0])) first.set(prev.items[p][0], p);
  const seenIds = new Set(), rows = places.map(p => { const [id, price, reviews, rating, ad] = d.items[p], g = q.goods[id] || ['', ''], dup = seenIds.has(id); seenIds.add(id); return { p, id, title: g[0], img: g[1], price, reviews, rating, ad, was: dup ? null : first.get(id) ?? null, own: own.has(id), riv: riv.has(id) }; });
  const k = (l, v, dd) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span><span class="kd muted">${dd}</span></div>`, my = placesOfMany(q, own);
  const cols = [{ k: 'p', t: 'Место', v: r => r.p, d: 'asc', h: r => `<b class="num" style="font-size:17px">${fs(r.p)}</b>${r.was && r.was !== r.p ? ` <span class="delta ${r.was > r.p ? 'up' : 'down'}" title="Было ${fs(r.was)}, ${esc(dateDM(prev.t))}">${r.was > r.p ? '↑' : '↓'} ${fs(Math.abs(r.was - r.p))}</span>` : ''}` },
    { k: 'name', t: 'Товар', v: r => r.title, d: 'asc', w: 1, h: r => `<span class="row" style="gap:12px;min-width:0">${thumb(r.img)}<span class="col" style="min-width:0;gap:2px"><b class="ellipsis" style="max-width:300px" title="${esc(r.title)}">${esc(r.title)}</b><span class="row wrap" style="gap:4px 8px;font-size:13px">${r.own ? '<span class="gain" style="font-weight:700">ваш товар</span>' : r.riv ? '<b>следите</b>' : ''}${r.ad ? '<span class="muted">реклама</span>' : ''}</span></span></span>` },
    col('price', 'Цена', r => r.price, null, { lbl: 'Цена, сум' }), col('rev', 'Отзывов', r => r.reviews), col('rate', 'Оценка', r => r.rating, r => (r.rating ? `★ ${fp(r.rating).replace('%', '')}` : '<span class="muted">—</span>')),
    { k: 'act', t: '', lbl: '', r: 1, v: () => null, h: r => (r.own ? '' : r.riv ? `<a class="btn ghost sm" href="#market/${r.id}">Подробнее</a>` : `<button class="btn ghost sm" data-mk="follow" data-kind="product" data-id="${r.id}" data-on="1" data-mkq="${esc(`${q.type}:${q.key}`)}">Следить</button>`) }];
  return head(esc(q.title || q.key), `${q.type === 'search' ? 'Поиск на Uzum' : 'Категория'} · смотрели ${ago(q.t)}`, uzum(q.url, 'Открыть на Uzum', 'btn ghost'), back, 'long')
    + `<div class="kpis">${k('Ваше место', my.length ? fs(my[0]) : '—', my.length ? (my.length > 1 ? `ещё на ${my.slice(1, 4).join(', ')}` : 'один товар в выдаче') : `нет в первых ${fs(st.shown)}`)}${k('Средняя цена', `${fs(st.median)} <small>сум</small>`, `от ${fs(st.min)} до ${fs(st.max)}`)}${k('Реклама', `${fs(st.ads)} <small>из ${fs(st.shown)}</small>`, 'с пометкой «Реклама»')}${k('Товаров по запросу', fs(d.total), 'столько нашёл Uzum')}</div>
<section class="card"><div class="chead"><h2>Выдача</h2><span class="muted">${prev ? `стрелки — к ${esc(dateDM(prev.t))}` : 'откройте запрос в другой день, чтобы увидеть, кто поднялся'}</span></div>${dtable('rq', cols, rows, { sort: { k: 'p', dir: 'asc' }, mark: r => r.own })}</section>`;
}

function pageRival(p) {
  const f = facts(p), s = f.s, last = f.last, pair = f.pair, k = (l, v, d) => `<div class="kpi"><span class="l">${l}</span><span class="v num">${v}</span><span class="kd muted">${d}</span></div>`;
  const right = `${followBtn('product', p.id, p.tracked).replace(' sm"', '"')}${uzum(p.url, 'Открыть на Uzum', 'btn ghost')}`;
  const sub = [p.shop && p.shop.title ? `магазин ${esc(p.shop.title)}` : '', p.cat ? esc(p.cat.title) : '', last ? `смотрели ${ago(last.t)}` : ''].filter(Boolean).join(' · ');
  const h = head(esc(p.title || 'Товар ' + p.id), sub, right, back, 'long');
  if (!last) return h + `<section class="card"><div class="empty">Цены и остатки появятся, когда вы откроете страницу товара на Uzum.<br><br>${uzum(p.url, 'Открыть товар', 'btn pri')}</div></section>`;
  const tiles = `<div class="kpis">${k('Цена', `${fs(f.price)} <small>сум</small>`, f.move ? `${moveHtml(f.move)} было ${fs(f.move.from)}` : 'за неделю не менялась')}
${k('Продаёт', s.source === 'stock' ? `≈ ${fs(s.perDay)} <small>в день</small>` : s.week !== null ? `${fs(s.week)} <small>за неделю</small>` : '—', s.source === 'stock' ? `${fs(s.units)} шт за ${spanText(s.span)}${s.week !== null ? ` · ${fs(s.week)} покупателей за неделю` : ''}` : s.week !== null ? 'покупателей, по данным страницы' : 'откройте товар ещё раз завтра')}
${k('Выручка', s.source === 'stock' ? `≈ ${mln(s.perDayMoney)} <small>в день</small>` : s.week !== null && f.price ? `от ${mln(s.week * f.price)} <small>за неделю</small>` : '—', s.restock > 0 ? 'было пополнение, на деле может быть больше' : 'продано × цена')}
${k('Остаток', `${fs(f.stock)} <small>шт</small>`, f.days !== null ? `хватит на ${spanText(f.days)}` : last.o ? `заказов всего: ${fs(last.o)}${last.o >= 100 ? '+' : ''}` : '')}</div>${s.odd ? '<div class="banner info">Со склада ушло намного больше штук, чем покупателей за неделю на странице Uzum. Скорее всего, часть товара вывезли, и продажи здесь завышены.</div>' : ''}`;
  return h + tiles + compareCard(f, pair) + variantsCard(p, f) + historyCard(p);
}
function compareCard(f, pair) {
  const sel = `<label class="col" style="gap:6px;max-width:460px"><span class="muted" style="font-size:13px">Ваш такой же товар</span><select data-mk-pair="${f.id}" aria-label="Ваш такой же товар"><option value="">Не выбран</option>${S.skus.slice().sort((a, b) => a.title.localeCompare(b.title, 'ru')).map(s => `<option value="${esc(s.skuId)}" ${pair && String(pair.skuId) === String(s.skuId) ? 'selected' : ''}>${esc(`${s.title}${s.variant ? ` · ${s.variant}` : ''} · ${s.code}`)}</option>`).join('')}</select></label>`;
  let body = '<span class="t2">Выберите товар, и Hisob сравнит цены и покажет, сколько у вас останется с продажи по цене конкурента.</span>';
  if (pair) {
    const e = S.econ.get(pair.skuId) || {}, st = S.stats30.get(C.skuKey(pair.skuId)), at = f.price ? atPrice(pair, f.price) : null, my = st && st.units ? st.units / (S.days30 || 30) : 0, u = v => (v === null || v === undefined ? '<a href="#products" data-filter="nopurchase">укажите закупку</a>' : `<b class="${v < 0 ? 'apr' : 'gain'}">${v > 0 ? '+' : ''}${fs(v)}</b>`);
    body = table([{ t: '' , lbl: '' }, { t: 'У вас', r: 1 }, { t: 'У конкурента', r: 1 }], [
      ['Цена, сум', `<b>${fs(e.price)}</b>`, `<b>${fs(f.price)}</b>`],
      ['Продажи в день, шт', few(my), f.s.source === 'stock' ? `≈ ${few(f.s.perDay)}` : f.s.week !== null ? `${fs(f.s.week)} ${small('покупателей<br>за неделю')}` : '—'],
      ['Остаток, шт', fs(e.stock), fs(f.stock)], ['Оценка', pair.rating ? `★ ${fp(pair.rating).replace('%', '')}` : '—', f.last.r ? `★ ${fp(f.last.r).replace('%', '')}` : '—'], ['Отзывов', fs(pair.reviews), fs(f.last.n)],
      ['Вам с продажи, сум', u(e.unit), `${u(at)}<br>${small('по его цене')}`]], { cls: 'mk-cmp' })
      + (at !== null && f.price < e.price ? `<span class="foot">${at < 0 ? 'По цене конкурента вы продаёте в минус. Опускать цену до его уровня невыгодно.' : `По цене конкурента вы ещё в плюсе: с продажи останется ${fs(at)} сум вместо ${fs(e.unit)}.`} До общих расходов магазина.</span>` : '')
      + `<div><button class="btn ghost sm" data-act="price" data-sku="${esc(pair.skuId)}">Изменить свою цену</button></div>`;
  }
  return `<section class="card"><div class="chead"><h2>Сравнение с вашим товаром</h2></div>${sel}${body}</section>`;
}
function variantsCard(p, f) {
  const ids = Object.keys(f.last.s), rows = ids.map(id => ({ id, title: p.names[id] || (ids.length === 1 ? 'Один вариант' : id), stock: f.last.s[id][0], price: f.last.s[id][1], type: f.last.s[id][2], sold: f.s.source === 'stock' ? f.s.bySku[id] || 0 : null }));
  const cols = [{ k: 'name', t: 'Вариант', v: r => r.title, h: r => `<b>${esc(r.title)}</b>`, d: 'asc' }, col('price', 'Цена', r => r.price, null, { lbl: 'Цена, сум' }), col('stock', 'Остаток', r => r.stock, r => (r.stock === 0 ? '<span class="apr">нет</span>' : fs(r.stock)), { lbl: 'Остаток, шт' }),
    col('sold', f.s.source === 'stock' ? `Продано за ${spanText(f.s.span)}` : 'Продано', r => r.sold, r => (r.sold === null ? '<span class="muted">—</span>' : `<b>${fs(r.sold)}</b>`)), col('type', 'Склад', r => r.type, r => (r.type === 'FBO' ? 'Uzum' : r.type === 'FBS' || r.type === 'DBS' ? 'продавца' : '—'), { title: 'Откуда едет товар: со склада Uzum (FBO) или от продавца (FBS, DBS)' })];
  return `<section class="card"><div class="chead"><h2>Варианты</h2><span class="muted">что берут чаще</span></div>${dtable('rvar', cols, rows, { sort: { k: f.s.source === 'stock' ? 'sold' : 'stock', dir: 'desc' } })}</section>`;
}
function historyCard(p) {
  const L = p.looks, rows = L.map((o, i) => { const d = i ? M.between(L[i - 1], o) : null; return [`${dateDM(o.t)}, ${timeHM(o.t)}`, fs(o.pr), fs(M.stockOf(o)), d ? (d.units ? `<b>−${fs(d.units)}</b>` : '0') : '<span class="muted">—</span>', d && d.restock ? `+${fs(d.restock)}` : '<span class="muted">—</span>', o.w === null || o.w === undefined ? '<span class="muted">—</span>' : fs(o.w), fs(o.n)]; }).reverse().slice(0, 60);
  return `<section class="card"><div class="chead"><h2>История просмотров</h2><button class="btn ghost sm" data-mk="forget" data-key="p:${p.id}">${ico('trash', 16)}Удалить товар</button></div>${table([{ t: 'Когда' }, { t: 'Цена от', lbl: 'Цена от, сум', r: 1 }, { t: 'Остаток', lbl: 'Остаток, шт', r: 1 }, { t: 'Ушло', lbl: 'Ушло, шт', r: 1, title: 'На сколько уменьшился остаток с прошлого просмотра' }, { t: 'Прибавилось', r: 1, title: 'Пополнение склада, возвраты и отмены заказов' }, { t: 'Покупателей за неделю', r: 1 }, { t: 'Отзывов', r: 1 }], rows, { stack: true })}</section>`;
}

// «Нужно сделать» on the summary: a followed product became cheaper than the seller's own one like it
export function marketTodo() {
  if (!X.data) return [];
  const l = X.data.products.filter(p => p.tracked && p.looks.length > 1).map(facts).filter(f => f.pair && f.move && f.move.to < f.move.from && (S.econ.get(f.pair.skuId) || {}).price > f.price);
  return l.length ? [[ico('tag', 20, 'var(--apr)'), `${plural(l.length, 'Конкурент подешевел', 'Конкуренты подешевели', 'Конкуренты подешевели')}: ${fs(l.length)}`, l.slice(0, 2).map(f => `${esc(f.title)} — ${fs(f.price)} сум`).join('; '), l.length === 1 ? `#market/${l[0].id}` : '#market']] : [];
}

// ---------------- actions ----------------
if (typeof document !== 'undefined') {
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-mk]'); if (!b) return;
    const a = b.dataset.mk;
    if (a === 'tab') { X.tab = b.dataset.v; render(); }
    else if (a === 'reload') location.reload();
    else if (a === 'copy') { try { await navigator.clipboard.writeText(b.dataset.v); toast('Адрес скопирован'); } catch { toast(b.dataset.v); } }
    else if (a === 'follow') {
      const id = Number(b.dataset.id), q = b.dataset.mkq && X.data.queries.find(x => `${x.type}:${x.key}` === b.dataset.mkq), g = q && q.goods[id], on = !!b.dataset.on; b.disabled = true;
      try { await call('track', { kind: b.dataset.kind, id, on, from: g ? { title: g[0], img: g[1] } : null }); toast(on ? 'Следим' : 'Больше не следим'); await load(); } catch { b.disabled = false; toast('Не получилось. Обновите страницу'); }
    } else if (a === 'forget') {
      if (await ask('Удалить товар?', '<span class="t2">Вся история его цен и остатков сотрётся.</span>', [{ v: 'cancel', t: 'Отмена' }, { v: 'ok', t: 'Удалить', kind: 'pri' }]) !== 'ok') return;
      try { await call('forget', { key: b.dataset.key }); location.hash = '#market'; await load(); } catch { toast('Не получилось. Обновите страницу'); }
    } else if (a === 'clear') {
      if (await ask('Стереть историю?', '<span class="t2">Удалятся все товары, магазины и запросы, которые запомнило расширение. Вернуть их нельзя.</span>', [{ v: 'cancel', t: 'Отмена' }, { v: 'ok', t: 'Стереть', kind: 'pri' }]) !== 'ok') return;
      try { await call('clear'); await load(); toast('История стёрта'); } catch { toast('Не получилось. Обновите страницу'); }
    }
  });
  document.addEventListener('change', e => {
    const id = e.target.dataset && e.target.dataset.mkPair; if (!id) return;
    const all = read(PAIRS, {}); if (e.target.value) all[id] = e.target.value; else delete all[id];
    localStorage.setItem(PAIRS, JSON.stringify(all)); e.target.blur(); render();
  });
}
