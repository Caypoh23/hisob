// The first screens of the site: the 3D abacus follows the reading — it turns and moves its beads as the page scrolls — and
// then counts the reader's own product. Where there is no WebGL2 the flat abacus of the page does the same.
import { abacus } from './abacus.js?v=71';
import { quote, money } from './calc.js?v=71';
import { fs, fp } from './ui.js?v=71';
import { still } from './motion.js?v=71';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
// what others have taken at each part of the story — Uzum, the purchase, ads and storage — and the side it is seen from
export const STORY = [[29, 40, 6], [0, 0, 0], [29, 0, 0], [29, 40, 0], [29, 40, 6]]; // the first screen, the revenue, then three parts
const SIDES = [[-0.38, 0.24], [-0.12, 0.17], [0.10, 0.18], [0.20, 0.20], [0.06, 0.20], [-0.22, 0.18]], OWN = SIDES.length - 1;
// between two parts: beads come one by one; back to the whole revenue they return as they left, the last ones first
const between = (a, b, k) => { if (b.some(x => x)) return a.map((x, i) => Math.round(lerp(x, b[i], k))); const left = Math.round((a[0] + a[1] + a[2]) * (1 - k)), u = Math.min(a[0], left), p = Math.min(a[1], left - u); return [u, p, left - u - p]; };
// whose is the bead i: from the top rod down the costs stand on the right, the seller's beads stay on the left
export function kindAt(i, u, p, e) { const r = Math.floor(i / 10), c = i % 10, gone = clamp(u + p + e - r * 10, 0, 10), j = r * 10 + 9 - c; return c < 10 - gone ? 'y' : j < u ? 'u' : j < u + p ? 'p' : 'e'; }

// ---------------- one's own product ----------------
// the product the count starts with (the charger of the example), the end of each slider and how its scale is bent: more room for small sums
export const FIRST = { price: 129000, purchase: 64000, commission: 20, logistics: 5000, other: 3000 };
const SCALE = { price: [1e6, 2.4], purchase: [7e5, 2.4], commission: [40, 1], logistics: [6e4, 1.8], other: [2e5, 2.4] };
const nice = v => { const s = v < 1e4 ? 100 : v < 5e4 ? 500 : v < 2e5 ? 1000 : 5000; return Math.round(v / s) * s; };
export const posOf = (k, v) => Math.round(clamp((v || 0) / SCALE[k][0]) ** (1 / SCALE[k][1]) * 1000);
const valueAt = (k, x) => { const [end, bend] = SCALE[k], v = end * (x / 1000) ** bend; return k === 'commission' ? Math.round(v * 2) / 2 : Math.max(k === 'price' ? 1000 : 0, nice(v)); };
// A hundred beads are the price. A loss is as many red beads as the seller adds to every hundred sum; the costs share the rest.
export function beadsOf(v) {
  const q = quote(v), costs = [q.commission + v.logistics, v.purchase, v.other], all = costs.reduce((a, b) => a + b, 0) || 1, loss = q.unit < 0;
  const mine = clamp(Math.round(Math.abs(q.margin)), q.unit ? 1 : 0, loss ? 70 : 100), raw = costs.map(c => c / all * (100 - mine)), n = raw.map(Math.floor);
  for (let k = 100 - mine - n[0] - n[1] - n[2]; k > 0; k--) { let j = 0; raw.forEach((x, i) => { if (x - n[i] > raw[j] - n[j]) j = i; }); n[j]++; }
  return { u: n[0], p: n[1], e: n[2], loss, q, costs };
}

