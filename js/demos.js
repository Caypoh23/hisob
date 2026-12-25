// The rows of the site that can be tried: a price, an ad bid, a delivery, one's own price among the neighbours', questions to
// the assistant. A row is a table and a slider under it: every move counts the table anew, the slider stays under the hand.
import { fs, fp, ico, mark } from './ui.js?v=70';
import { VIEWS, SHOP, NEIGHBOURS, ORDERS, unitOf, evenOf, capOf, now0, range, total, lossText } from './example.js?v=70';
import { still, SPRING } from './motion.js?v=70';

const put = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]), at = (v, a, b) => Math.min(1, Math.max(0, (v - a) / (b - a))), TO = 285000; // the price the assistant advises for the headphones
const step = p => (p < 1e5 ? 500 : 1000);
const priceOf = (t, v) => { const g = v.goods, p = SHOP[g].price, s = step(p), even = evenOf(g); return { min: Math.floor(Math.min(p * 0.7, even * 0.96) / s) * s, max: Math.ceil(p * 1.4 / s) * s, step: s, even }; };

// each row: its sliders [the state's key, a name, a unit, limits, notches under the rod, is it a loss] and what it says in words
const TRY = {
  products: {
    hint: t => t.pickPrice, get: v => v.price[v.goods], set: (v, k, x) => { v.price[v.goods] = x; }, first: v => SHOP[v.goods].price,
    pulls(t, v) { const r = priceOf(t, v); return [{ k: 'price', name: t[v.goods], what: t.cPrice, unit: t.sum, ...r, value: v.price[v.goods], loss: unitOf(v.goods, v.price[v.goods]) < 0, notches: [[r.even, t.noLoss]] }]; },
    say(t, v) { const g = v.goods, p = v.price[g], u = unitOf(g, p); return [u, u < 0 ? put(t.pLoss, { e: fs(evenOf(g)) }) : put(t.pGain, { m: fp(u / p * 100, 0) })]; },
    back: (t, v) => (v.price[v.goods] === SHOP[v.goods].price ? '' : put(t.backTo, { v: `${fs(SHOP[v.goods].price)} ${t.sum}` })), reset: v => { v.price[v.goods] = SHOP[v.goods].price; },
  },
  ads: {
    hint: t => t.pickBid, set: (v, k, x) => { v.bid[v.ad] = x; },
    pulls: (t, v) => [{ k: 'bid', name: t[v.ad], what: t.cBid, unit: '%', min: 0, max: 30, step: 1, value: v.bid[v.ad], loss: unitOf(v.ad) < SHOP[v.ad].price * v.bid[v.ad] / 100, notches: [[capOf(v.ad), put(t.upTo, { n: capOf(v.ad) })]] }],
    say(t, v) { const b = v.bid[v.ad], u = unitOf(v.ad) - SHOP[v.ad].price * b / 100, c = capOf(v.ad); return [u, put(!b ? t.bZero : u < 0 ? t.bLoss : b > c ? t.bHigh : t.bGood, { c })]; },
    back: (t, v) => (v.bid[v.ad] === SHOP[v.ad].bid ? '' : put(t.backTo, { v: SHOP[v.ad].bid + '%' })), reset: v => { v.bid[v.ad] = SHOP[v.ad].bid; },
  },
  stock: {
    hint: t => t.pickDays, set: (v, k, x) => { v[k] = x; },
    pulls: (t, v) => [{ k: 'lead', name: t.leadL, unit: t.days, min: 1, max: 60, step: 1, value: v.lead }, { k: 'cover', name: t.coverL, unit: t.days, min: 7, max: 90, step: 1, value: v.cover }],
    say(t, v) { const all = ORDERS(v), now = all.filter(o => !o.wait); return [now.reduce((a, o) => a + o.sum, 0), now.length ? put(t.oToday, { n: now.length }) : put(t.oNone, { n: Math.min(...all.map(o => o.wait)) }), 1]; },
    back: (t, v) => (v.lead === now0().lead && v.cover === now0().cover ? '' : t.back), reset: v => { const f = now0(); v.lead = f.lead; v.cover = f.cover; },
  },
  market: {
    hint: t => t.pickMine, set: (v, k, x) => { v.mine = x; },
    pulls: (t, v) => [{ k: 'mine', name: t.gRing, what: t.mineL, unit: t.sum, min: 45000, max: 75000, step: 500, value: v.mine, notches: NEIGHBOURS.map(([n, p]) => [p, t['n' + n.at(-1)]]) }],
    say(t, v) { const under = NEIGHBOURS.filter(([, p]) => p < v.mine).map(([n]) => t[n]); return [unitOf('gRing', v.mine), t.mGain + ' ' + (under.length ? put(t.mUnder, { l: under.join(', ') }) : t.mFirst)]; },
    back: (t, v) => (v.mine === SHOP.gRing.price ? '' : put(t.backTo, { v: `${fs(SHOP.gRing.price)} ${t.sum}` })), reset: v => { v.mine = SHOP.gRing.price; },
  },
};
const shown = p => (p.unit === '%' ? `${p.value}%` : `${fs(p.value)} ${p.unit}`);
const pull = p => `<div class="pull" data-m="${p.loss ? 'r' : 'y'}" data-pull="${p.k}"><span class="who"><b>${p.name}</b>${p.what ? ` <span>${p.what.toLowerCase()}</span>` : ''}</span><b class="num" data-o>${shown(p)}</b><span class="groove"><input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}" style="--f:${at(p.value, p.min, p.max).toFixed(4)}" aria-label="${p.name}${p.what ? ', ' + p.what.toLowerCase() : ''}" aria-valuetext="${shown(p)}"></span>${p.notches ? `<span class="notches" aria-hidden="true">${p.notches.filter(([x]) => x > p.min && x < p.max).map(([x, l]) => { const f = at(x, p.min, p.max); return `<i style="--f:${f.toFixed(4)}" class="${f < 0.12 ? 'l' : f > 0.88 ? 'r' : ''}"><span>${l}</span></i>`; }).join('')}</span>` : ''}</div>`;
const told = ([n, text, plain]) => `<b class="num${n < 0 ? ' apr' : ''}">${n > 0 && !plain ? '+' : ''}${fs(n)}</b> ${text}`; // the answer: the number, then what it means
const words = (k, t, v) => { const b = TRY[k].back(t, v); return `<span>${told(TRY[k].say(t, v))}</span>${b ? `<button type="button" class="btn ghost sm" data-back>${b}</button>` : ''}`; };
const inner = html => html.replace(/^<section class="card">/, '').replace(/<\/section>$/, '');
const demo = (k, t, v = now0()) => `<section class="card" data-demo="${k}"><div data-part="table">${inner(VIEWS[k](t, null, v))}</div><div class="try"><span class="muted">${TRY[k].hint(t)}</span><div class="pulls" data-part="pulls">${TRY[k].pulls(t, v).map(pull).join('')}</div><div class="try-say" data-part="say">${words(k, t, v)}</div></div></section>`;

