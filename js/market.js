// «Аналитика»: the market of Uzum by niches, goods, shops and search phrases, from the pages of uzum.uz that the seller has
// opened in Chrome. The extension (extension/) saves them into the local Hisob server (market.py). Sales of other shops are
// estimates: the page says so, shows how much of a niche has been seen and which goods to open next.
import { S, render, head, dtable, col } from './app.js?v=48';
import { form } from './money.js?v=48';
import * as C from './calc.js?v=48';
import { esc, fs, fp, plural, ico, toast, table, dateDM, dateLong, timeHM } from './ui.js?v=48';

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
  const key = path + (body ? JSON.stringify(body) : ''), have = M.box.get(key), mark = M.st && M.st.last;
  if (have && (have.busy || have.mark === mark)) return have;
  const x = { d: have && have.d, err: '', busy: true, mark }; M.box.set(key, x);
  call(path, body).then(d => { x.d = d; }, e => { x.err = e.said ? e.message : 'Hisob на компьютере не отвечает'; }).finally(() => { x.busy = false; quiet(); });
  return x;
}
const forget = () => { for (const x of M.box.values()) x.mark = -1; };
async function poll() {
  clearTimeout(M.timer); if (!HERE || !onPage()) return;
  const was = JSON.stringify(M.st);
  try { M.st = await call('/market'); M.on = true; } catch (e) { if (!e.said) M.on = false; }
  clearTimeout(M.timer); M.timer = setTimeout(poll, 10e3);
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
  if (!r || !r.r || r.opened < 20 || r.shops <= 10) return null; // too few opened goods to judge
  const top = r.top ?? 1, per = r.shops ? r.r / r.shops : 0;
  const hard = top > .75, easy = top < .45 && r.shops >= 20 && per > 3e5;
  return hard ? ['bad', 'трудно', 3] : easy ? ['ok', 'легче', 1] : ['idle', 'средне', 2];
}
const pill = e => (e ? `<span class="pill ${e[0]}">${e[1]}</span>` : '—');
const seen = r => (r.total ? Math.min(100, (r.goods || 0) / r.total * 100) : null);

function spark(points, fmt) {
  const p = points.filter(x => Number.isFinite(x[1])); if (p.length < 2) return '';
  const max = Math.max(...p.map(x => x[1])) || 1, min = Math.min(...p.map(x => x[1]), max * .9), w = 600, h = 120, x = i => i / (p.length - 1) * w, y = v => h - 8 - (v - min) / (max - min || 1) * (h - 24);
  return `<div class="col" style="gap:6px"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px" role="img" aria-label="${esc(`от ${fmt(p[0][1])} до ${fmt(p[p.length - 1][1])}`)}"><polyline fill="none" stroke="var(--gain)" stroke-width="2" vector-effect="non-scaling-stroke" points="${p.map((q, i) => `${x(i).toFixed(1)},${y(q[1]).toFixed(1)}`).join(' ')}"/></svg><div class="row muted" style="justify-content:space-between;font-size:12px"><span>${dateDM(Date.parse(p[0][0]))}: ${fmt(p[0][1])}</span><span>${dateDM(Date.parse(p[p.length - 1][0]))}: ${fmt(p[p.length - 1][1])}</span></div></div>`;
}

// ---------------- tables ----------------
const nameCell = g => `<div class="row" style="gap:12px;min-width:0">${pic(g.photo)}<a class="pname plink" href="#market/p${g.pid}"><span class="col" style="gap:2px;min-width:0"><span class="row" style="gap:6px;min-width:0"><b class="ellipsis">${esc(g.title)}</b>${mine(g.pid) ? tag('ваш') : ''}</span><span class="muted" style="font-size:12px">${[g.sname && esc(g.sname), g.reviews ? `★ ${fp(g.rating, 1).replace('%', '')} · ${fs(g.reviews)}` : 'без отзывов'].filter(Boolean).join(' · ')}</span></span></a></div>`;
const measured = g => g.src === 'week';
const uzum = (kind, id) => `https://uzum.uz/${kind === 'cat' ? 'category' : 'ru/product'}/${id}`;
const unitsCell = g => (measured(g) ? (g.u < .5 ? '0' : fs(about(g.u))) : '<span class="muted" title="Откройте товар в Chrome, чтобы увидеть продажи">—</span>');
// a function: app.js, which this module gets col from, runs after it
const GOODS = () => [{ k: 'name', t: 'Товар', v: g => g.title, h: nameCell, d: 'asc' },
  col('price', 'Цена, сум', g => g.price, g => `${fs(g.price)}${g.full > g.price ? sub(`<s>${fs(g.full)}</s>`) : ''}`),
  col('u', 'Продаж за неделю', g => (measured(g) ? g.u : null), unitsCell, { title: 'Счётчик Uzum «купили на этой неделе». Виден на странице товара' }),
  col('r', 'Выручка за неделю', g => (measured(g) ? g.r : null), g => (measured(g) ? sum(g.r) : '—'), { title: 'Продажи × цена' }),
  col('stock', 'Остаток, шт', g => g.stock, g => `${g.stock === null ? '—' : fs(g.stock)}${measured(g) && g.stock && g.u > .5 ? sub(`на ${fs(Math.round(g.stock / g.u * 7))} дн.`) : ''}`)];
