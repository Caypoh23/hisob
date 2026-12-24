// The site: a small shop with invented numbers drawn with the cabinet's own styles. tools/landing/build.mjs draws the first
// picture with these functions; in the browser the same functions redraw it, and js/motion.js moves it as in the cabinet.
import { ico, mark, orb, delta, fs, fp, esc } from './ui.js?v=67';
import * as M from './motion.js?v=67';

// thirty days of the example: profit, revenue, orders
const DAYS = [[862930, 2654000, 23], [913760, 3150000, 26], [523990, 2648000, 20], [1395230, 3959000, 25], [736960, 2946000, 30], [1088150, 3585000, 26], [596100, 2295000, 23], [651970, 2542000, 26], [928980, 3691000, 27], [1180940, 3423000, 20], [865195, 3219900, 35], [1509695, 4637900, 47], [799615, 2818300, 32], [642715, 2969900, 40], [743565, 3164500, 34], [751520, 2814600, 30], [528180, 3186600, 42], [1030925, 3946700, 35], [569470, 2875000, 35], [1237885, 4099500, 44], [509935, 3145500, 36], [766710, 2928400, 33], [784150, 3399800, 37], [888390, 3384400, 40], [-743900, 2210200, 24], [590470, 2227000, 35], [767425, 2272700, 27], [1238040, 3884600, 37], [697425, 2688900, 30], [640555, 2771100, 30]];
const PREV = { d7: [0.092, 0.041, 0.9, 0.118], d30: [0.201, 0.131, 1.5, 0.406], mtd: [0.134, 0.114, 0.4, 0.487] }; // against the period before
const total = d => d.reduce((a, x) => [a[0] + x[0], a[1] + x[1], a[2] + x[2]], [0, 0, 0]);
const dayOf = now => Number(new Date(now).toLocaleDateString('en-US', { day: 'numeric', timeZone: 'Asia/Tashkent' }));
const range = (key, now) => DAYS.slice(-(key === 'd7' ? 7 : key === 'mtd' ? Math.min(30, dayOf(now)) : 30));
const date = (t, now, back) => { const d = new Date(now - back * 86400000 + 5 * 3600000); return `${d.getUTCDate()} ${t.months.split(' ')[d.getUTCMonth()]}`; };
const short = (v, t) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${t.mln}` : `${fs(v / 1e3)} ${t.tys}`).replace('-', '−');

export const PAGES = [['home', 'home'], ['orders', 'bag', 1], ['products', 'box'], ['stock', 'layers'], ['supply', 'truck'], ['finance', 'chart', 1], ['ads', 'mega'], ['market', 'eye'], ['returns', 'undo'], ['ai', 'chat', 1]];
const DATED = ['home', 'products', 'finance', 'ads', 'returns']; // pages that follow the period

// ---------------- pieces ----------------
// goods: a drawing on a tile instead of a photo
const G = { gPower: 'M8 4h8a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12.6 9l-2 3.6h2.8l-2 3.4', gCharger: 'M7 8h10v6a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4zM9.5 8V4M14.5 8V4M12 18v3', gCable: 'M7 4v4a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V4zM9 10v5a4 4 0 0 0 4 4h0a4 4 0 0 0 4-4V9M15 9h4V5h-4z', gCase: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 6h3v3H9z', gBuds: 'M9 5a3 3 0 0 0-3 3c0 1.7 1.3 3 3 3v7M15 5a3 3 0 0 1 3 3c0 1.7-1.3 3-3 3v7', gRing: 'M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM9 3h6l-3 4z' };
const pic = g => `<span class="thumb"><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${G[g]}"/></svg></span>`;
const goods = (t, g, sub = '') => `<span class="pname">${pic(g)}<span class="col" style="min-width:0"><b class="ellipsis">${t[g]}</b>${sub ? `<span class="muted" style="font-size:13px">${sub}</span>` : ''}</span></span>`;
// a column: its name and 1 — a number, 2 — not on a phone, 3 — a number not on a phone
const table = (heads, rows, cls = '') => `<div class="tbl-wrap"><table class="tbl ${cls}"><thead><tr>${heads.map(([h, r], i) => `<th class="${r && i ? 'r' : ''}${r === 2 ? ' hs' : r === 3 ? ' hx' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${heads[i][1] && i ? 'r num' : ''}${heads[i][1] === 2 ? ' hs' : heads[i][1] === 3 ? ' hx' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const plus = v => `<b class="${v < 0 ? 'apr' : ''}">${v > 0 ? '+' : ''}${fs(v)}</b>`;
const btn = (text, kind = 'ghost') => `<span class="btn sm ${kind}">${text}</span>`; // a picture of a button: nothing to press outside the window

