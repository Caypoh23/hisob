// «Аналитика»: the whole market of Uzum by niches, shops, goods and search phrases. The figures are collected once a day by
// the local Hisob server (market.py) from what the storefront shows to every visitor. Sales of other shops are estimates:
// the page says so, and «Точность» compares the same estimate with the real sales of the seller's own goods.
import { S, render, head, dtable, col } from './app.js?v=49';
import { form } from './money.js?v=49';
import * as C from './calc.js?v=49';
import { esc, fs, fp, plural, ico, toast, table, delta, dateDM, dateLong, timeHM } from './ui.js?v=49';

const HERE = ['localhost', '127.0.0.1'].includes(location.hostname) || !!window.HISOB_LOCAL, LOCAL = 'http://localhost:8787/app.html#market', ROOT = 1;
export const M = { on: null, st: null, box: new Map(), text: {}, timer: 0, own: '' };
const onPage = () => location.hash.startsWith('#market') || S.page === 'market';
const quiet = () => { if (onPage() && !document.querySelector('dialog[open]')) render(); };

async function call(path, body) {
  const r = await fetch(path.slice(1), { method: body ? 'POST' : 'GET', headers: { 'X-Hisob': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60e3) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw Object.assign(new Error((j && j.error) || 'Hisob не ответил'), { said: !!j });
  return j;
}
// What the page shows is asked once and kept until the server counts again.
function load(path, body) {
  const key = path + (body ? JSON.stringify(body) : ''), have = M.box.get(key), mark = M.st && M.st.counted;
  if (have && (have.busy || have.mark === mark)) return have;
  const x = { d: have && have.d, err: '', busy: true, mark }; M.box.set(key, x);
  call(path, body).then(d => { x.d = d; }, e => { x.err = e.said ? e.message : 'Hisob на компьютере не отвечает'; }).finally(() => { x.busy = false; quiet(); });
  return x;
}
const forget = () => { for (const x of M.box.values()) x.mark = -1; };
async function poll() {
  clearTimeout(M.timer); if (!HERE || !onPage()) return;
  const was = JSON.stringify(M.st), busy = M.st && M.st.job;
  try { M.st = await call('/market'); M.on = true; } catch (e) { if (!e.said) M.on = false; }
  if (busy && M.st && !M.st.job) { forget(); toast(M.st.problem || 'Данные обновлены'); }
  clearTimeout(M.timer); M.timer = setTimeout(poll, M.st && M.st.job ? 2e3 : M.st && M.st.visit ? 15e3 : 60e3);
  if (JSON.stringify(M.st) !== was || M.on === false) quiet();
}
async function send(path, body, said) {
  try { M.st = await call(path, body); if (said) toast(said); forget(); } catch (e) { toast(e.said ? e.message : 'Hisob на компьютере не отвечает', 5000); }
  render(); poll();
}

// ---------------- small parts ----------------
const goodsW = n => plural(n, 'товар', 'товара', 'товаров'), shopW = n => plural(n, 'продавец', 'продавца', 'продавцов');
// an estimate is shown with three significant digits: more would promise what it does not know
const about = v => { if (!Number.isFinite(v) || v === null) return null; const k = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(v) || 1)) - 2); return Math.round(v / k) * k; };
export const sum = v => (v === null || v === undefined ? '—' : v >= 1e9 ? `${(v / 1e9).toLocaleString('ru-RU', { maximumFractionDigits: v >= 1e10 ? 1 : 2 })} млрд` : v >= 1e6 ? `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: v >= 1e7 ? 0 : 1 })} млн` : fs(about(v)));
const sub = t => `<br><span class="muted" style="font-size:12px">${t}</span>`;
const kpi = (l, v, s, t = '') => `<div class="kpi"${t ? ` title="${esc(t)}"` : ''}><span class="l">${l}</span><span class="v num">${v}</span><span class="muted" style="font-size:14px">${s}</span></div>`;
const mine = pid => S.skus.some(s => String(s.productId) === String(pid));
const myShop = id => S.shops.some(s => String(s.id) === String(id));
const tag = t => ` <span class="pill ok" style="min-height:20px;font-size:12px;padding:0 8px">${t}</span>`;
const pic = k => (k ? `<img class="thumb" src="https://images.uzum.uz/${esc(k)}/t_product_80_high.jpg" alt="" loading="lazy" style="width:40px;height:40px">` : `<span class="thumb" style="width:40px;height:40px">${ico('box', 18, 'var(--t3)')}</span>`);
const cardBox = (title, right, html, foot = '') => `<section class="card"><div class="chead"><h2>${title}</h2>${right ? `<span class="muted">${right}</span>` : ''}</div>${html}${foot ? `<span class="foot">${foot}</span>` : ''}</section>`;
const wait = x => (x.err ? `<div class="empty">${esc(x.err)}</div>` : '<div class="empty"><span class="spin sm"></span> Загружаем…</div>');
const nodata = '<div class="empty">Пока пусто: сбор ещё не дошёл до этих данных</div>';
// known: the part of the money that comes from measured goods, the rest is the average of similar places
const sure = k => (k === null || k === undefined ? '' : k >= .7 ? 'точнее' : k >= .4 ? 'примерно' : 'грубо');
const perSold = r => r.goods && r.u !== null ? r.sold / r.goods * 100 : null;
// How hard it is to enter: who holds the money and how many goods sell at all.
export function entry(r) {
  if (!r || !r.goods || !r.r || r.goods < 10) return null;
  const top = r.top ?? 1, per = r.shops ? r.r / r.shops : 0;
  const hard = top > .75 || r.shops <= 5, easy = top < .45 && r.shops >= 20 && per > 3e5;
  return hard ? ['bad', 'трудно', 3] : easy ? ['ok', 'легче', 1] : ['idle', 'средне', 2];
}
const pill = e => (e ? `<span class="pill ${e[0]}">${e[1]}</span>` : '—');
const growth = r => (r.was > 0 && r.r !== null ? (r.r / r.was - 1) * 100 : null);

