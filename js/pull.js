// The sliders under a finger. The browsers' own are made for a mouse: on Android a finger that scrolls the page over a rod moves
// its bead, on an iPhone the bead goes only when the finger hits it exactly. Here scrolling changes nothing, the bead follows a
// finger that goes along the rod, wherever it began, and comes to a place that is tapped. Keys, a mouse and screen readers keep
// the browser's slider: only where there is a touch screen does the input let the hand through to its groove (site.css).
import { still } from './motion.js?v=70';

const part = r => (r.value - r.min) / (r.max - r.min);
const put = (r, f) => { const a = Number(r.min), b = Number(r.max), s = Number(r.step) || 1, v = Math.min(b, Math.max(a, a + Math.round((b - a) * f / s) * s)); if (v !== Number(r.value)) { r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); } };

export function pulls() {
  let g = null, run = 0, led = false; // the hand on a rod; a bead on its way to the tapped place; the last touch led a bead
  const at = x => (x - g.left) / g.long, rod = box => { const r = box.querySelector('input'), b = r.getBoundingClientRect(), bead = parseFloat(getComputedStyle(r).getPropertyValue('--bw')) || 20; return [r, b.left + bead / 2, b.width - bead]; }; // the way of the bead's middle
  const begin = () => { g.on = true; g.box.classList.add('held'); const f = document.activeElement; if (f && f !== g.r && f.matches('input')) f.blur(); try { g.box.setPointerCapture(g.id); } catch { /* the pointer has gone */ } };
  const glide = (r, to) => { const from = part(r), way = Math.min(1, Math.max(0, to)) - from; if (still()) { put(r, from + way); return; } const t0 = performance.now(), step = now => { const f = Math.min(1, Math.max(0, now - t0) / 280); put(r, from + way * (1 - (1 - f) ** 3)); run = f < 1 ? requestAnimationFrame(step) : 0; }; run = requestAnimationFrame(step); };
  document.addEventListener('pointerdown', e => {
    const box = e.target.closest && e.target.closest('.groove'); if (!box || e.target !== box || g || e.button) return;
    cancelAnimationFrame(run); run = 0; led = false; const [r, left, long] = rod(box); g = { r, box, left, long, id: e.pointerId, x: e.clientX, y: e.clientY, last: e.clientX, was: part(r), on: false };
    g.off = g.left + g.was * g.long - e.clientX; g.far = Math.abs(g.off) > 30; // how far the bead is from the finger
    if (e.pointerType === 'mouse') { e.preventDefault(); begin(); r.focus({ preventScroll: true }); if (g.far) { g.off = 0; put(r, at(e.clientX)); } }
  });
  document.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return; const dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y); g.last = e.clientX;
    if (!g.on) { if (dx < 5 || dx < dy) return; begin(); }
    if (g.far) g.off *= 0.72; put(g.r, at(e.clientX + g.off)); // a bead that was far off catches up with the finger
  });
  const end = e => {
    if (!g || e.pointerId !== g.id) return; const { r, box, on, was, x, last } = g; box.classList.remove('held'); led = on; g = null;
    if (e.type === 'pointercancel' && on && Math.abs(last - x) < 24) put(r, was); // the page has begun to scroll: nothing was meant
  };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  // a tap. A click, not a lifted finger: a finger that stops the running page is not a tap
  document.addEventListener('click', e => { const box = e.target.closest && e.target.closest('.groove'); if (!box || e.target !== box || led) return; const [r, left, long] = rod(box); glide(r, (e.clientX - left) / long); });
  // Safari would scroll the page when a finger that leads a bead goes a little up or down
  for (const el of document.querySelectorAll('.pulls')) el.addEventListener('touchmove', e => { if (g && g.on && e.cancelable) e.preventDefault(); }, { passive: false });
}