// ---------------- questions ----------------
const line = (l, v, bad) => `<div class="eline"><span>${l}</span><b class="num${bad ? ' apr' : ''}">${v}</b></div>`, sign = v => (v > 0 ? '+' : '') + fs(v);
function answers(t) {
  const v = now0(), now = ORDERS(v).filter(o => !o.wait), week = total(range('d7', 0)), cap = capOf('gPower'), left = b => unitOf('gPower') - SHOP.gPower.price * b / 100;
  return [
    [t.q1, lossText(t), line(t.a1now, sign(unitOf('gBuds')), 1) + line(t.a1then, sign(unitOf('gBuds', TO))), `<div class="kb"><button type="button" class="btn sm pri" data-do="yes">${t.a1btn}</button><button type="button" class="btn sm ghost" data-do="no">${t.notNow}</button></div>`],
    [t.q2, put(t.a2, { s: fs(now.reduce((a, o) => a + o.sum, 0)) }), now.map(o => line(t[o.g], `${o.qty} ${t.pcs}`)).join('')],
    [t.q3, put(t.a3, { v: fs(-left(SHOP.gPower.bid)) }), line(put(t.a3now, { n: SHOP.gPower.bid }), sign(left(SHOP.gPower.bid)), 1) + line(put(t.a3then, { n: cap }), sign(left(cap)))],
    [t.q4, t.a4, line(t.net, `${fs(week[0])} ${t.sum}`) + line(t.revenue, `${fs(week[1])} ${t.sum}`) + line(t.margin, fp(week[0] / week[1] * 100))],
  ];
}
function ask(t) {
  const list = answers(t);
  return `<section class="card wchat" data-demo="ai"><div class="talks">${list.map(([q, a, lines, more], i) => `<div class="talk${i ? '' : ' on'}" data-talk="${i}"><div class="b-out tail"><span class="b-txt">${q}</span></div><div class="ans"><div class="b-in tail"><span class="b-txt">${a}</span><div class="elines">${lines}</div></div>${more || ''}<div class="b-in tail typing-b musing" aria-hidden="true">${mark(20)}<span>${t.thinks}</span></div></div></div>`).join('')}</div>
<div class="asks" role="group" aria-label="${t.asksL}">${list.map(([q], i) => `<button type="button" class="btn sm ghost" data-q="${i}" aria-pressed="${!i}">${q}</button>`).join('')}</div></section>`;
}
export const ROWS = { products: t => demo('products', t), ads: t => demo('ads', t), stock: t => demo('stock', t), market: t => demo('market', t), ai: ask };