// ---------------- in the browser ----------------
export function stage(t) {
  const root = document.getElementById('stage'), scene = root.querySelector('.scene'), canvas = scene.querySelector('canvas'), plain = scene.querySelector('.abacus'), tags = Object.fromEntries([...scene.querySelectorAll('[data-k]')].map(x => [x.dataset.k, x]));
  const acts = [...root.querySelectorAll('[data-act]')], heads = acts.map(a => a.querySelector('h1, h2')), form = root.querySelector('form'), out = root.querySelector('.sumup'), hint = scene.querySelector('.hint'), quiet = still(), head = document.querySelector('.top');
  const own = { ...FIRST }; let mine = beadsOf(own), s = 0, A = null, keys = [], marks = [], live = { y: 100, u: 0, p: 0, e: 0 }, shown = '', intro = 0, wide = true, long = true, half = {}, touched = false, ready = false;

  // ---- the flat abacus
  const flat = { x: [...plain.querySelectorAll('i')], set({ u, p, e, loss }) { live = { u, p, e, y: 100 - u - p - e }; this.x.forEach((b, i) => { const k = kindAt(i, u, p, e); b.className = k === 'y' && loss ? 'r' : k; }); label(); } };
  try { A = abacus(canvas, { dark: document.documentElement.dataset.theme === 'dark', still: quiet, fine: matchMedia('(pointer: fine)').matches, soft: !!window.hisobSoft3d, onMove: n => { live = n; }, onDraw: label }); } catch (err) { console.warn('no 3D: ' + err.message); }
  const toFlat = () => { A = null; root.dataset.flat = '1'; place(); }; if (!A) root.dataset.flat = '1'; else canvas.addEventListener('gone', toFlat);

  const measure = () => { for (const k in tags) half[k] = tags[k].offsetHeight / 2; };
  // how much place the widest word needs: phones are often set to large letters
  const ruler = document.createElement('li'); ruler.className = 'off'; ruler.append(document.createElement('span')); tags.e.parentElement.append(ruler);
  const widest = () => Math.max(...(long ? [t.tE, t.tX] : [t.tEs, t.tXs]).map(x => { ruler.firstChild.textContent = x; return ruler.offsetWidth; }));
  // ---- the words beside the beads: how many and whose
  function label() {
    const sums = s > OWN - 0.5, n = sums ? { u: mine.costs[0], p: mine.costs[1], e: mine.costs[2], y: mine.q.unit } : live, y = sums || live.e ? t.tY : live.y === 100 ? t.tR : t.tL;
    const box = A ? null : plain.getBoundingClientRect(), own_ = A ? null : scene.getBoundingClientRect(), put = row => (A ? A.beside(A.rowY(row - 0.5), wide ? 16 : 9) : [box.right - own_.left + 14, box.top - own_.top + box.height * (0.035 + 0.093 * row)]);
    const list = [['u', live.u / 20], ['p', (live.u + live.p / 2) / 10], ['e', (live.u + live.p + live.e / 2) / 10], ['y', 10 - live.y / 20]].map(([k, row]) => ({ k, on: k === 'y' ? (sums ? true : live.y > 0) : live[k] > 0, at: put(clamp(row, 0.4, 9.6)) })), on = list.filter(x => x.on);
    const room = i => half[on[i].k] + half[on[i - 1].k] + 6; // words never lie on one another
    for (let i = 1; i < on.length; i++) on[i].at[1] = Math.max(on[i].at[1], on[i - 1].at[1] + room(i)); for (let i = on.length - 1, m = put(9.9)[1]; i >= 0; m = on[i].at[1] - (i ? room(i) : 0), i--) on[i].at[1] = Math.min(on[i].at[1], m);
    for (const { k, on: v, at } of list) { const el = tags[k], text = sums ? (k === 'y' && n.y > 0 ? '+' : '') + fs(n[k]) : String(n[k]); el.classList.toggle('off', !v); el.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translateY(-50%)`; if (v && el.firstChild.textContent !== text) el.firstChild.textContent = text; }
    hint.classList.toggle('off', touched || !ready || s > 0.4); tags.y.classList.toggle('apr', sums && mine.loss); const words = y + sums + long; if (words !== shown) { shown = words; tags.y.lastChild.textContent = y; tags.e.lastChild.textContent = sums ? (long ? t.tX : t.tXs) : long ? t.tE : t.tEs; scene.classList.toggle('sums', sums); measure(); label(); }
  }

  // ---- the place of the abacus: beside the text on a wide screen, over it on a phone
  function fit() {
    const b = scene.getBoundingClientRect(); if (!b.width || !b.height) return; wide = getComputedStyle(scene).getPropertyValue('--wide').trim() === '1'; mark();
    const lying = wide && b.height < 521; long = b.width > 560 && !lying; measure(); // lying: a phone on its side
    const text = heads[0].parentElement.getBoundingClientRect(), word = Math.ceil(widest()) + (wide ? 16 : 9), x = wide ? Math.max(24, text.right - b.left + (lying ? 18 : 36)) : 18, top = !wide ? 18 : lying ? head.offsetHeight + 12 : 100, low = !wide ? 34 : lying ? 28 : 76;
    if (A) { A.size(b.width, b.height, devicePixelRatio || 1); const box = { x, y: top, w: b.width - x - word - (wide && !lying ? 20 : 8), h: b.height - top - low }, cap = Math.min(...SIDES.map(k => A.fit(box, ...k).zoom)); keys = SIDES.map(k => A.fit(box, ...k, cap)); look(!intro); } else label();
  }
  const look = now => { if (!A || !keys.length) return; const k = quiet ? Math.round(s) : s, i = Math.min(OWN - 1, Math.floor(k)), f = k - i, a = quiet ? keys[0] : keys[i], b = quiet ? keys[0] : keys[i + 1]; A.pose(Object.fromEntries(Object.keys(a).map(n => [n, lerp(a[n], b[n], f * f * (3 - 2 * f))])), now || quiet); };

  // ---- how far the story has been read: 0 — the first screen, 1 — it is leaving and the whole revenue is back, 2–4 — Uzum, the
  // purchase, ads and storage have taken theirs, 5 — one's own product. Each part begins and ends at its place of the page
  function mark() {
    const low = innerHeight, top = head.offsetHeight + (wide ? 0 : scene.offsetHeight), room = Math.max(120, low - top); marks = [];
    acts.forEach((a, i) => {
      if (!i) return; const y = (wide ? heads[i] : a).getBoundingClientRect().top + scrollY, at = part => y - (low - part * room - (wide ? 40 : 0)), was = marks.at(-1);
      const from = Math.max(at(wide ? 0.10 : 0.36), was ? was.to + 10 : 190); marks.push({ from, to: Math.max(at(wide ? 0.52 : 0.78), from + 130) });
    });
  }
  function read() { const y = scrollY; let k = clamp((y - 10) / (marks[0].from - 50)); marks.forEach((m, i) => { const part = clamp((y - m.from) / (m.to - m.from)); if (part) k = i + 1 + part; }); return k; }
  function place(pace = 0.5) {
    const i = Math.min(OWN - 1, Math.floor(s)), f = s - i, a = STORY[i], b = i + 1 === OWN ? [mine.u, mine.p, mine.e] : STORY[i + 1], k = quiet ? Math.round(f) : f, [u, p, e] = between(a, b, k);
    const next = { u, p, e, loss: i + 1 === OWN && k > 0.5 && mine.loss }; if (A) A.set(next, { pace }); else flat.set(next);
  }
  function follow() { scene.classList.toggle('stuck', !wide && getComputedStyle(scene).position === 'sticky' && scene.getBoundingClientRect().top <= head.offsetHeight + 1); const k = read(); if (k === s) return; if (intro && k > 0.02) { clearTimeout(intro); intro = 0; } s = k; if (!intro) place(); look(); }
  let tick = 0; const scrolled = () => { if (!tick) tick = requestAnimationFrame(() => { tick = 0; follow(); }); };

  // ---- the reader's product: each field is a slider and a number, they follow each other
  const fields = Object.keys(FIRST).map(k => ({ k, text: form.elements['v-' + k], range: form.elements['r-' + k] })), say = v => (v.k === 'commission' ? fp(own[v.k], 1) : `${fs(own[v.k])} ${t.sum}`);
  function count() {
    const ok = own.price > 0; if (ok) mine = beadsOf(own); const { q, loss } = mine; for (const f of fields) { f.range.style.setProperty('--f', f.range.value / 1000); f.range.setAttribute('aria-valuetext', say(f)); }
    out.classList.toggle('apr', loss); out.querySelector('b').textContent = ok ? (q.unit > 0 ? '+' : '') + fs(q.unit) : '—'; out.querySelector('[data-r=what]').textContent = loss ? t.oLoss : t.oLeft; out.querySelector('[data-r=more]').textContent = ok ? `${t.margin} ${fp(q.margin, 0)}${q.even ? `. ${t.oEven} ${fs(q.even)} ${t.sum}` : ''}` : '';
    if (s > OWN - 1) place(0); if (A) A.wake(); else label();
  }
  form.addEventListener('input', e => {
    const f = fields.find(x => x.text === e.target || x.range === e.target); if (!f) return;
    if (e.target === f.range) { own[f.k] = valueAt(f.k, Number(f.range.value)); f.text.value = f.k === 'commission' ? String(own[f.k]).replace('.', ',') : fs(own[f.k]); }
    else { const n = f.k === 'commission' ? Number(f.text.value.replace(',', '.').replace(/[^\d.]/g, '')) : money(f.text.value); own[f.k] = f.k === 'commission' ? clamp(n || 0, 0, 100) : n || 0; f.range.value = posOf(f.k, own[f.k]); }
    count();
  });
  form.addEventListener('submit', e => e.preventDefault()); count();

  // ---- the keyboard of a phone takes half of the screen: while a sum is typed the abacus leaves the top, so that the field is seen
  if (matchMedia('(any-pointer: coarse)').matches) {
    const vv = window.visualViewport, field = () => { const f = document.activeElement; return f && form.contains(f) && f.type === 'text'; }, covers = () => !vv || document.documentElement.clientHeight - vv.height * vv.scale > 100, type = v => { root.classList.toggle('typing', v); follow(); }; let wait = 0;
    form.addEventListener('focusin', () => { clearTimeout(wait); if (!field()) return; type(true); wait = setTimeout(() => type(field() && covers()), 900); }); // a keyboard of its own, on a tablet, takes nothing
    form.addEventListener('focusout', () => { clearTimeout(wait); wait = setTimeout(() => type(field()), 60); }); if (vv) vv.addEventListener('resize', () => { if (field()) { clearTimeout(wait); wait = setTimeout(() => type(field() && covers()), 120); } });
  }

  // ---- the hand: a bead slides along its rod and pushes the others, a tap throws it to the other side; anywhere else the abacus turns
  if (A) {
    let g = null, x = 0, y = 0, on = '', id = 0, moved = false, hit = null; const spot = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, used = () => { touched = true; };
    // a finger first shows what it wants: up or down — the page scrolls, sideways — it takes a bead or turns the abacus («bead?», «turn?»)
    canvas.addEventListener('pointerdown', e => {
      if (e.button || on) return; const mouse = e.pointerType === 'mouse'; [x, y] = spot(e); id = e.pointerId; moved = false; hit = null; g = A.pick(x, y, mouse ? 1 : 1.7); on = (g ? 'bead' : 'turn') + (mouse ? '' : '?');
      if (mouse) { e.preventDefault(); if (g) A.grab(g); } try { canvas.setPointerCapture(id); } catch { /* the pointer has gone */ } canvas.classList.add('held');
    });
    canvas.addEventListener('pointermove', e => {
      if (!on || e.pointerId !== id) return; const [a, b] = spot(e), dx = a - x, dy = b - y;
      if (on.endsWith('?')) { if (Math.abs(dx) < 5 || Math.abs(dx) < Math.abs(dy)) return; on = on.slice(0, 4); if (on === 'bead') A.grab(g); else { x = a; y = b; return; } }
      if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; used(); } if (on === 'bead') { A.drag(a, b); return; }
      const m = Math.min(canvas.clientWidth, canvas.clientHeight); A.spin(dx / m * 2.1, dy / m * 1.5); x = a; y = b;
    });
    const off = e => {
      if (!on || e.pointerId !== id) return; if (on === 'bead') A.drop(); if (on === 'turn') A.unspin(); if (e.type === 'pointerup' && !moved) hit = g; on = ''; g = null; canvas.classList.remove('held');
    };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, off);
    canvas.addEventListener('click', () => { if (hit) { A.push(hit.i); used(); } hit = null; }); // a click, not a lifted finger: a finger that stops the running page is not a tap
    canvas.addEventListener('touchmove', e => { if ((on === 'bead' || on === 'turn') && e.cancelable) e.preventDefault(); }, { passive: false }); // Safari would begin to scroll in the middle of it
    if (!quiet && matchMedia('(hover: hover)').matches) addEventListener('pointermove', e => { if (!on && scene.getBoundingClientRect().bottom > 0) A.look(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); }, { passive: true });
    new IntersectionObserver(es => A && A.hide(!es.at(-1).isIntersecting)).observe(scene);
  }

  // ---- the start: a hundred beads of revenue, then others take theirs
  fit(); s = read(); new ResizeObserver(() => { fit(); follow(); }).observe(scene); const texts = new ResizeObserver(() => { mark(); follow(); }); acts.forEach(a => texts.observe(a)); addEventListener('scroll', scrolled, { passive: true }); addEventListener('resize', () => { fit(); scrolled(); });
  if (A && !quiet && s < 0.02) { A.set({}, { now: true }); const k = keys[0] || { yaw: -0.46, pitch: 0.3, zoom: 1, ox: 0, oy: 0 }; A.pose({ ...k, yaw: k.yaw - 0.55, pitch: k.pitch + 0.22, zoom: k.zoom * 0.93 }, true); A.pose(k); intro = setTimeout(() => { intro = 0; place(2.4); setTimeout(() => { ready = true; label(); }, 1500); }, 850); }
  else { ready = !!A; place(0); }
  root.abacus = A; root.marks = () => marks; root.dataset.ready = '1'; label();
}
