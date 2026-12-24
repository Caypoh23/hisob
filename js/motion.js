// Motion. render() redraws the page by innerHTML, so before() remembers where things stood and after() plays the difference:
// the chosen tile slides to its new place, digits that changed roll over, columns go from the old height to the new one.
// Nothing moves by itself: every movement answers a click, a new page or a number that has really changed.
// With «reduce motion» in the system settings everything changes at once.
const has = (...a) => typeof CSS !== 'undefined' && CSS.supports && CSS.supports(...a);
export const still = () => typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate;
export const SPRING = has('transition-timing-function', 'linear(0, 1)')
  ? 'linear(0, 0.045, 0.148, 0.277, 0.409, 0.532, 0.641, 0.731, 0.805, 0.863, 0.907, 0.94, 0.963, 0.979, 0.99, 0.997, 1.002, 1.004, 1.005, 1.005, 1.005, 1.004, 1.003, 1.003, 1.002, 1.002, 1.001, 1.001, 1)'
  : 'cubic-bezier(0.22, 0.9, 0.24, 1)';

// ---------------- marks of the chosen item ----------------
// [group, the chosen item in it, the pseudo-element that marks it, only sideways]
const MARKS = [['.rail nav', '.ritem[aria-current="page"]', '::before'], ['.main .seg', 'button[aria-pressed="true"]', '::before'], ['.tabs', 'a[aria-current]', '::after', 1], ['.hero > .kpis', '.kpi[aria-selected="true"]', '::after', 1]];
const markKey = (sel, g, i) => sel + '|' + (g.getAttribute('aria-label') || i);
const place = el => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
function marks(root) {
  const out = new Map();
  for (const [sel, item, pseudo, side] of MARKS) root.querySelectorAll(sel).forEach((g, i) => { const el = g.querySelector(item); if (el && el.offsetWidth) out.set(markKey(sel, g, i), { el, pseudo, side, ...place(el) }); });
  return out;
}
function slide(was, now) {
  for (const [k, n] of now) {
    const o = was.get(k); if (!o) continue;
    const dx = o.x - n.x, dy = o.y - n.y; if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
    if (n.side && Math.abs(dy) > 2) continue; // the row wrapped: a line that flies up is noise
    const from = { transform: `translate(${dx}px, ${n.side ? 0 : dy}px)` }, to = { transform: 'none' };
    if (Math.abs(o.w - n.w) > 1) { from.width = o.w + 'px'; to.width = n.w + 'px'; }
    try { n.el.animate([from, to], { duration: 420, easing: SPRING, pseudoElement: n.pseudo }); } catch { /* an old browser: the mark just jumps */ }
  }
}

// ---------------- numbers ----------------
const numOf = s => Number(String(s).replace(/[−–]/g, '-').replace(/[^\d,.-]/g, '').replace(',', '.')) || 0;
// Digits stand under digits, counted from the right; only those that changed roll — up when the number grew, down when it fell.
export function roll(el, was) {
  const now = el.textContent; if (was === now || !el.offsetWidth || now.length > 22) return;
  const a = [...was], b = [...now], up = numOf(now) >= numOf(was) ? 1 : -1;
  el.textContent = '';
  b.forEach((c, i) => {
    const o = a[a.length - (b.length - i)];
    if (o === c || !/\d/.test(c)) { el.append(c); return; }
    const box = document.createElement('span'), nw = document.createElement('span'); box.style.cssText = 'display:inline-block;position:relative'; nw.style.display = 'inline-block'; nw.textContent = c; box.append(nw);
    const opt = { duration: 460, delay: Math.min(i, 9) * 16, easing: SPRING, fill: 'backwards' };
    nw.animate([{ transform: `translateY(${up * 0.62}em)`, opacity: 0, filter: 'blur(2px)' }, { transform: 'none', opacity: 1, filter: 'blur(0)' }], opt);
    if (o !== undefined && /\d/.test(o)) {
      const od = document.createElement('span'); od.textContent = o; od.setAttribute('aria-hidden', 'true'); od.style.cssText = 'position:absolute;left:0;top:0;opacity:0'; box.append(od);
      od.animate([{ transform: 'none', opacity: 1, filter: 'blur(0)' }, { transform: `translateY(${up * -0.62}em)`, opacity: 0, filter: 'blur(2px)' }], { ...opt, duration: 300 });
    }
    el.append(box);
  });
  setTimeout(() => { if (el.isConnected) el.textContent = now; }, 660);
}
const numbers = root => new Map([...root.querySelectorAll('[data-n]')].map(el => [el.dataset.n, el.textContent]));