function spark(points, fmt) {
  const p = points.filter(x => Number.isFinite(x[1])); if (p.length < 2) return '';
  const max = Math.max(...p.map(x => x[1])) || 1, min = Math.min(...p.map(x => x[1]), max * .9), w = 600, h = 120, x = i => i / (p.length - 1) * w, y = v => h - 8 - (v - min) / (max - min || 1) * (h - 24);
  return `<div class="col" style="gap:6px"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px" role="img" aria-label="${esc(`от ${fmt(p[0][1])} до ${fmt(p[p.length - 1][1])}`)}"><polyline fill="none" stroke="var(--gain)" stroke-width="2" vector-effect="non-scaling-stroke" points="${p.map((q, i) => `${x(i).toFixed(1)},${y(q[1]).toFixed(1)}`).join(' ')}"/></svg><div class="row muted" style="justify-content:space-between;font-size:12px"><span>${dateDM(Date.parse(p[0][0]))}: ${fmt(p[0][1])}</span><span>${dateDM(Date.parse(p[p.length - 1][0]))}: ${fmt(p[p.length - 1][1])}</span></div></div>`;
}

// ---------------- tables ----------------
const nameCell = g => `<div class="row" style="gap:12px;min-width:0">${pic(g.photo)}<a class="pname plink" href="#market/p${g.pid}"><span class="col" style="gap:2px;min-width:0"><span class="row" style="gap:6px;min-width:0"><b class="ellipsis">${esc(g.title)}</b>${mine(g.pid) ? tag('ваш') : ''}</span><span class="muted" style="font-size:12px">${[g.sname && esc(g.sname), g.reviews ? `★ ${fp(g.rating, 1).replace('%', '')} · ${fs(g.reviews)}` : 'без отзывов'].filter(Boolean).join(' · ')}</span></span></a></div>`;
const measured = g => g.src === 'week' || g.src === 'stock';
const unitsCell = g => (measured(g) ? (g.u < .5 ? '0' : fs(about(g.u))) : '<span class="muted" title="Этот товар ещё не измерен">—</span>');
// a function: app.js, which this module gets col from, runs after it
const GOODS = () => [{ k: 'name', t: 'Товар', v: g => g.title, h: nameCell, d: 'asc' },
  col('price', 'Цена, сум', g => g.price, g => `${fs(g.price)}${g.full > g.price ? sub(`<s>${fs(g.full)}</s>`) : ''}`),
  col('u', 'Продаж за неделю', g => (measured(g) ? g.u : null), unitsCell, { title: 'Сколько человек купили за 7 дней: счётчик Uzum или уход остатка' }),
  col('r', 'Выручка за неделю', g => (measured(g) ? g.r : null), g => (measured(g) ? sum(g.r) : '—'), { title: 'Продажи × цена' }),
  col('stock', 'Остаток, шт', g => g.stock, g => `${fs(g.stock)}${measured(g) && g.u > .5 ? sub(`на ${fs(Math.round(g.stock / g.u * 7))} дн.`) : ''}`)];
const goodsTable = (id, list) => (list.length ? dtable('mk-' + id, GOODS(), list, { sort: { k: 'r', dir: 'desc' } }) : nodata);
const shopLink = s => `<a class="pname plink" href="#market/s${s.id}"><b>${esc(s.title || 'Магазин ' + s.id)}</b>${myShop(s.id) ? tag('ваш') : ''}</a>`;

