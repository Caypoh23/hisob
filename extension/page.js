// Hisob on the pages of uzum.uz: hands what the opened page shows over to Hisob on this computer and shows what Hisob knows:
// a line under the cards of goods it has figures for, and a small panel. Nothing is sent to Uzum and no page is opened by itself.
const ask = (path, body) => new Promise(res => { try { chrome.runtime.sendMessage({ path, body }, r => res(chrome.runtime.lastError ? null : r)); } catch { res(null); } });
const n0 = v => Math.round(v).toLocaleString('ru-RU');
const short = v => (v >= 1e9 ? (v / 1e9).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млрд' : v >= 1e6 ? (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: v >= 1e7 ? 0 : 1 }) + ' млн' : v >= 1e3 ? n0(v / 1e3) + ' тыс.' : n0(v));
const sales = n => { const a = Math.round(n), b = a % 10, c = a % 100; return b === 1 && c !== 11 ? 'продажа' : b > 1 && b < 5 && (c < 12 || c > 14) ? 'продажи' : 'продаж'; };
const idOf = href => { const m = /\/product\/[^/?#]*?(\d+)(?:[/?#]|$)/.exec(href || ''); return m ? Number(m[1]) : null; };
const known = new Map();
const el = (tag, css, text) => { const x = document.createElement(tag); if (css) x.style.cssText = css; if (text !== undefined) x.textContent = text; return x; };

// ---------------- cards in search and categories ----------------
const LINE = 'display:block;margin:4px 0 0;padding:4px 8px;border-radius:8px;background:#0B0B0D;color:#C8F53C;font:600 12px/1.35 system-ui,sans-serif;';
async function cards() {
  const list = [...document.querySelectorAll('a[href*="/product/"]')].filter(a => a.dataset.testId === 'product-card--default' || a.classList.contains('product-card'));
  const search = /\/search/.test(location.pathname); let place = 0; const want = [];
  for (const a of list) {
    place++; const id = idOf(a.getAttribute('href')); if (!id) continue;
    if (!known.has(id)) { known.set(id, null); want.push(id); }
    const g = known.get(id), text = [search ? `№ ${place}` : '', g ? `${n0(g.u)} ${sales(g.u)} · ${short(g.r)} сум за неделю` : '', g ? `остаток ${n0(g.stock)}` : ''].filter(Boolean).join(' · ');
    let line = a.querySelector(':scope > .hisob-line'); if (!text) { if (line) line.remove(); continue; }
    if (!line) { line = el('span', LINE); line.className = 'hisob-line'; a.append(line); }
    if (line.textContent !== text) line.textContent = text;
  }
  for (let i = 0; i < want.length; i += 100) {
    const r = await ask('/market/goods', { ids: want.slice(i, i + 100) });
    if (!r || !r.ok) { for (const id of want.slice(i)) known.delete(id); return false; }
    for (const g of r.d.goods) known.set(g.pid, g);
  }
  return want.length > 0;
}

// ---------------- the corner panel ----------------
let box = null, inside = null, closed = false, here = '';
function panel(rows, acts = [], note = '') {
  if (closed) return;
  if (!box || !box.isConnected) {
    box = el('div', 'position:fixed;right:16px;bottom:16px;z-index:2147483000;'); inside = el('div', 'width:252px;padding:12px 16px;border-radius:18px;background:#151518;color:#F5F5F7;font:14px/1.45 system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.35)');
    box.attachShadow({ mode: 'closed' }).append(inside); document.body.append(box);
  }
  const top = el('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px'), x = el('button', 'all:unset;cursor:pointer;color:#9A9AA4;padding:2px 6px', '✕');
  x.setAttribute('aria-label', 'Закрыть'); x.onclick = () => { closed = true; box.remove(); }; top.append(el('b', 'color:#C8F53C', 'Hisob'), x); inside.replaceChildren(top);
  for (const [l, v] of rows) { const d = el('div', 'display:flex;justify-content:space-between;gap:12px;padding:3px 0'); d.append(el('span', 'color:#9A9AA4', l), el('b', '', v)); inside.append(d); }
  if (note) inside.append(el('div', 'color:#9A9AA4;font-size:13px;padding-top:4px', note));
  if (acts.length) { const d = el('div', 'display:flex;gap:8px;margin-top:10px'); d.append(...acts); inside.append(d); }
}
const BTN = 'all:unset;cursor:pointer;flex:1;text-align:center;padding:8px 0;border-radius:999px;font-weight:600;font-size:13px;';
const more = to => { const a = el('a', BTN + 'background:#28282D;color:#F5F5F7', 'В Hisob'); a.href = 'http://localhost:8787/app.html#market/' + to; a.target = '_blank'; a.rel = 'noopener'; return a; };
function follow(id, on) {
  const b = el('button', BTN + 'background:#C8F53C;color:#0B0B0D', on ? 'Следим' : 'Следить');
  b.onclick = async () => { const q = await ask('/market/follow', { kind: 'product', id }); b.textContent = q && q.ok ? 'Следим' : 'Не вышло'; }; return b;
}

// ---------------- what the page holds goes to Hisob ----------------
const KINDS = ['list', 'product', 'shop', 'tree']; let tree = null, wantTree = false;
async function take(d) {
  const at = location.href, r = await ask('/market/take', d); if (!r) return;
  if (at !== location.href) return;
  if (!r.ok) return panel([], [], (r.d && r.d.error) || 'Запустите Hisob на компьютере');
  if (d.kind === 'product') {
    const g = r.d.product, rows = [['Продаж за неделю', g.u === null ? '—' : n0(g.u)], ['Выручка за неделю', g.r === null ? '—' : short(g.r) + ' сум'], ['Остаток', n0(g.stock) + ' шт']];
    if (g.u >= 1) rows.push(['Хватит на', g.stock < g.u / 7 ? 'меньше дня' : n0(g.stock / g.u * 7) + ' дн.']); if (g.sorders) rows.push(['Заказов у магазина', n0(g.sorders)]);
    panel(rows, [follow(g.pid, r.d.watch), more('p' + g.pid)], g.u === null ? 'Откройте страницу на русском: счётчик продаж читается там.' : 'Сохранено'); known.delete(g.pid);
  } else if (d.kind === 'list') {
    const rows = [['Сохранено товаров', n0(r.d.saved)]]; if (r.d.seen !== null && r.d.total) rows.push(['Собрано в категории', `${n0(r.d.seen)} из ${n0(r.d.total)}`]);
    panel(rows, d.cat && r.d.total ? [more('c' + d.cat)] : d.shop ? [more('s' + d.shop)] : [], 'Продажи видны на странице товара');
    if (r.d.tree) { wantTree = true; sendTree(); }
  }
}
function sendTree() { if (wantTree && tree) { wantTree = false; const t = tree; tree = null; take(t); } }
window.addEventListener('message', e => {
  if (e.source !== window || e.origin !== location.origin || !e.data || e.data.hisob !== 'page' || !e.data.d || !KINDS.includes(e.data.d.kind)) return;
  if (e.data.d.kind === 'tree') { tree = e.data.d; sendTree(); } else take(e.data.d);
});

// the search is another application of Uzum: its cards are read as they are drawn
let told = '';
function search() {
  if (!/^\/(ru\/|uz\/)?search\/?$/.test(location.pathname)) return;
  const query = (new URLSearchParams(location.search).get('query') || '').trim(), t = (a, k) => { const x = a.querySelector(`[data-test-id="product-card__${k}"]`); return x ? x.textContent.trim() : ''; }, digits = s => (/\d/.test(s) ? Number(s.replace(/\D/g, '')) : null);
  const list = [...document.querySelectorAll('a.product-card')], first = /product-card-page(\d+)-/.exec(list[0] ? list[0].className : ''), whole = first && first[1] === '1', goods = [], had = new Set();
  list.forEach((a, i) => {
    const id = idOf(a.getAttribute('href')), marks = a.querySelectorAll('[data-test-id="product-card__rating"]'); if (!id || had.has(id)) return; had.add(id);
    goods.push({ id, title: t(a, 'title'), price: digits(t(a, 'actual-price')), full: digits(t(a, 'old-price')), rating: marks[1] ? parseFloat(marks[0].textContent.replace(',', '.')) || null : null, reviews: marks.length ? digits(marks[marks.length - 1].textContent) : 0,
      photo: (/images\.uzum\.uz\/([\w-]+)\//.exec((a.querySelector('img') || {}).src || '') || [])[1] || '', place: whole ? i + 1 : null });
  });
  const ready = goods.filter(g => g.title && g.price), mark = query + ready.map(g => g.id).join(); if (!query || !ready.length || mark === told) return; told = mark;
  const h = document.querySelector('h1'), n = h && /(\d[\d\s]*)товар/.exec(h.textContent);
  // Uzum adds cards while the page is scrolled: only the new ones and their places matter, 500 at most
  take({ kind: 'list', query, total: n ? digits(n[1]) : null, goods: ready.slice(-500) });
}

let timer = 0, pause = 0;
const go = () => { clearTimeout(timer); timer = setTimeout(async () => { search(); if (Date.now() < pause) return; const r = await cards(); if (r === false) pause = Date.now() + 60e3; else if (r) cards(); }, 600); };
new MutationObserver(l => { if (l.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && !n.classList.contains('hisob-line')))) go(); }).observe(document.body, { childList: true, subtree: true });
setInterval(() => { if (location.href !== here) { if (here && box) box.remove(); here = location.href; go(); } }, 700);
go();