const goodsTable = (id, list) => (list.length ? dtable('mk-' + id, GOODS(), list, { sort: { k: 'r', dir: 'desc' } }) : nodata);
const shopLink = s => `<a class="pname plink" href="#market/s${s.id}"><b>${esc(s.title || 'Магазин ' + s.id)}</b>${myShop(s.id) ? tag('ваш') : ''}</a>`;

// ---------------- niches ----------------
function crumbs(path) {
  const p = path.slice(0, -1); if (!p.length) return '';
  return `<div class="col" style="gap:4px"><nav class="row wrap muted" style="gap:6px;font-size:14px" aria-label="Путь">${p.map(([id, t]) => `<a class="backlink" style="margin:0" href="#market${id === ROOT ? '' : '/c' + id}">${esc(id === ROOT ? 'Весь рынок' : t)}</a>`).join(ico('chev', 14))}</nav><h2 class="h2" style="font-size:var(--fs-24)">${esc(path[path.length - 1][1])}</h2></div>`;
}
function nicheKpis(d) {
  const m = d.me, all = d.all;
  return `<div class="kpis">${kpi('Выручка за неделю', `${sum(m.r)} <small class="muted">сум</small>`, m.id === ROOT ? 'по собранным товарам' : all ? `${fp(m.r / all * 100, m.r / all < .01 ? 2 : 1)} всего собранного` : '', 'Продажи × цена. Чужие продажи — оценка')}
${kpi('Продаж за неделю', fs(about(m.u)), m.u ? `средний чек ${fs(about(m.r / m.u))} сум` : '')}
${kpi('Собрано товаров', fs(m.goods), `${m.total ? `из ${fs(m.total)}, ` : ''}открыто ${fs(m.opened)}`, 'Продажи точно известны только у открытых товаров')}
${kpi('Продавцов', fs(m.shops), m.top === null || m.shops <= 10 ? 'у открытых товаров' : `у 10 крупнейших ${fp(m.top * 100, 0)} денег`, 'Продавец виден на странице товара')}</div>`;
}
// The map of the money: the area of a tile is the revenue. Rows of tiles are laid along the shorter side while that makes them squarer.
export function tiles(list, w, h) {
  const rows = list.filter(r => r.r > 0).sort((a, b) => b.r - a.r), all = rows.reduce((s, r) => s + r.r, 0), out = [];
  const area = r => r.r / all * w * h;
  let x = 0, y = 0, W = w, H = h, i = 0;
  while (i < rows.length) {
    const side = Math.min(W, H), worst = (sum, big, small) => Math.max(side * side * big / (sum * sum), sum * sum / (side * side * small));
    let n = 1, total = area(rows[i]), bad = worst(total, total, total);
    while (i + n < rows.length) { const a = area(rows[i + n]), next = worst(total + a, area(rows[i]), a); if (next > bad) break; bad = next; total += a; n++; }
    const deep = total / side; let at = 0;
    for (const r of rows.slice(i, i + n)) {
      const len = area(r) / deep;
      out.push(W >= H ? { r, x, y: y + at, w: deep, h: len } : { r, x: x + at, y, w: len, h: deep });
      at += len;
    }
    if (W >= H) { x += deep; W -= deep; } else { y += deep; H -= deep; }
    i += n;
  }
  return out;
}
function moneyMap(d) {
  const w = innerWidth < 700 ? 340 : innerWidth < 1100 ? 700 : 1080, h = innerWidth < 700 ? 420 : 340, sorted = d.rows.filter(r => r.r > 0).sort((a, b) => b.r - a.r);
  if (sorted.length < 3) return '';
  const all = sorted.reduce((s, r) => s + r.r, 0), big = sorted[0].r;
  const html = tiles(sorted.slice(0, 40), w, h).map(t => {
    const share = fp(t.r.r / all * 100, 1), name = esc(t.r.title), p = v => (v * 100).toFixed(3) + '%';
    return `<a class="mktile" href="#market/c${t.r.id}" title="${name}: ${sum(t.r.r)} сум за неделю, ${share}" aria-label="${name}: ${sum(t.r.r)} сум за неделю, ${share}" style="left:${p(t.x / w)};top:${p(t.y / h)};width:${p(t.w / w)};height:${p(t.h / h)}"><span style="--k:${Math.round(10 + 34 * Math.sqrt(t.r.r / big))}%">${t.w > 64 && t.h > 34 ? `<b>${name}</b>` : ''}${t.w > 112 && t.h > 62 ? `<small class="num">${sum(t.r.r)} · ${share}</small>` : ''}</span></a>`;
  }).join('');
  return cardBox('Где деньги', 'чем больше плитка, тем больше выручка за неделю', `<div class="mkmap" style="height:${h}px">${html}</div>`, sorted.length > 40 ? 'Показаны 40 категорий с самой большой выручкой.' : '');
}
// The leaders on the first page: the same lists as in «Магазины» and «Товары», ten lines each.
function leaders(d) {
  const all = d.me.r || 0, a = load('/market/shops?text='), b = load('/market/find?text=');
  const shops = a.d && a.d.shops.filter(s => s.r).sort((p, q) => q.r - p.r).slice(0, 10), goods = b.d && b.d.goods.filter(g => measured(g) && g.r).sort((p, q) => q.r - p.r).slice(0, 10);
  const bar = v => `<span class="mkbar"><i style="width:${Math.max(2, v * 100).toFixed(1)}%"></i></span>`;
  const list = (rows, name) => table([{ t: '№' }, { t: name }, { t: 'За неделю, сум', r: 1 }, { t: 'Доля', r: 1 }], rows.map((r, i) => [i + 1, `${name === 'Магазин' ? shopLink(r) : `<a class="pname plink" href="#market/p${r.pid}"><b class="ellipsis">${esc(r.title)}</b>${mine(r.pid) ? tag('ваш') : ''}</a>`}${bar(r.r / rows[0].r)}`, sum(r.r), all ? fp(r.r / all * 100, 1) : '—']));
  const box = (title, x, rows, name, tab) => cardBox(title, '', !x.d ? wait(x) : rows.length ? list(rows, name) : nodata, `<a class="linkbtn" href="#market/${tab}">Показать все</a>`);
  return `<div class="grid2 mk2">${box('Топ магазинов', a, shops, 'Магазин', 'shops')}${box('Топ товаров', b, goods, 'Товар', 'goods')}</div>`;
}
function nicheTable(d, id = 'mk-cats') {
  const all = d.all || 0, part = d.me.r || 0;
  const cols = [{ k: 'name', t: 'Категория', v: r => r.title, d: 'asc', h: r => `<a class="pname plink" href="#market/c${r.id}"><span class="col" style="gap:2px"><b>${esc(r.title)}</b><span class="muted" style="font-size:12px">${r.up ? esc(r.up) : ''}${r.up && r.total ? ' · ' : ''}${r.total ? `${fs(r.total)} ${goodsW(r.total)}` : ''}</span></span></a>` },
    col('r', 'Выручка за неделю', r => r.r, r => (r.goods ? `${sum(r.r)}${r.r ? sub(sure(r.known)) : ''}` : '—'), { title: '«Точнее» — почти всё измерено; «примерно» и «грубо» — часть товаров посчитана по похожим' }),
    col('share', 'Доля', r => (part ? r.r / part * 100 : null), r => (r.r && part ? `${fp(r.r / part * 100, 1)}${d.me.id === ROOT ? '' : sub(`${fp(r.r / all * 100, 2)} всего`)}` : '—')),
    col('seen', 'Собрано', seen, r => (r.goods ? `${fs(r.goods)}${r.total ? sub(`${fp(seen(r), seen(r) < 1 ? 2 : 0)} ниши`) : ''}` : '<span class="muted">не открывали</span>'), { title: 'Сколько товаров ниши попало в базу с открытых вами страниц' }),
    col('u', 'Продаж', r => r.u, r => (r.goods ? fs(about(r.u)) : '—')),
    col('shops', 'Продавцов', r => r.shops, r => (!r.shops ? '—' : `${fs(r.shops)}${r.r && r.shops ? sub(`${sum(r.r / r.shops)} на одного`) : ''}`)),
    col('top', 'У 10 крупнейших', r => (r.top === null || r.shops <= 10 ? null : r.top * 100), r => (r.top === null || r.shops <= 10 ? '—' : fp(r.top * 100, 0)), { title: 'Сколько денег категории забирают 10 самых крупных продавцов' }),
    col('entry', 'Вход', r => (entry(r) || [])[2] ?? null, r => pill(entry(r)), { d: 'asc', title: 'Легче — деньги поделены между многими продавцами; трудно — почти всё у десяти крупнейших. Нужны 20 открытых товаров и больше 10 продавцов' })];
  return dtable(id, cols, d.rows, { sort: { k: 'r', dir: 'desc' } });
}
function pageNiches(id) {
  const x = load('/market/cats?id=' + id), d = x.d; if (!d) return wait(x);
  if (!d.me) return cardBox('Ниши', '', nodata);
  const top = `${crumbs(d.path)}${d.me.goods ? nicheKpis(d) : ''}`;
  if (id === ROOT) return `${top}${moneyMap(d)}${allNiches(d)}${d.me.goods ? leaders(d) : ''}`;
  const list = d.rows.length ? cardBox('Подкатегории', `${fs(d.rows.length)}`, nicheTable(d), 'Нажмите на категорию, чтобы увидеть, что внутри. Столбцы сортируются по нажатию на заголовок.') : '';
  return `${top}<div class="row wrap" style="gap:8px">${out(uzum('cat', id), 'Открыть нишу в Uzum')}</div>${moneyMap(d)}${list}${inside(id)}`;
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
  if (!d.goods.length) return cardBox('Здесь ещё пусто', '', '<span class="t2">Откройте эту нишу в Chrome и пролистайте товары. Они сами появятся здесь.</span>');
  const total = d.me.r || 0, best = d.prices.filter(p => p.r).sort((a, b) => b.r / b.goods - a.r / a.goods)[0];
  const range = p => (p.to === null ? `от ${fs(p.from)}` : p.from ? `${fs(p.from)} – ${fs(p.to)}` : `до ${fs(p.to)}`);
  const prices = d.prices.length ? cardBox('Где деньги по ценам', '', table([{ t: 'Цена, сум' }, { t: 'Доля денег', r: 1 }, { t: 'Выручка', r: 1 }, { t: 'Товаров', r: 1 }, { t: 'На один товар', r: 1 }],
    d.prices.map(p => [`<b>${range(p)}</b>`, total ? fp(p.r / total * 100, 0) : '—', sum(p.r), fs(p.goods), p === best ? `<b class="gain">${sum(p.r / p.goods)}</b>` : sum(p.r / p.goods)]), { stack: true }), best ? `Больше всего денег на один товар приходится при цене ${range(best)} сум.` : '') : '';
  const shops = d.shops.length ? cardBox('Продавцы', `${fs(d.me.shops)} ${shopW(d.me.shops)}`, dtable('mk-csh', [{ k: 'name', t: 'Магазин', v: s => s.title, h: shopLink, d: 'asc' }, col('r', 'Выручка за неделю', s => s.r, s => sum(s.r)), col('share', 'Доля', s => (total ? s.r / total * 100 : null), s => (total ? fp(s.r / total * 100, 1) : '—')), col('goods', 'Товаров здесь', s => s.goods)], d.shops, { sort: { k: 'r', dir: 'desc' } })) : '';
  const todo = d.todo.length ? cardBox('Откройте, чтобы посчитать точнее', `${fs(d.me.opened || 0)} из ${fs(d.me.goods)} уже открыты`, `<div class="col" style="gap:0">${d.todo.map(g => `<div class="row" style="gap:12px;padding:8px 0;min-width:0">${pic(g.photo)}<span class="col grow" style="gap:2px;min-width:0"><b class="ellipsis">${esc(g.title)}</b><span class="muted" style="font-size:12px">${fs(g.price)} сум · ${fs(g.reviews || 0)} ${plural(g.reviews || 0, 'отзыв', 'отзыва', 'отзывов')}</span></span>${out(uzum('product', g.pid), 'Открыть')}</div>`).join('')}</div>`, 'Это товары с самым большим числом отзывов, у которых продажи ещё неизвестны. Открыли страницу, и цифры сохранились.') : '';
  return `${todo}<div class="grid2 mk2">${prices}${shops}</div>${cardBox('Товары', `${fs(d.goods.length)} ${goodsW(d.goods.length)}`, goodsTable('cat', d.goods))}`;
}