// ---------------- niches ----------------
function crumbs(path) {
  const p = path.slice(0, -1); if (!p.length) return '';
  return `<div class="col" style="gap:4px"><nav class="row wrap muted" style="gap:6px;font-size:14px" aria-label="Путь">${p.map(([id, t]) => `<a class="backlink" style="margin:0" href="#market${id === ROOT ? '' : '/c' + id}">${esc(id === ROOT ? 'Весь рынок' : t)}</a>`).join(ico('chev', 14))}</nav><h2 class="h2" style="font-size:var(--fs-24)">${esc(path[path.length - 1][1])}</h2></div>`;
}
function nicheKpis(d) {
  const m = d.me, all = d.all, g = growth(m);
  return `<div class="kpis">${kpi('Выручка за неделю', `${sum(m.r)} <small class="muted">сум</small>`, `${m.id === ROOT ? 'по собранным товарам' : all ? `${fp(m.r / all * 100, m.r / all < .01 ? 2 : 1)} всего рынка` : ''} ${g === null ? '' : delta(g)}`, 'Продажи × цена. Чужие продажи — оценка')}
${kpi('Продаж за неделю', fs(about(m.u)), m.u ? `средний чек ${fs(about(m.r / m.u))} сум` : '')}
${kpi('Товаров с продажами', perSold(m) === null ? '—' : fp(perSold(m), 0), `из ${fs(m.goods)} собранных, всего ${fs(m.total)}`, 'Доля товаров, которые купили хотя бы раз за неделю')}
${kpi('Продавцов', fs(m.shops), m.top === null ? '' : `у 10 крупнейших ${fp(m.top * 100, 0)} денег`)}</div>`;
}
function nicheTable(d, id = 'mk-cats') {
  const all = d.all || 0, part = d.me.r || 0;
  const cols = [{ k: 'name', t: 'Категория', v: r => r.title, d: 'asc', h: r => `<a class="pname plink" href="#market/c${r.id}"><span class="col" style="gap:2px"><b>${esc(r.title)}</b><span class="muted" style="font-size:12px">${r.up ? esc(r.up) + ' · ' : ''}${fs(r.total)} ${goodsW(r.total)}</span></span></a>` },
    col('r', 'Выручка за неделю', r => r.r, r => `${sum(r.r)}${r.r ? sub(sure(r.known)) : ''}`, { title: '«Точнее» — почти всё измерено; «примерно» и «грубо» — часть товаров посчитана по похожим' }),
    col('share', d.me.id === ROOT ? 'Доля рынка' : 'Доля категории', r => (part ? r.r / part * 100 : null), r => (r.r && part ? `${fp(r.r / part * 100, 1)}${d.me.id === ROOT ? '' : sub(`${fp(r.r / all * 100, 2)} рынка`)}` : '—')),
    col('growth', 'К прошлой неделе', growth, r => delta(growth(r)) || '—', { title: 'Появится, когда истории станет больше недели' }),
    col('u', 'Продаж', r => r.u, r => fs(about(r.u))),
    col('live', 'С продажами', perSold, r => (perSold(r) === null ? '—' : fp(perSold(r), 0)), { title: 'Доля собранных товаров, которые покупали за неделю' }),
    col('shops', 'Продавцов', r => r.shops, r => (r.shops === null ? '—' : `${fs(r.shops)}${r.r && r.shops ? sub(`${sum(r.r / r.shops)} на одного`) : ''}`)),
    col('top', 'У 10 крупнейших', r => (r.top === null ? null : r.top * 100), r => (r.top === null ? '—' : fp(r.top * 100, 0)), { title: 'Сколько денег категории забирают 10 самых крупных продавцов' }),
    col('entry', 'Вход', r => (entry(r) || [])[2] ?? null, r => pill(entry(r)), { d: 'asc', title: 'Легче — деньги поделены между многими продавцами; трудно — почти всё у десяти крупнейших' })];
  return dtable(id, cols, d.rows, { sort: { k: 'r', dir: 'desc' } });
}
function pageNiches(id) {
  const x = load('/market/cats?id=' + id), d = x.d; if (!d) return wait(x);
  if (!d.me) return cardBox('Ниши', '', nodata);
  const top = `${crumbs(d.path)}${d.me.r === null ? '' : nicheKpis(d)}`;
  const chart = spark((d.days || []).map(q => [q.day, q.r]), v => sum(v) + ' сум');
  if (id === ROOT) return `${top}${chart ? cardBox('Выручка по дням', 'за неделю, оценка', chart) : ''}${allNiches(d)}`;
  const list = d.rows.length ? cardBox('Подкатегории', `${fs(d.rows.length)}`, nicheTable(d), 'Нажмите на категорию, чтобы увидеть, что внутри. Столбцы сортируются по нажатию на заголовок.') : '';
  return `${top}${chart ? cardBox('Выручка по дням', 'за неделю, оценка', chart) : ''}${list}${inside(id)}`;
}
// The first page: the big sections, or every niche of the market in one table with a search over their names.
function allNiches(d) {
  const flat = M.flat || !!M.text.cats, x = flat ? load('/market/niches?text=' + encodeURIComponent(M.text.cats || '')) : null, seg = [['', 'Разделы'], ['1', 'Все ниши']];
  const body = !flat ? nicheTable(d) : x.d ? (x.d.rows.length ? nicheTable({ ...d, rows: x.d.rows }, 'mk-niches') : '<div class="empty">Такой ниши нет</div>') : wait(x);
  return `<section class="card"><div class="chead"><div class="seg" role="group" aria-label="Как показать">${seg.map(([k, l]) => `<button data-mk="flat" data-on="${k}" aria-pressed="${!!k === flat}">${l}</button>`).join('')}</div>${searchBox('cats', 'Найти нишу')}</div>${body}<span class="foot">Нажмите на категорию, чтобы увидеть, что внутри. Нажмите на заголовок столбца, чтобы отсортировать.${flat ? ' Показаны до 500 ниш с самой большой выручкой.' : ''}</span></section>`;
}
function inside(id) {
  const x = load('/market/cat?id=' + id), d = x.d; if (!d) return cardBox('Товары и продавцы', '', wait(x));
  S.dlim['mk-csh'] ??= 10; S.dlim['mk-cat'] ??= 50;
  const total = d.me.r || 0, best = d.prices.filter(p => p.r).sort((a, b) => b.r / b.goods - a.r / a.goods)[0];
  const range = p => (p.to === null ? `от ${fs(p.from)}` : p.from ? `${fs(p.from)} – ${fs(p.to)}` : `до ${fs(p.to)}`);
  const prices = d.prices.length ? cardBox('Где деньги по ценам', '', table([{ t: 'Цена, сум' }, { t: 'Доля денег', r: 1 }, { t: 'Выручка', r: 1 }, { t: 'Товаров', r: 1 }, { t: 'На один товар', r: 1 }],
    d.prices.map(p => [`<b>${range(p)}</b>`, total ? fp(p.r / total * 100, 0) : '—', sum(p.r), fs(p.goods), p === best ? `<b class="gain">${sum(p.r / p.goods)}</b>` : sum(p.r / p.goods)]), { stack: true }), best ? `Больше всего денег на один товар приходится при цене ${range(best)} сум.` : '') : '';
  const shops = d.shops.length ? cardBox('Продавцы', `${fs(d.me.shops)} ${shopW(d.me.shops)}`, dtable('mk-csh', [{ k: 'name', t: 'Магазин', v: s => s.title, h: shopLink, d: 'asc' }, col('r', 'Выручка за неделю', s => s.r, s => sum(s.r)), col('share', 'Доля', s => (total ? s.r / total * 100 : null), s => (total ? fp(s.r / total * 100, 1) : '—')), col('goods', 'Товаров здесь', s => s.goods)], d.shops, { sort: { k: 'r', dir: 'desc' } })) : '';
  return `<div class="grid2 mk2">${prices}${shops}</div>${cardBox('Товары', `первые ${fs(d.goods.length)} по выручке`, goodsTable('cat', d.goods))}`;
}