// ---------------- in the browser ----------------
export function demos(t) {
  const v = now0(), box = k => document.querySelector(`[data-demo="${k}"]`), part = (k, p) => box(k).querySelector(`[data-part="${p}"]`);
  // the table and the words follow every move; the slider is drawn anew only when another row is chosen
  const count = k => { const fe = document.activeElement, pick = fe && box(k).contains(fe) && fe.dataset.pick, tb = part(k, 'table'); tb.innerHTML = inner(VIEWS[k](t, null, v)); if (pick) tb.querySelector(`[data-pick="${pick}"]`).focus({ preventScroll: true }); const w = part(k, 'say'), b = w.querySelector('[data-back]'), text = TRY[k].back(t, v); if (b && text && b.textContent === text) w.firstChild.innerHTML = told(TRY[k].say(t, v)); else w.innerHTML = words(k, t, v); };
  const sync = k => { for (const p of TRY[k].pulls(t, v)) { const el = part(k, 'pulls').querySelector(`[data-pull="${p.k}"]`), r = el.querySelector('input'); el.dataset.m = p.loss ? 'r' : 'y'; r.value = p.value; r.style.setProperty('--f', at(p.value, p.min, p.max).toFixed(4)); r.setAttribute('aria-valuetext', shown(p)); el.querySelector('[data-o]').textContent = shown(p); } };
  const whole = k => { part(k, 'pulls').innerHTML = TRY[k].pulls(t, v).map(pull).join(''); count(k); };
  // a value that changed by a button: the bead slides to its place, the numbers follow it
  const glide = (k, key, to) => { const from = TRY[k].pulls(t, v).find(p => p.k === key); if (still() || !from) { TRY[k].set(v, key, to); sync(k); count(k); return; } const t0 = performance.now(), run = now => { const f = Math.min(1, (now - t0) / 520), e = 1 - (1 - f) ** 3, x = f === 1 ? to : Math.round((from.value + (to - from.value) * e) / from.step) * from.step; TRY[k].set(v, key, x); sync(k); count(k); if (f < 1) requestAnimationFrame(run); }; requestAnimationFrame(run); };
  for (const k of Object.keys(TRY)) {
    const el = box(k); if (!el) continue;
    el.addEventListener('input', e => { const p = e.target.closest('[data-pull]'); if (!p) return; TRY[k].set(v, p.dataset.pull, Number(e.target.value)); sync(k); count(k); });
    el.addEventListener('click', e => {
      if (e.target.closest('[data-back]')) { const was = TRY[k].pulls(t, v), copy = structuredClone(v); TRY[k].reset(copy); const next = TRY[k].pulls(t, copy); was.forEach((p, i) => { if (p.value !== next[i].value) glide(k, p.k, next[i].value); }); return; }
      const row = e.target.closest('tbody tr'), b = row && row.querySelector('[data-pick]'); if (!b) return; const key = k === 'ads' ? 'ad' : 'goods'; if (v[key] === b.dataset.pick) return; v[key] = b.dataset.pick; whole(k);
    });
  }
  // a question goes out, the assistant thinks a little and answers
  const chat = box('ai'); if (!chat) return; let timer = 0;
  chat.addEventListener('click', e => {
    const q = e.target.closest('[data-q]'), act = e.target.closest('[data-do]');
    if (q) {
      const n = q.dataset.q, talk = chat.querySelector(`[data-talk="${n}"]`); clearTimeout(timer); chat.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', b === q)); chat.querySelectorAll('.talk').forEach(x => { x.classList.toggle('on', x === talk); x.classList.remove('wait'); x.querySelectorAll('.b-new').forEach(y => y.classList.remove('b-new')); });
      if (still()) return; talk.classList.add('wait'); void talk.offsetWidth; talk.querySelector('.b-out').classList.add('b-new'); talk.querySelector('.musing').classList.add('b-new'); timer = setTimeout(() => { talk.classList.remove('wait'); talk.querySelectorAll('.ans > :not(.musing)').forEach(x => x.classList.add('b-new')); }, 900);
    }
    if (act) {
      const kb = act.closest('.kb'), yes = act.dataset.do === 'yes', note = document.createElement('p'); note.className = 'kb-done'; note.innerHTML = `${ico(yes ? 'check' : 'x', 16)}<span>${yes ? t.a1yes : t.a1no}</span>`; kb.replaceWith(note); if (!still()) note.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: SPRING });
      if (yes) { if (v.goods !== 'gBuds') { v.goods = 'gBuds'; whole('products'); } glide('products', 'price', TO); }
    }
  });
}