// ---------------- goods, shops ----------------
const searchBox = (k, ph) => `<label class="search">${ico('search', 18)}<input data-mk-find="${k}" value="${esc(M.text[k] || '')}" placeholder="${ph}" aria-label="${ph}" autocomplete="off"></label>`;
function pageGoods() {
  const x = load('/market/find?text=' + encodeURIComponent(M.text.goods || '')), d = x.d;
  return `<section class="card"><div class="chead"><h2>Товары рынка</h2>${searchBox('goods', 'Название товара')}</div>${d ? goodsTable('all', d.goods) : wait(x)}<span class="foot">Показаны до 300 товаров. Прочерк в продажах: вы ещё не открывали страницу этого товара.</span></section>`;
}
function pageShops() {
  const x = load('/market/shops?text=' + encodeURIComponent(M.text.shops || '')), d = x.d;
  const cols = [{ k: 'name', t: 'Магазин', v: s => s.title, h: shopLink, d: 'asc' }, col('r', 'Выручка за неделю', s => s.r, s => sum(s.r)), col('u', 'Продаж', s => s.u, s => fs(about(s.u))),
    col('week', 'Заказов за неделю', s => s.week, s => (s.week === null ? '—' : fs(s.week)), { title: 'По точному счётчику заказов. Появится, когда откроете магазин в два разных дня' }), col('goods', 'Товаров', s => s.goods, s => (s.goods ? `${fs(s.goods)}${sub(`открыто ${fs(s.sold)}`)}` : '—')), col('orders', 'Всего заказов', s => s.orders)];
  return `<section class="card"><div class="chead"><h2>Магазины</h2>${searchBox('shops', 'Название магазина')}</div>${d ? (d.shops.length ? dtable('mk-shops', cols, d.shops, { sort: { k: 'r', dir: 'desc' } }) : nodata) : wait(x)}<span class="foot">Выручка считается по товарам, которые вы открывали. «Всего заказов» — точное число со страницы магазина.</span></section>`;
}
const followBtn = (kind, id, on) => `<button class="btn ${on ? 'ghost' : 'pri'} sm" data-mk="follow" data-kind="${kind}" data-id="${id}"${on ? ' data-off="1"' : ''}>${on ? 'Не следить' : 'Следить'}</button>`;
const out = (href, t) => `<a class="btn ghost sm" href="${esc(href)}" target="_blank" rel="noopener">${t}</a>`;
function pageShop(id) {
  const x = load('/market/shop?id=' + id), d = x.d; if (!d) return wait(x);
  const s = d.shop, url = s.url ? (/^https:\/\/uzum\.uz\//.test(s.url) ? s.url : `https://uzum.uz/ru/shop/${encodeURIComponent(String(s.url).split('/').pop())}`) : '';
  const days = d.days.slice(1).map((q, i) => [q.day, q.orders - d.days[i].orders]);
  return `<section class="card"><div class="chead"><h2>${esc(s.title)}${myShop(s.id) ? tag('ваш') : ''}</h2><div class="row wrap" style="gap:8px">${url ? out(url, 'Открыть в Uzum') : ''}${followBtn('shop', s.id, d.watch)}</div></div></section>
<div class="kpis">${kpi('Выручка за неделю', `${sum(s.r)} <small class="muted">сум</small>`, 'по открытым товарам')}${kpi('Заказов за неделю', s.week === null ? '—' : fs(s.week), s.week === null ? 'откройте магазин в другой день' : 'точный счётчик магазина')}${kpi('Всего заказов', fs(s.orders), 'за всё время')}${kpi('Товаров', fs(s.goods), `открыто ${fs(s.sold)}`)}</div>
${days.length > 1 ? cardBox('Заказы по дням', '', spark(days, fs)) : ''}${cardBox('Товары магазина', `${fs(d.goods.length)} ${goodsW(d.goods.length)}`, goodsTable('shop', d.goods))}`;
}
const SRC = p => (measured(p) ? `счётчик Uzum на ${dateDM(p.wt * 1000)}` : 'откройте товар в Chrome');
function pageProduct(id) {
  const x = load('/market/product?id=' + id), d = x.d; if (!d) return wait(x);
  const p = d.product, changes = d.days.filter((q, i) => i && q.price !== d.days[i - 1].price).map(q => [q.day, d.days[d.days.indexOf(q) - 1].price, q.price]);
  const pos = [...new Map(d.places.map(q => [q.text, q])).values()];
  return `<section class="card"><div class="chead"><div class="row" style="gap:14px;min-width:0">${pic(p.photo)}<div class="col" style="gap:4px;min-width:0"><h2>${esc(p.title)}${mine(p.pid) ? tag('ваш') : ''}</h2><span class="muted">${p.shop ? `<a class="linkbtn" href="#market/s${p.shop}">${esc(p.sname)}</a> · ` : ''}<a class="linkbtn" href="#market/c${p.cat}">${esc(p.cname || 'категория')}</a> · ★ ${fp(p.rating, 1).replace('%', '')} · ${fs(p.reviews)} ${plural(p.reviews, 'отзыв', 'отзыва', 'отзывов')}</span></div></div><div class="row wrap" style="gap:8px">${out(uzum('product', p.pid), 'Открыть в Uzum')}${followBtn('product', p.pid, d.watch)}</div></div></section>
<div class="kpis">${kpi('Продаж за неделю', unitsCell(p), SRC(p))}${kpi('Выручка за неделю', measured(p) ? `${sum(p.r)} <small class="muted">сум</small>` : '—', 'продажи × цена')}${kpi('Цена', `${fs(p.price)} <small class="muted">сум</small>`, p.full > p.price ? `до скидки ${fs(p.full)}` : '')}${kpi('Остаток', p.stock === null ? '—' : `${fs(p.stock)} <small class="muted">шт</small>`, measured(p) && p.u > .5 ? `хватит на ${fs(Math.round(p.stock / p.u * 7))} дн.` : '')}</div>
${d.days.length > 1 ? `<div class="grid2 mk2">${cardBox('Цена', changes.length ? `${fs(changes.length)} ${plural(changes.length, 'изменение', 'изменения', 'изменений')}` : 'не менялась', `${spark(d.days.map(q => [q.day, q.price]), fs)}${changes.length ? table([{ t: 'День' }, { t: 'Было', r: 1 }, { t: 'Стало', r: 1 }], changes.slice(-8).reverse().map(q => [dateLong(Date.parse(q[0])), fs(q[1]), `<b>${fs(q[2])}</b>`])) : ''}`)}${cardBox('Остаток', '', spark(d.days.filter(q => q.stock !== null).map(q => [q.day, q.stock]), v => fs(v) + ' шт'))}</div>` : cardBox('История', '', '<div class="empty">График появится, когда откроете этот товар в другой день.</div>')}
${pos.length ? cardBox('Места в поиске', '', table([{ t: 'Запрос' }, { t: 'Место', r: 1 }], pos.map(q => [esc(q.text), `<b>${fs(q.place)}</b>`]), { stack: true })) : ''}
${d.near.length ? cardBox('Соседи по категории', 'с самой большой выручкой', goodsTable('near', d.near)) : ''}`;
}

// ---------------- search phrases ----------------
const words = t => new Set((String(t).toLowerCase().match(/[^\W\d_]{4,}|[а-яёўқғҳ]{4,}/giu) || []));
const CROWD = q => { const a = (q.reviews || 0) >= 500 ? 2 : (q.reviews || 0) >= 100 ? 1 : 0, b = q.total >= 5000 ? 2 : q.total >= 500 ? 1 : 0; return a + b >= 3 ? ['bad', 'трудно', 3] : a + b >= 1 ? ['idle', 'средне', 2] : ['ok', 'легче', 1]; };
const ownIds = () => [...new Set(S.skus.map(s => Number(s.productId)).filter(Boolean))];
function pageWords() {
  const x = load('/market/queries', { own: ownIds() }), d = x.d; if (!d) return wait(x);
  const place = m => `<b>${fs(m[1])}</b>${m[2] && m[2] !== m[1] ? ` <span class="${m[1] < m[2] ? 'gain' : 'apr'}">${m[1] < m[2] ? '↑' : '↓'}${fs(Math.abs(m[1] - m[2]))}</span>` : ''}`;
  const cols = [{ k: 'text', t: 'Запрос', v: q => q.text, d: 'asc', h: q => `<b>${esc(q.text)}</b>${sub(q.ts ? `данные на ${C.startOfDay(q.ts) === C.startOfDay(Date.now()) ? timeHM(q.ts) : dateDM(q.ts)}`   : 'откройте поиск')}` },
    col('mine', 'Ваше место', q => (q.mine.length ? q.mine[0][1] : null), q => (!q.ts ? '—' : q.mine.length ? place(q.mine[0]) + (q.mine.length > 1 ? sub(`ещё ${fs(q.mine.length - 1)} ${goodsW(q.mine.length - 1)}`) : '') : `<span class="muted">нет в первых ${fs(q.deep)}</span>`), { d: 'asc' }),
    col('total', 'Товаров', q => q.total), col('reviews', 'Отзывов у первых 20', q => q.reviews, q => fs(q.reviews), { title: 'Середина среди первых 20 товаров' }),
    col('price', 'Обычная цена', q => q.price), col('r', 'Выручка первых 20', q => q.r, q => (q.known ? `${sum(q.r)}${sub(`открыто ${fs(q.known)} из ${fs(q.head)}`)}` : '—'), { title: 'За неделю, по товарам, которые вы открывали' }), 
    col('hard', 'Продвинуть', q => CROWD(q)[2], q => (q.ts ? pill(CROWD(q)) : '—'), { d: 'asc', title: 'По числу товаров и отзывов у первых 20' }), { k: 'x', t: '', lbl: '', r: 1, v: () => null, h: q => `<div class="row" style="gap:6px;justify-content:flex-end">${out('https://uzum.uz/ru/search?query=' + encodeURIComponent(q.text), 'Искать')}<button class="btn ghost sm" data-mk="drop" data-text="${esc(q.text)}" aria-label="Убрать запрос ${esc(q.text)}" title="Убрать">Убрать</button></div>` }];
  return `<section class="card"><div class="chead"><h2>Запросы покупателей</h2></div><form class="row wrap" style="gap:10px" data-mk-form="phrase"><input class="input grow" style="max-width:420px" name="text" maxlength="100" placeholder="Например, чехол для iphone 15" aria-label="Запрос" autocomplete="off"><button class="btn pri">Добавить</button></form>
${d.queries.length ? dtable('mk-words', cols, d.queries, { sort: { k: 'text', dir: 'asc' } }) : '<div class="empty">Ищите в Chrome на uzum.uz: каждый запрос, места товаров и ваше место сохранятся здесь.</div>'}
<span class="foot">Сколько раз запрос ищут, Uzum не показывает. Поэтому спрос видно по выручке первых 20 товаров. Место обновляется, когда вы снова открываете поиск.</span></section>${seo(d.queries)}`;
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
  const note = g => { const l = g.days || [], a = l[l.length - 2], b = l[l.length - 1]; if (!a || !b) return '<span class="muted">откройте в другой день</span>'; const t = []; if (a.price !== b.price) t.push(`цена ${fs(a.price)} → <b>${fs(b.price)}</b>`); if (b.stock === 0) t.push('<span class="gain">закончился</span>'); else if (a.stock !== null && b.stock > a.stock) t.push(`привезли ${fs(b.stock - a.stock)} шт`); return t.join(', ') || '<span class="muted">без изменений</span>'; };
  const cols = [...GOODS(), { k: 'new', t: 'Что изменилось', v: () => null, h: note }, { k: 'x', t: '', lbl: '', r: 1, v: () => null, h: g => `<div class="row" style="gap:6px;justify-content:flex-end">${out(uzum('product', g.pid), 'Открыть')}<button class="btn ghost sm" data-mk="follow" data-kind="product" data-id="${g.pid}" data-off="1" title="Не следить" aria-label="Не следить">Убрать</button></div>` }];
  const add = `<form class="row wrap" style="gap:10px" data-mk-form="follow"><input class="input grow" style="max-width:520px;flex:1 1 230px" name="link" maxlength="400" placeholder="Ссылка на товар или магазин с uzum.uz" aria-label="Ссылка" autocomplete="off"><button class="btn pri">Следить</button></form>`;
  return `<section class="card"><div class="chead"><h2>Мои конкуренты</h2></div>${add}${!d ? wait(x) : d.goods.length ? dtable('mk-watch', cols, d.goods, { sort: { k: 'r', dir: 'desc' } }) : d.shops.length || d.waiting.length ? '' : '<div class="empty">Вставьте ссылку или нажмите «Следить» на странице товара. Цена, остаток и продажи записываются каждый раз, когда вы его открываете.</div>'}${d && d.waiting.length ? `<div class="row wrap" style="gap:8px"><span class="muted">Откройте в первый раз:</span>${d.waiting.map(w => out(uzum('product', w.id), 'товар ' + w.id)).join('')}</div>` : ''}</section>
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
  const st = M.st, on = sub === '' || sub[0] === 'c' ? '' : sub[0] === 's' && /\d/.test(sub) ? 'shops' : sub[0] === 'p' ? 'goods' : sub;
  const when = `Последняя страница ${C.startOfDay(st.last) === C.startOfDay(Date.now()) ? 'в ' + timeHM(st.last) : dateDM(st.last)}`, t = st.today;
  return `<div class="toolbar"><div class="seg" role="group" aria-label="Раздел аналитики">${TABS.map(([k, l]) => `<button data-mk="tab" data-to="${k}" aria-pressed="${on === k}">${l}</button>`).join('')}</div><span class="muted">${when} · сегодня открыто товаров: ${fs(t.opened)}</span></div>`;
}
export function pageMarket(sub = '') {
  const title = head('Аналитика', 'Рынок Uzum по страницам, которые вы открываете: где деньги, кто продаёт и сколько');
  if (!HERE) return `${title}<section class="card"><h2>Аналитика собирается на вашем компьютере</h2><span class="t2">Данные сохраняет расширение для Chrome в базу на компьютере. Запустите Hisob там и откройте этот раздел.</span><div><a class="btn pri" href="${LOCAL}">Открыть на компьютере</a></div></section>`;
  if (M.on === null) { poll(); return `${title}<section class="card">${wait({})}</section>`; }
  if (M.on === false) { if (!M.timer) poll(); return `${title}<section class="card"><h2>Hisob на компьютере не отвечает</h2><span class="t2">Закройте его и запустите снова файлом start.command.</span></section>`; }
  clearTimeout(M.timer); M.timer = setTimeout(poll, 10e3);
  if (!M.st.last) return `${title}${start()}`;
  const ids = ownIds().slice(0, 60), key = ids.join();
  if (ids.length && M.own !== key) { M.own = key; call('/market/own', { ids }).catch(() => { M.own = ''; }); }
  const t = target(sub), body = sub === 'goods' ? pageGoods() : sub === 'shops' ? pageShops() : sub === 'words' ? pageWords() : sub === 'watch' ? pageWatch() : !t ? pageNiches(ROOT) : t[0] === 'shop' ? pageShop(t[1]) : t[0] === 'product' ? pageProduct(t[1]) : pageNiches(t[1]);
  return `${title}${bar(sub)}${body}${foot()}`;
}
// Nothing is collected yet: how to put the extension into Chrome.
function start() {
  const steps = ['Откройте в Chrome адрес <b>chrome://extensions</b>', 'Включите «Режим разработчика» справа вверху', 'Нажмите «Загрузить распакованное расширение» и выберите папку <b>extension</b> внутри папки Hisob', 'Откройте uzum.uz и смотрите ниши и товары как обычно'];
  return `<section class="card"><h2>Поставьте расширение в Chrome</h2><span class="t2">Пока вы смотрите uzum.uz, оно само сохраняет сюда товары, цены, остатки и продажи.</span><ol class="col" style="gap:8px;padding-left:20px;margin:0">${steps.map(t => `<li>${t}</li>`).join('')}</ol><div>${out('https://uzum.uz/ru', 'Открыть uzum.uz')}</div></section>`;
}
const foot = () => '<span class="foot">Продажи других магазинов — оценка. Данные старше 30 дней не показываются. <button class="linkbtn" data-mk="how">Как это посчитано</button></span>';
const HOW = `<div class="col" style="gap:10px"><span><b>Откуда данные.</b> Расширение сохраняет то, что показала открытая вами страница uzum.uz. Само оно ничего не открывает.</span>
<span><b>Продажи.</b> На странице товара Uzum пишет, сколько человек купили его на этой неделе. Hisob берёт это число. Оно считает людей, а не штуки, поэтому на деле продано бывает больше.</span>
<span><b>Выручка</b> = продажи × цена на витрине.</span>
<span><b>Ниша</b> = сумма её собранных товаров. Для товаров, которые вы видели в списке, но не открывали, берётся среднее по открытым с похожим числом отзывов. Если таких много, под выручкой написано «примерно» или «грубо».</span>
<span><b>Чего не видно.</b> Товары, до которых вы не долистали, не входят. Столбец «Собрано» показывает, какая часть ниши уже есть.</span></div>`;

// ---------------- events ----------------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-mk]'); if (!b) return; const k = b.dataset.mk, v = b.dataset;
  if (k === 'tab') location.hash = '#market' + (v.to ? '/' + v.to : '');
  else if (k === 'flat') { M.flat = !!v.on; if (!v.on) M.text.cats = ''; render(); }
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