// ---------------- goods, shops ----------------
const searchBox = (k, ph) => `<label class="search">${ico('search', 18)}<input data-mk-find="${k}" value="${esc(M.text[k] || '')}" placeholder="${ph}" aria-label="${ph}" autocomplete="off"></label>`;
function pageGoods() {
  const x = load('/market/find?text=' + encodeURIComponent(M.text.goods || '')), d = x.d;
  return `<section class="card"><div class="chead"><h2>Товары рынка</h2>${searchBox('goods', 'Название товара')}</div>${d ? goodsTable('all', d.goods) : wait(x)}<span class="foot">Показаны до 300 товаров с самой большой выручкой. Прочерк в продажах: товар ещё не измерен.</span></section>`;
}
function pageShops() {
  const x = load('/market/shops?text=' + encodeURIComponent(M.text.shops || '')), d = x.d;
  const cols = [{ k: 'name', t: 'Магазин', v: s => s.title, h: shopLink, d: 'asc' }, col('r', 'Выручка за неделю', s => s.r, s => sum(s.r)), col('u', 'Продаж', s => s.u, s => fs(about(s.u))),
    col('week', 'Заказов за неделю', s => s.week, s => (s.week === null ? '—' : fs(s.week)), { title: 'По точному счётчику заказов магазина. Появляется на второй день' }), col('goods', 'Товаров', s => s.goods, s => `${fs(s.goods)}${sub(`с продажами ${fs(s.sold)}`)}`), col('orders', 'Всего заказов', s => s.orders)];
  return `<section class="card"><div class="chead"><h2>Магазины</h2>${searchBox('shops', 'Название магазина')}</div>${d ? (d.shops.length ? dtable('mk-shops', cols, d.shops, { sort: { k: 'r', dir: 'desc' } }) : nodata) : wait(x)}<span class="foot">Выручка считается по товарам, которые попали в сбор. «Всего заказов» — точное число со страницы магазина.</span></section>`;
}
const followBtn = (kind, id, on) => `<button class="btn ${on ? 'ghost' : 'pri'} sm" data-mk="follow" data-kind="${kind}" data-id="${id}"${on ? ' data-off="1"' : ''}>${on ? 'Не следить' : 'Следить'}</button>`;
const out = (href, t) => `<a class="btn ghost sm" href="${esc(href)}" target="_blank" rel="noopener">${t}</a>`;
function pageShop(id) {
  const x = load('/market/shop?id=' + id), d = x.d; if (!d) return wait(x);
  const s = d.shop, url = s.url ? (/^https:\/\/uzum\.uz\//.test(s.url) ? s.url : `https://uzum.uz/ru/shop/${encodeURIComponent(String(s.url).split('/').pop())}`) : '';
  const days = d.days.slice(1).map((q, i) => [q.day, q.orders - d.days[i].orders]);
  return `<section class="card"><div class="chead"><h2>${esc(s.title)}${myShop(s.id) ? tag('ваш') : ''}</h2><div class="row wrap" style="gap:8px">${url ? out(url, 'Открыть в Uzum') : ''}${followBtn('shop', s.id, d.watch)}</div></div></section>
<div class="kpis">${kpi('Выручка за неделю', `${sum(s.r)} <small class="muted">сум</small>`, 'оценка по товарам')}${kpi('Заказов за неделю', s.week === null ? '—' : fs(s.week), s.week === null ? 'появится на второй день' : 'точный счётчик магазина')}${kpi('Всего заказов', fs(s.orders), 'за всё время')}${kpi('Товаров', fs(s.goods), `с продажами ${fs(s.sold)}`)}</div>
${days.length > 1 ? cardBox('Заказы по дням', '', spark(days, fs)) : ''}${cardBox('Товары магазина', `${fs(d.goods.length)} ${goodsW(d.goods.length)}`, goodsTable('shop', d.goods))}`;
}
const SRC = { week: 'счётчик Uzum «купили на этой неделе»', stock: 'по уходу остатка', about: 'ещё не измерен', '': 'ещё не измерен' };
function pageProduct(id) {
  const x = load('/market/product?id=' + id), d = x.d; if (!d) return wait(x);
  const p = d.product, changes = d.days.filter((q, i) => i && q.price !== d.days[i - 1].price).map(q => [q.day, d.days[d.days.indexOf(q) - 1].price, q.price]);
  const pos = [...new Map(d.places.map(q => [q.text, q])).values()];
  return `<section class="card"><div class="chead"><div class="row" style="gap:14px;min-width:0">${pic(p.photo)}<div class="col" style="gap:4px;min-width:0"><h2>${esc(p.title)}${mine(p.pid) ? tag('ваш') : ''}</h2><span class="muted">${p.shop ? `<a class="linkbtn" href="#market/s${p.shop}">${esc(p.sname)}</a> · ` : ''}<a class="linkbtn" href="#market/c${p.cat}">${esc(p.cname || 'категория')}</a> · ★ ${fp(p.rating, 1).replace('%', '')} · ${fs(p.reviews)} ${plural(p.reviews, 'отзыв', 'отзыва', 'отзывов')}</span></div></div><div class="row wrap" style="gap:8px">${out('https://uzum.uz/ru/product/' + p.pid, 'Открыть в Uzum')}${followBtn('product', p.pid, d.watch)}</div></div></section>
<div class="kpis">${kpi('Продаж за неделю', unitsCell(p), SRC[p.src] ?? '')}${kpi('Выручка за неделю', measured(p) ? `${sum(p.r)} <small class="muted">сум</small>` : '—', 'продажи × цена')}${kpi('Цена', `${fs(p.price)} <small class="muted">сум</small>`, p.full > p.price ? `до скидки ${fs(p.full)}` : '')}${kpi('Остаток', `${fs(p.stock)} <small class="muted">шт</small>`, measured(p) && p.u > .5 ? `хватит на ${fs(Math.round(p.stock / p.u * 7))} дн.` : '')}</div>
${d.days.length > 1 ? `<div class="grid2 mk2">${cardBox('Цена', changes.length ? `${fs(changes.length)} ${plural(changes.length, 'изменение', 'изменения', 'изменений')}` : 'не менялась', `${spark(d.days.map(q => [q.day, q.price]), fs)}${changes.length ? table([{ t: 'День' }, { t: 'Было', r: 1 }, { t: 'Стало', r: 1 }], changes.slice(-8).reverse().map(q => [dateLong(Date.parse(q[0])), fs(q[1]), `<b>${fs(q[2])}</b>`])) : ''}`)}${cardBox('Остаток', '', spark(d.days.map(q => [q.day, q.stock]), v => fs(v) + ' шт'))}</div>` : cardBox('История', '', '<div class="empty">Цена и остаток записываются каждый день. График появится завтра.</div>')}
${pos.length ? cardBox('Места в поиске', '', table([{ t: 'Запрос' }, { t: 'Место', r: 1 }], pos.map(q => [esc(q.text), `<b>${fs(q.place)}</b>${q.ad ? ' реклама' : ''}`]), { stack: true })) : ''}
${d.near.length ? cardBox('Соседи по категории', 'с самой большой выручкой', goodsTable('near', d.near)) : ''}`;
}

// ---------------- search phrases ----------------
const words = t => new Set((String(t).toLowerCase().match(/[^\W\d_]{4,}|[а-яёўқғҳ]{4,}/giu) || []));
const CROWD = q => { const a = (q.reviews || 0) >= 500 ? 2 : (q.reviews || 0) >= 100 ? 1 : 0, b = q.total >= 5000 ? 2 : q.total >= 500 ? 1 : 0; return a + b >= 3 ? ['bad', 'трудно', 3] : a + b >= 1 ? ['idle', 'средне', 2] : ['ok', 'легче', 1]; };
const ownIds = () => [...new Set(S.skus.map(s => Number(s.productId)).filter(Boolean))];
function pageWords() {
  const x = load('/market/queries', { own: ownIds() }), d = x.d; if (!d) return wait(x);
  const place = m => `${m[2] ? 'реклама, ' : ''}<b>${fs(m[1])}</b>${m[3] && m[3] !== m[1] ? ` <span class="${m[1] < m[3] ? 'gain' : 'apr'}">${m[1] < m[3] ? '↑' : '↓'}${fs(Math.abs(m[1] - m[3]))}</span>` : ''}`;
  const cols = [{ k: 'text', t: 'Запрос', v: q => q.text, d: 'asc', h: q => `<b>${esc(q.text)}</b>${sub(q.ts ? `данные на ${C.startOfDay(q.ts) === C.startOfDay(Date.now()) ? timeHM(q.ts) : dateDM(q.ts)}` : 'собираем…')}` },
    col('mine', 'Ваше место', q => (q.mine.length ? q.mine[0][1] : null), q => (!q.ts ? '—' : q.mine.length ? place(q.mine[0]) + (q.mine.length > 1 ? sub(`ещё ${fs(q.mine.length - 1)} ${goodsW(q.mine.length - 1)}`) : '') : `<span class="muted">нет в первых ${fs(q.deep)}</span>`), { d: 'asc' }),
    col('total', 'Товаров', q => q.total), col('reviews', 'Отзывов у первых 20', q => q.reviews, q => fs(q.reviews), { title: 'Середина среди первых 20 товаров' }),
    col('price', 'Обычная цена', q => q.price), col('r', 'Выручка первых 20', q => q.r, q => (q.known ? sum(q.r) : '—'), { title: 'За неделю' }), col('ads', 'Рекламы', q => q.ads, q => fs(q.ads), { title: 'Рекламных мест среди первых 48 товаров' }),
    col('hard', 'Продвинуть', q => CROWD(q)[2], q => (q.ts ? pill(CROWD(q)) : '—'), { d: 'asc', title: 'По числу товаров и отзывов у первых 20' }), { k: 'x', t: '', lbl: '', r: 1, v: () => null, h: q => `<button class="btn ghost sm" data-mk="drop" data-text="${esc(q.text)}" aria-label="Убрать запрос ${esc(q.text)}" title="Убрать">Убрать</button>` }];
  const near = [...new Set(d.queries.flatMap(q => q.near))].filter(t => !d.queries.some(q => q.text === t.toLowerCase())).slice(0, 12);
  return `<section class="card"><div class="chead"><h2>Запросы покупателей</h2></div><form class="row wrap" style="gap:10px" data-mk-form="phrase"><input class="input grow" style="max-width:420px" name="text" maxlength="100" placeholder="Например, чехол для iphone 15" aria-label="Запрос" autocomplete="off"><button class="btn pri">Добавить</button></form>
${d.queries.length ? dtable('mk-words', cols, d.queries, { sort: { k: 'text', dir: 'asc' } }) : '<div class="empty">Добавьте запросы, по которым вас должны находить. Hisob покажет ваше место и кто стоит выше.</div>'}
${near.length ? `<div class="col" style="gap:8px"><span class="muted" style="font-size:14px">Uzum подсказывает покупателям рядом:</span><div class="row wrap" style="gap:6px">${near.map(t => `<button class="chip" data-mk="phrase" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>` : ''}
<span class="foot">Сколько раз запрос ищут, Uzum не показывает. Поэтому спрос видно по выручке первых 20 товаров.</span></section>${seo(d.queries)}`;
}
// The words that most of the first 20 goods have in their names and the seller's own product lacks.
function seo(queries) {
  const rows = [];
  for (const q of queries) for (const m of q.mine.slice(0, 5)) {
    const s = S.skus.find(k => String(k.productId) === String(m[0])); if (!s) continue;
    const have = words(s.title), stem = w => w.slice(0, Math.max(4, w.length - 2));
    const miss = q.words.filter(([w]) => ![...have].some(h => stem(h) === stem(w)));
    if (miss.length) rows.push([esc(s.title), esc(q.text), fs(m[1]), miss.slice(0, 5).map(([w, n]) => `<b>${esc(w)}</b> <span class="muted">${n} из 20</span>`).join(', ')]);
  }
  return rows.length ? cardBox('Чего не хватает названию', '', table([{ t: 'Ваш товар' }, { t: 'Запрос' }, { t: 'Место', r: 1 }, { t: 'Слова у первых 20, которых у вас нет' }], rows, { stack: true }), 'Добавляйте только то, что правда о товаре. По инструкции Uzum совпадение с текстом даёт 37% места в поиске, покупки и конверсия 51%, рейтинг и отзывы 7%, цена 5%.') : '';
}

// ---------------- what the seller follows ----------------
function pageWatch() {
  const x = load('/market/watch'), d = x.d;
  const note = g => { const l = g.days || [], a = l[l.length - 2], b = l[l.length - 1]; if (!a || !b) return '<span class="muted">история начнётся завтра</span>'; const t = []; if (a.price !== b.price) t.push(`цена ${fs(a.price)} → <b>${fs(b.price)}</b>`); if (b.stock === 0) t.push('<span class="gain">закончился</span>'); else if (b.stock > a.stock) t.push(`привезли ${fs(b.stock - a.stock)} шт`); return t.join(', ') || '<span class="muted">без изменений</span>'; };
  const cols = [...GOODS(), { k: 'new', t: 'Что изменилось', v: () => null, h: note }, { k: 'x', t: '', lbl: '', r: 1, v: () => null, h: g => `<button class="btn ghost sm" data-mk="follow" data-kind="product" data-id="${g.pid}" data-off="1" title="Не следить" aria-label="Не следить">Убрать</button>` }];
  const add = `<form class="row wrap" style="gap:10px" data-mk-form="follow"><input class="input grow" style="max-width:520px;flex:1 1 230px" name="link" maxlength="400" placeholder="Ссылка на товар или магазин с uzum.uz" aria-label="Ссылка" autocomplete="off"><button class="btn pri">Следить</button></form>`;
  return `<section class="card"><div class="chead"><h2>Мои конкуренты</h2></div>${add}${!d ? wait(x) : d.goods.length ? dtable('mk-watch', cols, d.goods, { sort: { k: 'r', dir: 'desc' } }) : d.shops.length || d.waiting.length ? '' : '<div class="empty">Вставьте ссылку: Hisob каждый день будет записывать цену, остаток и продажи.</div>'}${d && d.waiting.length ? `<span class="muted">Ждут первого сбора: ${fs(d.waiting.length)}</span>` : ''}</section>
${d && d.shops.length ? cardBox('Магазины', '', dtable('mk-wshops', [{ k: 'name', t: 'Магазин', v: s => s.title, h: shopLink, d: 'asc' }, col('r', 'Выручка за неделю', s => s.r, s => sum(s.r)), col('week', 'Заказов за неделю', s => s.week, s => (s.week === null ? '—' : fs(s.week))), col('orders', 'Всего заказов', s => s.orders)], d.shops, { sort: { k: 'r', dir: 'desc' } })) : ''}${exact()}`;
}
// The same estimate for the seller's own goods next to their real sales.
function exact() {
  const x = load('/market/own'), d = x.d; if (!d || !d.goods.length || !S.fin.length) return '';
  const rows = [];
  for (const g of d.goods) {
    if (!g.wt) continue; const to = g.wt * 1000, from = to - 7 * C.DAY; let real = 0;
    for (const r of S.fin) { const t = C.toMs(r.date ?? r.dateIssued); if (t >= from && t < to && r._sku && String(r._sku.productId) === String(g.pid)) real += C.itemMoney(r).qty; }
    rows.push([g, g.w || 0, real]);
  }
  const a = rows.reduce((s, r) => s + r[1], 0), b = rows.reduce((s, r) => s + r[2], 0); if (a + b < 10) return '';
  return cardBox('Насколько точны цифры', 'на ваших товарах', table([{ t: 'Товар' }, { t: 'Счётчик Uzum', r: 1 }, { t: 'Продано на деле, шт', r: 1 }], rows.sort((p, q) => q[2] - p[2]).slice(0, 15).map(r => [esc(r[0].title), fs(r[1]), fs(r[2])]), { total: ['<b>Всего</b>', fs(a), fs(b)], stack: true }), `Счётчик считает людей, а не штуки. У вас за неделю он показал ${fs(a)}, а продано ${fs(b)} шт${b ? `, расхождение ${fp(Math.abs(a / b - 1) * 100, 0)}` : ''}. Примерно так же он ошибается и у других.`);
}

// ---------------- the page ----------------
const TABS = [['', 'Ниши'], ['goods', 'Товары'], ['shops', 'Магазины'], ['words', 'Запросы'], ['watch', 'Конкуренты']];
const target = k => (/^c\d+$/.test(k) ? ['cat', +k.slice(1)] : /^s\d+$/.test(k) ? ['shop', +k.slice(1)] : /^p\d+$/.test(k) ? ['product', +k.slice(1)] : k === '' ? ['cat', ROOT] : null);
function bar(sub) {
  const st = M.st, t = target(sub), on = sub === '' || sub[0] === 'c' ? '' : sub[0] === 's' && /\d/.test(sub) ? 'shops' : sub[0] === 'p' ? 'goods' : sub, j = st.job;
  const pct = j && j.of ? ` ${Math.min(99, Math.round(j.done / j.of * 100))}%` : '';
  const upd = t && st.counted ? `<button class="btn ghost sm${j ? ' busy' : ''}" data-mk="press" data-kind="${t[0]}" data-id="${t[1]}" ${j || !st.left ? 'disabled' : ''} title="${st.left ? `Сегодня осталось обновлений: ${st.left}` : 'На сегодня обновления закончились'}">${ico('refresh', 16)}${j ? `Обновляем${pct}` : `Обновить сейчас · ${st.left} из 3`}</button>` : '';
  const when = st.counted ? `Данные на ${C.startOfDay(st.counted) === C.startOfDay(Date.now()) ? timeHM(st.counted) : dateDM(st.counted) + ', ' + timeHM(st.counted)}` : 'Данных пока нет';
  return `<div class="toolbar"><div class="seg" role="group" aria-label="Раздел аналитики">${TABS.map(([k, l]) => `<button data-mk="tab" data-to="${k}" aria-pressed="${on === k}">${l}</button>`).join('')}</div><span class="muted">${when}</span>${upd}</div>
${st.visit ? `<div class="banner info">Обходим рынок: ${fs(st.visit.done)} из ${fs(st.visit.of)} категорий.${st.visits ? '' : ' Первый обход занимает несколько часов, крупные категории собираются первыми. Любую категорию можно открыть и обновить, не дожидаясь конца.'}</div>` : ''}${st.problem && !j ? `<div class="banner">${esc(st.problem)}</div>` : ''}`;
}
export function pageMarket(sub = '') {
  const title = head('Аналитика', 'Весь рынок Uzum: где деньги, кто продаёт и сколько');
  if (!HERE) return `${title}<section class="card"><h2>Аналитика собирается на вашем компьютере</h2><span class="t2">Сайт сам не может обходить Uzum каждый день. Запустите Hisob на компьютере и откройте этот раздел там.</span><div><a class="btn pri" href="${LOCAL}">Открыть на компьютере</a></div></section>`;
  if (M.on === null) { poll(); return `${title}<section class="card">${wait({})}</section>`; }
  if (M.on === false) { if (!M.timer) poll(); return `${title}<section class="card"><h2>Hisob на компьютере не отвечает</h2><span class="t2">Закройте его и запустите снова файлом start.command.</span></section>`; }
  clearTimeout(M.timer); M.timer = setTimeout(poll, M.st.job ? 2e3 : M.st.visit ? 15e3 : 60e3);
  if (!M.st.on) return `${title}<section class="card"><h2>Включите сбор</h2><span class="t2">Раз в день Hisob будет обходить витрину Uzum как обычный гость и записывать цены, остатки и продажи. Ваш кабинет и ключ для этого не нужны. Первый обход идёт несколько часов, компьютер должен быть включён.</span><span class="muted">Uzum не разрешает роботам обходить поиск. Hisob делает это медленно, но Uzum может ограничить доступ к витрине с вашего интернета.</span><div><button class="btn pri" data-mk="on">Включить сбор</button></div></section>`;
  const ids = ownIds().slice(0, 60), key = ids.join();
  if (ids.length && M.own !== key) { M.own = key; call('/market/own', { ids }).catch(() => { M.own = ''; }); }
  const t = target(sub), body = sub === 'goods' ? pageGoods() : sub === 'shops' ? pageShops() : sub === 'words' ? pageWords() : sub === 'watch' ? pageWatch() : !t ? pageNiches(ROOT) : t[0] === 'shop' ? pageShop(t[1]) : t[0] === 'product' ? pageProduct(t[1]) : pageNiches(t[1]);
  return `${title}${bar(sub)}${body}${foot()}`;
}
function foot() {
  const c = M.st.check, off = `<button class="linkbtn" data-mk="how">Как это посчитано</button> · <button class="linkbtn" data-mk="off">Выключить сбор</button>`;
  return `<span class="foot">Продажи других магазинов — оценка.${c && c.orders ? ` Проверка: ${fs(c.shops)} ${plural(c.shops, 'магазин', 'магазина', 'магазинов')} по своим точным счётчикам получили ${fs(about(c.orders))} заказов за неделю.` : ''} ${off}</span>`;
}
const HOW = `<div class="col" style="gap:10px"><span><b>Продажи.</b> Uzum пишет на странице товара, сколько человек купили его за неделю. Где этого счётчика у нас ещё нет, продажи видны по тому, как уменьшился остаток. Если товар привезли, этот вариант в тот день не считается. Резкое списание со склада тоже не считается продажей.</span>
<span><b>Выручка</b> = продажи × цена на витрине.</span>
<span><b>Категория</b> = сумма её товаров. Часть товаров ещё не измерена, для них берётся среднее по товарам на похожих местах в той же категории. Чем таких больше, тем цифра грубее, это подписано под выручкой.</span>
<span><b>Что не входит.</b> В крупных категориях собираются самые продаваемые товары, до 1 000 в каждой. Товары ниже почти не продаются.</span></div>`;

// ---------------- events ----------------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-mk]'); if (!b) return; const k = b.dataset.mk, v = b.dataset;
  if (k === 'tab') location.hash = '#market' + (v.to ? '/' + v.to : '');
  else if (k === 'flat') { M.flat = !!v.on; if (!v.on) M.text.cats = ''; render(); }
  else if (k === 'on') send('/market/on', { on: true }, 'Сбор включён');
  else if (k === 'off') send('/market/on', { on: false }, 'Сбор выключен. Собранное осталось');
  else if (k === 'press') send('/market/press', { kind: v.kind, id: Number(v.id) });
  else if (k === 'follow') send('/market/follow', { kind: v.kind, id: Number(v.id), off: !!v.off }, v.off ? 'Больше не следим' : 'Следим');
  else if (k === 'phrase') send('/market/phrase', { text: v.text });
  else if (k === 'drop') send('/market/phrase', { text: v.text, off: true });
  else if (k === 'how') form(`<h2 class="h2">Как это посчитано</h2>${HOW}<div class="row" style="justify-content:flex-end"><button class="btn pri" value="ok">Понятно</button></div>`, () => { });
});
document.addEventListener('submit', e => {
  const k = e.target.dataset && e.target.dataset.mkForm; if (!k) return; e.preventDefault();
  const v = String(new FormData(e.target).get(k === 'phrase' ? 'text' : 'link') || '').trim(); if (!v) return;
  send('/market/' + k, k === 'phrase' ? { text: v } : { link: v }, k === 'phrase' ? 'Запрос добавлен' : 'Следим');
});
let findTimer; document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.mkFind; if (!k) return;
  M.text[k] = e.target.value; clearTimeout(findTimer);
  findTimer = setTimeout(() => { const at = e.target.selectionStart; render(); const i = document.querySelector(`[data-mk-find="${k}"]`); if (i) { i.focus(); i.setSelectionRange(at, at); } }, 350);
});