function chart(d, metric, t, now) {
  const val = x => (metric === 'net' ? x[0] : metric === 'revenue' ? x[1] : metric === 'orders' ? x[2] : x[1] ? x[0] / x[1] * 100 : 0), v = d.map(val), n = d.length;
  const say = x => (metric === 'margin' ? fp(x) : metric === 'orders' ? fs(x) : `${fs(x)} ${t.sum}`), scale = x => (metric === 'margin' ? fp(x, 0) : metric === 'orders' ? fs(x) : short(x, t));
  const P = Math.max(0, ...v), N = Math.max(0, ...v.map(x => -x)), all = P + N || 1, z = N / all * 100, best = v.indexOf(Math.max(...v)), worst = N ? v.indexOf(Math.min(...v)) : -1, on = i => date(t, now, n - 1 - i);
  const bars = v.map((x, i) => `<span class="c" data-tip="${on(i)}|${fs(d[i][0])} ${t.profitOf}|${fs(d[i][1])} ${t.revenueOf}"><i class="${x < 0 ? 'neg' : i === best ? 'peak' : ''}" style="${x < 0 ? `top:${(100 - z).toFixed(2)}%` : `bottom:${z.toFixed(2)}%`};height:max(2px, ${(Math.abs(x) / all * 100).toFixed(2)}%)"></i></span>`).join('');
  const y = (x, pos) => `<span class="num" style="position:absolute;right:0;${pos};line-height:1">${x ? scale(x) : '0'}</span>`;
  return `<div class="chartwrap"><div class="plot"><div class="row" style="flex:1;align-items:stretch;gap:10px"><span class="muted" aria-hidden="true" style="position:relative;flex:none;width:54px;margin-top:6px;font-size:12px">${y(P, 'top:-3px')}${y(-N, 'bottom:-3px')}${N && z > 16 ? y(0, `bottom:calc(${z.toFixed(2)}% - 5px)`) : ''}</span><div class="chart" role="img" aria-label="${t['byDay' + metric[0].toUpperCase() + metric.slice(1)]}"><span class="gl" style="top:0"></span>${N ? '<span class="gl" style="bottom:0"></span>' : ''}<span class="zero" style="bottom:${z.toFixed(2)}%"></span>${bars}</div></div>
<div class="row" style="gap:10px;align-items:flex-start"><span style="width:54px;flex:none"></span><div class="axis muted" style="flex:1">${[0, Math.floor((n - 1) / 2), n - 1].map(i => `<span>${on(i)}</span>`).join('')}</div></div></div><div class="ctip" hidden></div></div>
<div class="row wrap" style="gap:4px 22px"><span><i class="kbead"></i><span class="muted">${t.best}</span> ${on(best)} · <b class="num">${metric === 'net' ? '+' : ''}${say(v[best])}</b></span>${worst >= 0 ? `<span><span class="muted">${t.worst}</span> ${on(worst)} · <b class="num apr">${say(v[worst])}</b></span>` : ''}</div>`;
}