// ---------------- columns of a chart ----------------
const pct = s => { const m = /([\d.]+)%/.exec(s || ''); return m ? Number(m[1]) : 0; };
const chartOf = ch => { const z = pct((ch.querySelector('.zero') || { style: {} }).style.bottom); return { z, bars: [...ch.querySelectorAll('.c')].map(c => { const i = c.querySelector('i'); return i ? { i, h: pct(i.style.height), neg: i.classList.contains('neg') } : { i: null, h: 0, neg: false }; }) }; };
const topOf = (z, b) => (b.neg ? 100 - z : 100 - z - b.h);
function columns(ch, was) {
  const n = chartOf(ch), same = was && was.bars.length === n.bars.length;
  if (same && was.bars.every((o, k) => Math.abs(o.h - n.bars[k].h) < 0.05 && o.neg === n.bars[k].neg) && Math.abs(was.z - n.z) < 0.05) return;
  const step = Math.min(12, 180 / n.bars.length);
  n.bars.forEach((b, k) => {
    if (!b.i) return;
    const o = same ? was.bars[k] : { h: 0, neg: b.neg }, z = same ? was.z : n.z, opt = { duration: same ? 460 : 520, delay: same ? 0 : k * step, easing: SPRING, fill: 'backwards' };
    b.i.animate([{ top: topOf(z, o) + '%', height: o.h + '%', bottom: 'auto' }, { top: topOf(n.z, b) + '%', height: `max(2px, ${b.h}%)`, bottom: 'auto' }], opt);
    // the bead drops on the best day when its column has grown
    if (b.i.classList.contains('peak')) try { b.i.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, delay: opt.delay + (same ? 120 : 300), easing: SPRING, fill: 'backwards', pseudoElement: '::after' }); } catch { /* no bead's fall */ }
  });
}

// ---------------- rows of a table ----------------
// Rows that stay go to their new places, new ones light up. Only what is on the screen moves.
const rowKey = r => { const a = r.querySelector('a[href]'); return a ? a.getAttribute('href') : r.textContent.slice(0, 60); };
export const rowsAt = table => { const m = new Map(); if (table && !still()) for (const r of table.tBodies[0].rows) { const b = r.getBoundingClientRect(); if (b.bottom > -200 && b.top < innerHeight + 200) m.set(rowKey(r), b.top); } return m; };
export function moveRows(table, was) {
  if (!table || !was || !was.size || still()) return;
  let n = 0;
  for (const r of table.tBodies[0].rows) {
    const b = r.getBoundingClientRect(); if (b.top > innerHeight + 40 || b.bottom < -40) continue;
    if (++n > 60) break;
    const o = was.get(rowKey(r)), d = o === undefined ? null : o - b.top;
    if (d === null) r.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    else if (Math.abs(d) > 1) r.animate([{ transform: `translateY(${Math.max(-900, Math.min(900, d))}px)` }, { transform: 'none' }], { duration: 420, easing: SPRING });
  }
}

