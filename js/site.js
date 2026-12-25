// The site: the example window — a small shop drawn with the cabinet's own styles (js/example.js) and moved by js/motion.js as in
// the cabinet. The 3D abacus of the first screens is js/stage.js, the rows that can be tried — js/demos.js.
import { ico, mark, orb, esc } from './ui.js?v=71';
import { VIEWS, PAGES, DATED, range, date } from './example.js?v=71';
import { stage, kindAt } from './stage.js?v=71';
import { demos } from './demos.js?v=71';
import { pulls } from './pull.js?v=71';
import * as M from './motion.js?v=71';

// The window: the cabinet's menu, header and page.
export function windowHtml(t, s) {
  const dated = DATED.includes(s.page), seg = ['d7', 'd30', 'mtd'];
  const sub = dated ? `${date(t, s.now, range(s.range, s.now).length - 1)} — ${date(t, s.now, 0)} · ${t.example}` : t.example;
  return `<div class="app"><aside class="rail"><div class="shopbtn one"><span class="thumb">${t.shopS}</span><b class="lbl ellipsis">${t.shop}</b></div><nav aria-label="${t.sections}">${PAGES.map(([k, i, g]) => `<button type="button" class="ritem${g ? ' g' : ''}" data-w="page" data-v="${k}" ${k === s.page ? 'aria-current="page"' : ''}><span class="ri">${ico(i, 20)}</span><span class="lbl">${t[k]}</span><span class="lbl-s">${t[k + 'S'] || t[k]}</span>${k === 'orders' ? '<span class="badge">3</span>' : ''}</button>`).join('')}</nav></aside>
<div class="main"><div class="page"><div class="phead"><div class="ptitle"><h2 class="wh1">${t[s.page]}</h2><span class="sub">${sub}</span></div>${dated ? `<div class="pright"><div class="seg" role="group" aria-label="${t.period}">${seg.map(k => `<button type="button" data-w="range" data-v="${k}" aria-pressed="${k === s.range}">${t[k]}</button>`).join('')}</div></div>` : ''}</div>${VIEWS[s.page](t, s)}</div></div></div>`;
}
export const START = { page: 'home', range: 'd30', metric: 'net' };

// The flat abacus of a hundred beads: for a page without scripts and a browser without WebGL2. The costs stand on the right,
// the seller's beads on the left, as on the 3D one (js/abacus.js).
export function abacus(label) {
  return `<div class="abacus" id="abacus" role="img" aria-label="${esc(label)}">${Array.from({ length: 10 }, (_, r) => `<span class="rod">${Array.from({ length: 10 }, (_, c) => `<i class="${kindAt(r * 10 + c, 29, 40, 6)}" style="--c:${c}"></i>`).join('')}</span>`).join('')}</div>`;
}
export const signs = { mark, orb, ico };

// ---------------- in the browser ----------------
function start() {
  const d = document.documentElement, t = JSON.parse(document.getElementById('texts').textContent), win = document.getElementById('win'), s = { ...START, now: Date.now() };
  // the header fits the screen also when a phone is set to large letters
  const row = document.querySelector('.top .sheet'), snug = () => { row.classList.remove('snug'); const last = row.lastElementChild; if (last.getBoundingClientRect().right > row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight) + 1) row.classList.add('snug'); }; snug(); addEventListener('resize', snug);
  const onScroll = () => d.classList.toggle('stuck', scrollY > 8); addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const draw = () => {
    const fe = document.activeElement, k = fe && win.contains(fe) && fe.dataset.w ? `[data-w="${fe.dataset.w}"][data-v="${fe.dataset.v}"]` : '';
    const was = M.before(win, s.page), rail = win.querySelector('.rail'), x = rail.scrollLeft, high = win.offsetHeight;
    win.innerHTML = windowHtml(t, s); M.after(win, was, s.page); fit(x);
    // on a phone the window takes the height of its page: it grows or shrinks to it
    if (win.offsetHeight !== high && !M.still()) win.animate([{ height: high + 'px' }, { height: win.offsetHeight + 'px' }], { duration: 340, easing: 'cubic-bezier(.32,.72,0,1)' });
    if (k) { const n = win.querySelector(k); if (n) n.focus({ preventScroll: true }); }
  };
  // on a narrow screen the menu is a row that scrolls sideways: it keeps its place, and the chosen word comes to the middle
  const fit = x => { const r = win.querySelector('.rail'), on = r.querySelector('[aria-current="page"]'); if (r.scrollWidth <= r.clientWidth) return; r.scrollLeft = x; const a = on.getBoundingClientRect(), b = r.getBoundingClientRect(); r.scrollBy({ left: a.left + a.width / 2 - b.left - b.width / 2, behavior: M.still() ? 'auto' : 'smooth' }); };
  win.innerHTML = windowHtml(t, s); M.after(win, null, s.page); // today's dates in place of those of the build
  win.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b) return; const { w, v } = b.dataset; if (s[w] === v) return; s[w] = v; draw(); });
  // the columns answer the pointer, as in the cabinet
  document.addEventListener('pointerover', e => {
    const c = e.target.closest && e.target.closest('.chart .c'), wrap = c && c.closest('.chartwrap');
    document.querySelectorAll('.chartwrap').forEach(w => { if (w !== wrap) { w.querySelector('.ctip').hidden = true; w.querySelectorAll('.c.on').forEach(x => x.classList.remove('on')); } });
    if (!c) return; const tip = wrap.querySelector('.ctip'), [a, b, r] = c.dataset.tip.split('|');
    tip.innerHTML = `<b>${esc(a)}</b><span>${esc(b)}</span><span class="muted">${esc(r)}</span>`; tip.hidden = false;
    const wr = wrap.getBoundingClientRect(), cr = c.getBoundingClientRect(), half = tip.offsetWidth / 2;
    tip.style.left = Math.min(Math.max(cr.left + cr.width / 2 - wr.left, half), wr.width - half) + 'px'; wrap.querySelectorAll('.c.on').forEach(x => x.classList.remove('on')); c.classList.add('on');
  });
  stage(t); demos(t); pulls(); document.addEventListener('touchstart', () => { }, { passive: true }); // without a listener an iPhone does not show that a button is pressed
}
if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById && document.getElementById('win')) start();