// ---------------- the pages of the example ----------------
export const VIEWS = {
  home(t, s) {
    const d = range(s.range, s.now), a = total(d), m = a[0] / a[1] * 100, p = PREV[s.range], num = (k, x) => `<span data-n="${k}">${x}</span>`, was = x => `<span class="muted">${t.was} ${x}</span>`;
    const tiles = [['net', `${t.net}`, num('net', fs(a[0])), delta(p[0] * 100), was(short(a[0] / (1 + p[0]), t))], ['revenue', t.revenue, num('revenue', fs(a[1])), delta(p[1] * 100), was(short(a[1] / (1 + p[1]), t))],
      ['margin', t.margin, num('margin', fp(m)), delta(p[2], true, ' ' + t.pp), was(fp(m - p[2]))], ['orders', t.orders, num('orders', fs(a[2])), delta(p[3] * 100), was(fs(a[2] / (1 + p[3])))]];
    const todo = [['clock', 'apr', 1, 'orders'], ['box', 'apr', 2, 'stock'], ['tag', 'apr', 3, 'ads'], ['truck', 'accent', 4, 'supply'], ['info', 'apr', 5, 'returns']];
    return `<div class="grid2 wide-l"><section class="card hero"><div class="kpis" role="tablist" aria-label="${t.onChart}">${tiles.map(([k, l, v, x, w]) => `<button type="button" class="kpi" role="tab" data-w="metric" data-v="${k}" aria-selected="${k === s.metric}"><span class="l">${l}</span><span class="v num">${v}</span><span class="kd">${x}${w}</span></button>`).join('')}</div>
<div class="hbody"><div class="chead"><h3 class="h2">${t['byDay' + s.metric[0].toUpperCase() + s.metric.slice(1)]}</h3></div>${chart(d, s.metric, t, s.now)}</div></section>
<section class="card wtodo"><div class="chead"><h3 class="h2">${t.todo}</h3><span class="muted">${t.todoN}</span></div><div class="col">${todo.map(([i, c, n, to]) => `<button type="button" class="todo" data-w="page" data-v="${to}"><span class="thumb">${ico(i, 18, `var(--${c})`)}</span><span class="col grow"><b>${t['todo' + n]}</b><span class="muted ellipsis">${t[`todo${n}s`]}</span></span>${ico('chev', 14, 'var(--t3)')}</button>`).join('')}</div></section></div>`;
  },
  orders: t => `<section class="card">${table([[t.order, 3], [t.cGoods], [t.cSum, 2], [t.cTime, 1], ['', 1]], [['31882099', 'gBuds', 249000, `<b class="apr">24 ${t.min}</b>`], ['31882047', 'gCase', 89000, `1 ${t.hour} 58 ${t.min}`], ['31882113', 'gCable', 98000, `5 ${t.hour} 40 ${t.min}`]].map(([n, g, s, w]) => [`<b class="num">№ ${n}</b>`, goods(t, g, `<span class="in-s">№ ${n.slice(-4)} · </span>1 ${t.pcs}`), fs(s), w, btn(t.confirm, 'pri')]))}<span class="foot">${t.ordersFoot}</span></section>`,
  products: t => `<section class="card">${table([[t.cGoods], [t.cPrice, 2], [t.cUnit, 1], [t.cMargin, 3], [t.cSold, 2], [t.cLeft, 1]], [['gCharger', 129000, 31200, 24, 136, 19], ['gCable', 49000, 15200, 31, 194, 35], ['gPower', 199000, 35200, 18, 91, 13], ['gCase', 89000, 24200, 27, 96, 5], ['gRing', 59000, 28200, 48, 16, 0], ['gBuds', 249000, -17800, -7, 38, 37]].map(([g, p, u, m, n, d]) => [goods(t, g), fs(p), plus(u), `<span class="${m < 0 ? 'apr' : ''}">${fp(m, 0)}</span>`, fs(n), `<span class="${d < 8 ? 'apr' : ''}">${d ? `${d} ${t.days}` : t.over}</span>`]))}</section>`,
  stock: t => `<section class="card">${table([[t.cGoods], [t.cRest, 3], [t.cWhen, 1], [t.cHow, 1], [t.cSum, 2]], [['gRing', `<b class="apr">0</b>`, `<b class="apr">${t.today}</b>`, 16, 224000], ['gCase', 16, `<b class="apr">${t.today}</b>`, 96, 3936000], ['gPower', 41, `<b class="apr">${t.today}</b>`, 91, 10192000], ['gCharger', 88, `<span class="may">${t.in5}</span>`, 136, 8704000]].map(([g, r, w, n, s]) => [goods(t, g), `${r} ${t.pcs}`, w, `<b>${n} ${t.pcs}</b>`, fs(s)]))}</section>`,
  supply: t => `<section class="card"><div class="chead"><h3 class="h2">${t.bill}</h3><span class="pill bad">−3 ${t.pcs}</span></div><div class="elines">${[[t.sent, `130 ${t.pcs}`], [t.took, `127 ${t.pcs}`], [t.miss, `<span class="apr">3 ${t.pcs}</span>`], [t.missSum, `123 000 ${t.sum}`], [t.argue, t.argueV]].map(([a, b]) => `<div class="eline"><span>${a}</span><b class="num">${b}</b></div>`).join('')}</div></section>`,
  finance(t, s) {
    const a = total(range(s.range, s.now)), k = a[1] / 93538500, exp = Math.round(5561360 * k), buy = Math.round(37347000 * k), kept = a[1] - a[0] - exp - buy, parts = [[t.fKept, kept, 62, 'Uzum'], [t.fBuy, buy, 38, t.kBuy], [t.fExp, exp, 20, t.kExp]], grey = g => `color-mix(in srgb, var(--t1) ${g}%, var(--s1))`;
    const line = (l, v, tot, share) => `<div class="eline${tot ? ' tot' : ''}"><span>${l}${share ? `<span class="muted" style="display:block;font-size:13px">${fp(share)} ${t.ofRevenue}</span>` : ''}</span><b class="num">${v}</b></div>`;
    return `<section class="card"><div class="money"><div class="col" style="gap:14px"><h3 class="h2">${t.net}</h3><span class="row" style="gap:10px;align-items:baseline"><b class="num bignum" data-n="net">${fs(a[0])}</b><span class="muted">${t.sum}</span></span>
<div class="share">${parts.map(([, v, g]) => `<i style="flex:${v} 1 0;--c:${grey(g)}"></i>`).join('')}<i style="flex:${a[0]} 1 0;--c:var(--accent)"></i></div><div class="sharekeys">${[...parts.map(([, v, g, n]) => [n, v, grey(g)]), [t.kYou, a[0], 'var(--accent)']].map(([n, v, c]) => `<span><i style="--c:${c}"></i><span class="t2">${n}</span><b class="num">${fp(v / a[1] * 100)}</b></span>`).join('')}</div>${chart(range(s.range, s.now), 'net', t, s.now)}</div>
<div class="col"><b>${t.made}</b><div class="elines">${line(t.revenue, fs(a[1]))}${parts.map(([l, v]) => line(l, fs(-v), 0, v / a[1] * 100)).join('')}${line(t.fNet, fs(a[0]), 1)}</div></div></div></section>`;
  },
  ads: t => `<section class="card">${table([[t.cGoods], [t.cBid, 3], [t.cAfter, 1], [t.cVerdict, 1]], [['gPower', 20, -4600, btn(t.toSeven, 'pri')], ['gCable', 16, 7360], ['gCase', 12, 13520], ['gRing', 10, 22300]].map(([g, b, v, x]) => [goods(t, g), `${b}%`, plus(v), x || `<span class="pill ok">${t.good}</span>`]))}</section>`,
  market: t => `<section class="card">${table([[t.gRing.split(',')[0]], [t.cPrice, 1], [t.cSells, 2], [t.cYours, 1]], [[t.shopA, 54000, '≈ 12', 140, 5000], [t.shopB, 61000, '≈ 7', 38, -2000], [t.shopC, 68000, '≈ 4', 0, -9000]].map(([n, p, sells, rest, d]) => [`<b>${n}</b><br><span class="muted" style="font-size:13px">${rest ? `${t.restN} ${rest}` : t.over}</span>`, fs(p), `${sells} ${t.perDay}`, `59 000<br><span class="${d > 0 ? 'apr' : 'gain'}" style="font-size:13px">${d > 0 ? t.dearer : t.cheaper} ${fs(Math.abs(d))}</span>`]))}</section>`,
  returns: t => `<section class="card"><div class="causes">${[[t.why1, 20, 30], [t.why2, 16, 24], [t.why3, 16, 24], [t.why4, 11, 16], [t.why5, 4, 6]].map(([w, n, p]) => `<span>${w}</span><span class="hbar"><i style="width:${p * 3}%"></i></span><b class="num">${n}</b><span class="num muted">${p}%</span>`).join('')}</div><div class="hintline">${ico('info', 16)}<span>${t.size17}</span></div></section>`,
  ai: t => `<section class="card wchat"><div class="b-out tail"><span class="b-txt">${t.q1}</span></div><div class="b-in tail"><span class="b-txt">${t.a1}</span><div class="elines"><div class="eline"><span>${t.a1now}</span><b class="num apr">−17 800</b></div><div class="eline"><span>${t.a1then}</span><b class="num">+11 000</b></div></div></div><div class="kb">${btn(t.a1btn, 'pri')}${btn(t.notNow)}</div><div class="wfield"><span class="muted">${t.message}</span><span class="tg-send">${ico('up', 17, '#fff', 2.4)}</span></div></section>`,
};

