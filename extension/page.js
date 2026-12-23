// Hisob on the pages of uzum.uz: a small line under every product card and a panel on the page of a product.
// It reads only the numbers of the products in the links. Nothing is sent to Uzum.
const ask = (path, body) => new Promise(res => { try { chrome.runtime.sendMessage({ path, body }, r => res(chrome.runtime.lastError ? null : r)); } catch { res(null); } });
const n0 = v => Math.round(v).toLocaleString('ru-RU');
const short = v => (v >= 1e9 ? (v / 1e9).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млрд' : v >= 1e6 ? (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: v >= 1e7 ? 0 : 1 }) + ' млн' : v >= 1e3 ? n0(v / 1e3) + ' тыс.' : n0(v));
const sales = n => { const a = Math.round(n), b = a % 10, c = a % 100; return b === 1 && c !== 11 ? 'продажа' : b > 1 && b < 5 && (c < 12 || c > 14) ? 'продажи' : 'продаж'; };
const idOf = href => { const m = /\/product\/[^/?#]*?(\d+)(?:[/?#]|$)/.exec(href || ''); return m ? Number(m[1]) : null; };
const measured = g => g && (g.src === 'week' || g.src === 'stock');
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
    const g = known.get(id), text = [search ? `№ ${place}` : '', measured(g) ? `${n0(g.u)} ${sales(g.u)} · ${short(g.r)} сум за неделю` : '', g ? `остаток ${n0(g.stock)}` : ''].filter(Boolean).join(' · ');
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

// ---------------- the panel of a product ----------------
let shown = null, box = null, closed = false;
async function panel() {
  const id = /\/product\//.test(location.pathname) ? idOf(location.pathname) : null;
  if (id === shown) return; shown = id; if (box) { box.remove(); box = null; } if (!id || closed) return;
  const r = await ask('/market/look', { id }); if (id !== shown) return;
  box = el('div', 'position:fixed;right:16px;bottom:16px;z-index:2147483000;'); const root = box.attachShadow({ mode: 'closed' }), c = el('div', 'width:264px;padding:14px 16px;border-radius:18px;background:#151518;color:#F5F5F7;font:14px/1.45 system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.35)');
  const top = el('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px'); top.append(el('b', 'color:#C8F53C', 'Hisob')); const x = el('button', 'all:unset;cursor:pointer;color:#9A9AA4;padding:2px 6px', '✕'); x.setAttribute('aria-label', 'Закрыть'); x.onclick = () => { closed = true; box.remove(); }; top.append(x); c.append(top);
  const row = (l, v) => { const d = el('div', 'display:flex;justify-content:space-between;gap:12px;padding:3px 0'); d.append(el('span', 'color:#9A9AA4', l), el('b', '', v)); c.append(d); };
  if (!r || !r.ok) c.append(el('div', '', (r && r.d && r.d.error) || 'Запустите Hisob на компьютере'));
  else {
    const g = r.d.product;
    row('Продаж за неделю', measured(g) ? n0(g.u) : '—'); row('Выручка за неделю', measured(g) ? short(g.r) + ' сум' : '—');
    row('Остаток', n0(g.stock) + ' шт'); if (measured(g) && g.u >= 1) row('Хватит на', n0(g.stock / g.u * 7) + ' дн.'); if (g.sorders) row('Заказов у магазина', n0(g.sorders));
    const acts = el('div', 'display:flex;gap:8px;margin-top:10px'), B = 'all:unset;cursor:pointer;flex:1;text-align:center;padding:8px 0;border-radius:999px;font-weight:600;font-size:13px;';
    const f = el('button', B + 'background:#C8F53C;color:#0B0B0D', r.d.watch ? 'Следим' : 'Следить'); f.onclick = async () => { const q = await ask('/market/follow', { kind: 'product', id }); f.textContent = q && q.ok ? 'Следим' : 'Не вышло'; };
    const o = el('a', B + 'background:#28282D;color:#F5F5F7', 'Подробнее'); o.href = 'http://localhost:8787/app.html#market/p' + id; o.target = '_blank'; o.rel = 'noopener';
    acts.append(f, o); c.append(acts);
  }
  root.append(c); document.body.append(box);
}

let timer = 0, pause = 0;
const go = () => { clearTimeout(timer); timer = setTimeout(async () => { panel(); if (Date.now() < pause) return; const r = await cards(); if (r === false) pause = Date.now() + 60e3; else if (r) cards(); }, 400); };
new MutationObserver(l => { if (l.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && !n.classList.contains('hisob-line')))) go(); }).observe(document.body, { childList: true, subtree: true });
let last = ''; setInterval(() => { if (location.href !== last) { last = location.href; go(); } }, 700);