// ---------------- the page ----------------
let last = null; // the address and the kind of the last drawing
export function before(root, page) {
  if (still() || !root.firstElementChild) return null;
  const t = root.querySelector('table[data-state]');
  return { page: last, skel: !!root.querySelector('.skel'), marks: marks(root), nums: numbers(root), charts: [...root.querySelectorAll('.main .chart')].map(chartOf), rows: t ? [t.dataset.state, rowsAt(t)] : null };
}
export function after(root, was, page, quiet = false) {
  const from = last; last = page;
  if (!was || still()) return;
  const same = from === page && !was.skel, box = root.querySelector('.main > .page');
  slide(was.marks, marks(root));
  if (!same && box && !root.querySelector('.skel')) { box.classList.add('turn'); setTimeout(() => box.classList.remove('turn'), 260); }
  root.querySelectorAll('.main .chart').forEach((ch, i) => { if (same || !quiet) columns(ch, same ? was.charts[i] : null); });
  if (!same) return;
  root.querySelectorAll('[data-n]').forEach(el => { const o = was.nums.get(el.dataset.n); if (o !== undefined) roll(el, o); });
  if (was.rows) { const t = root.querySelector('table[data-state]'); if (t && t.dataset.state === was.rows[0]) moveRows(t, was.rows[1]); }
}
// The whole screen dissolves into another look (the theme).
export function dissolve(fn) { if (!still() && document.startViewTransition) document.startViewTransition(fn); else fn(); }

// ---------------- dialogs leave the way they came ----------------
// A dialog closes at once, so the code after it does not wait; its picture fades out over the page.
const left = new WeakSet();
function ghost(d) {
  if (still() || !d.open || left.has(d)) return;
  left.add(d); setTimeout(() => left.delete(d), 80);
  const r = d.getBoundingClientRect(), cs = getComputedStyle(d), g = document.createElement('div'), dim = document.createElement('div');
  g.className = (d.className ? d.className + ' ' : '') + 'dlg-ghost'; g.setAttribute('aria-hidden', 'true'); g.inert = true; g.innerHTML = d.innerHTML;
  const f = d.querySelectorAll('input, textarea, select'); g.querySelectorAll('input, textarea, select').forEach((x, i) => { if (f[i] && x.type !== 'file') { x.value = f[i].value; x.checked = f[i].checked; } });
  g.querySelectorAll('[id], [name], [data-act]').forEach(x => { x.removeAttribute('id'); x.removeAttribute('name'); x.removeAttribute('data-act'); });
  for (const p of ['background', 'border', 'borderRadius', 'padding', 'boxShadow', 'color', 'display', 'flexDirection']) g.style[p] = cs[p];
  Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', maxHeight: 'none', maxWidth: 'none', right: 'auto', bottom: 'auto', margin: 0, animation: 'none' });
  dim.className = 'dlg-ghost'; Object.assign(dim.style, { inset: 0, background: 'var(--dim)', zIndex: 89 }); if (d.classList.contains('cmdk')) dim.style.opacity = 0.55;
  document.body.append(dim, g);
  const sheet = innerWidth <= 640 && !d.classList.contains('cmdk');
  g.animate([{ opacity: 1, transform: 'none' }, sheet ? { opacity: 1, transform: 'translateY(100%)' } : { opacity: 0, transform: 'scale(0.965)' }], { duration: sheet ? 240 : 150, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  dim.animate([{}, { opacity: 0 }], { duration: sheet ? 240 : 170, fill: 'forwards' }).finished.finally(() => { g.remove(); dim.remove(); });
}
if (typeof HTMLDialogElement !== 'undefined') {
  const close = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.close = function (...a) { ghost(this); return close.apply(this, a); };
  document.addEventListener('cancel', e => { if (e.target instanceof HTMLDialogElement) ghost(e.target); }, true);
  document.addEventListener('submit', e => { const d = e.target.closest && e.target.closest('dialog'); if (d && e.target.method === 'dialog' && !e.defaultPrevented) ghost(d); });
}
// A thing that is about to leave: plays the way out, then goes.
export function leave(el, frames, ms = 160) {
  if (!el) return; if (still() || !el.isConnected) { el.remove(); return; }
  el.style.pointerEvents = 'none'; el.animate(frames, { duration: ms, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }).finished.finally(() => el.remove());
}
// Where a window should grow from: the middle of what was pressed, in the window's own coordinates.
export function originFrom(el, by) { if (!el || !by) return; const r = by.getBoundingClientRect(), x = r.left + r.width / 2 - el.offsetLeft, y = r.top + r.height / 2 - el.offsetTop; el.style.setProperty('--ox', x + 'px'); el.style.setProperty('--oy', y + 'px'); }