// The window: the cabinet's menu, header and page.
export function windowHtml(t, s) {
  const dated = DATED.includes(s.page), seg = ['d7', 'd30', 'mtd'];
  const sub = dated ? `${date(t, s.now, range(s.range, s.now).length - 1)} — ${date(t, s.now, 0)} · ${t.example}` : t.example;
  return `<div class="app"><aside class="rail"><div class="shopbtn one"><span class="thumb">${t.shopS}</span><b class="lbl ellipsis">${t.shop}</b></div><nav aria-label="${t.sections}">${PAGES.map(([k, i, g]) => `<button type="button" class="ritem${g ? ' g' : ''}" data-w="page" data-v="${k}" ${k === s.page ? 'aria-current="page"' : ''}><span class="ri">${ico(i, 20)}</span><span class="lbl">${t[k]}</span><span class="lbl-s">${t[k + 'S'] || t[k]}</span>${k === 'orders' ? '<span class="badge">3</span>' : ''}</button>`).join('')}</nav></aside>
<div class="main"><div class="page"><div class="phead"><div class="ptitle"><h2 class="wh1">${t[s.page]}</h2><span class="sub">${sub}</span></div>${dated ? `<div class="pright"><div class="seg" role="group" aria-label="${t.period}">${seg.map(k => `<button type="button" data-w="range" data-v="${k}" aria-pressed="${k === s.range}">${t[k]}</button>`).join('')}</div></div>` : ''}</div>${VIEWS[s.page](t, s)}</div></div></div>`;
}
export const START = { page: 'home', range: 'd30', metric: 'net' };

// An abacus of a hundred beads: the revenue is all the beads; others take theirs to the left, the seller's stay on the right.
export function abacus(label) {
  const kind = i => (i < 29 ? 'u' : i < 69 ? 'p' : i < 75 ? 'e' : 'y');
  return `<div class="abacus" id="abacus" role="img" aria-label="${esc(label)}">${Array.from({ length: 10 }, (_, r) => `<span class="rod">${Array.from({ length: 10 }, (_, c) => { const i = r * 10 + c, k = kind(i); return `<i class="${k}" style="--c:${c};--i:${k === 'u' ? i : k === 'p' ? i - 29 : i - 69}"></i>`; }).join('')}</span>`).join('')}</div>`;
}
export const signs = { mark, orb, ico };

// ---------------- in the browser ----------------
function start() {
  const d = document.documentElement, t = JSON.parse(document.getElementById('texts').textContent), win = document.getElementById('win'), s = { ...START, now: Date.now() };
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
  // the count on the abacus starts when it comes on the screen
  const ab = document.getElementById('abacus'), legend = document.getElementById('ablegend');
  if (ab && !M.still() && 'IntersectionObserver' in window) {
    const box = ab.getBoundingClientRect();
    if (box.top > innerHeight * 0.75) { ab.classList.add('wait'); new IntersectionObserver((es, io) => { if (es.some(x => x.isIntersecting)) { io.disconnect(); requestAnimationFrame(() => ab.classList.remove('wait')); } }, { threshold: 0.55 }).observe(ab); }
  }
  if (legend) for (const [on, off] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) { legend.addEventListener(on, e => { const l = e.target.closest('[data-k]'); if (l) ab.dataset.show = l.dataset.k; }); legend.addEventListener(off, () => { delete ab.dataset.show; }); }
}
if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById && document.getElementById('win')) start();
