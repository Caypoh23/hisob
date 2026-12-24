// The shop of the site: goods, days and numbers that nobody has, drawn with the cabinet's own styles. The example window
// (js/site.js) and the rows that can be tried (js/demos.js) count from the same numbers; tools/landing/build.mjs draws the
// first picture with these functions and the browser redraws it.
import { ico, delta, fs, fp } from './ui.js?v=68';

// thirty days of the example: profit, revenue, orders
const DAYS = [[862930, 2654000, 23], [913760, 3150000, 26], [523990, 2648000, 20], [1395230, 3959000, 25], [736960, 2946000, 30], [1088150, 3585000, 26], [596100, 2295000, 23], [651970, 2542000, 26], [928980, 3691000, 27], [1180940, 3423000, 20], [865195, 3219900, 35], [1509695, 4637900, 47], [799615, 2818300, 32], [642715, 2969900, 40], [743565, 3164500, 34], [751520, 2814600, 30], [528180, 3186600, 42], [1030925, 3946700, 35], [569470, 2875000, 35], [1237885, 4099500, 44], [509935, 3145500, 36], [766710, 2928400, 33], [784150, 3399800, 37], [888390, 3384400, 40], [-743900, 2210200, 24], [590470, 2227000, 35], [767425, 2272700, 27], [1238040, 3884600, 37], [697425, 2688900, 30], [640555, 2771100, 30]];
const PREV = { d7: [0.092, 0.041, 0.9, 0.118], d30: [0.201, 0.131, 1.5, 0.406], mtd: [0.134, 0.114, 0.4, 0.487] }; // against the period before
export const total = d => d.reduce((a, x) => [a[0] + x[0], a[1] + x[1], a[2] + x[2]], [0, 0, 0]);
const dayOf = now => Number(new Date(now).toLocaleDateString('en-US', { day: 'numeric', timeZone: 'Asia/Tashkent' }));
export const range = (key, now) => DAYS.slice(-(key === 'd7' ? 7 : key === 'mtd' ? Math.min(30, dayOf(now)) : 30));
export const date = (t, now, back) => { const d = new Date(now - back * 86400000 + 5 * 3600000); return `${d.getUTCDate()} ${t.months.split(' ')[d.getUTCMonth()]}`; };
const short = (v, t) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${t.mln}` : `${fs(v / 1e3)} ${t.tys}`).replace('-', '−');

export const PAGES = [['home', 'home'], ['orders', 'bag', 1], ['products', 'box'], ['stock', 'layers'], ['supply', 'truck'], ['finance', 'chart', 1], ['ads', 'mega'], ['market', 'eye'], ['returns', 'undo'], ['ai', 'chat', 1]];
export const DATED = ['home', 'products', 'finance', 'ads', 'returns']; // pages that follow the period

// Six goods: the price; what one sale costs besides Uzum's 20% (the purchase, delivery, packing); the purchase; sold in 30 days; in stock; the ad bid, % of the price
export const FEE = 0.2, KEEP = 10, SHOP = {
  gCharger: { price: 129000, cost: 72000, buy: 64000, sold: 136, stock: 88 }, gCable: { price: 49000, cost: 24000, buy: 21000, sold: 194, stock: 227, bid: 16 }, gPower: { price: 199000, cost: 124000, buy: 112000, sold: 91, stock: 41, bid: 20 },
  gCase: { price: 89000, cost: 47000, buy: 41000, sold: 96, stock: 16, bid: 12 }, gRing: { price: 59000, cost: 19000, buy: 14000, sold: 16, stock: 0, bid: 10 }, gBuds: { price: 249000, cost: 217000, buy: 198000, sold: 38, stock: 47 },
};
export const unitOf = (g, price = SHOP[g].price) => price * (1 - FEE) - SHOP[g].cost; // what one sale leaves, before ads
export const evenOf = g => Math.ceil(SHOP[g].cost / (1 - FEE) / 100) * 100; // the price without a loss
export const daysOf = g => Math.floor(SHOP[g].stock / SHOP[g].sold * 30); // how long the stock lasts
export const capOf = g => Math.floor(unitOf(g) / SHOP[g].price * 100 - KEEP); // the bid that leaves the seller at least 10% of the price, as in the cabinet
export const lossText = t => t.a1.replace('{v}', fs(-unitOf('gBuds'))).replace('{m}', fs(-unitOf('gBuds') * SHOP.gBuds.sold)); // the assistant about the headphones
export const NEIGHBOURS = [['shopA', 54000, 12, 140], ['shopB', 61000, 7, 38], ['shopC', 68000, 4, 0]]; // who else sells the ring: the price, sales a day, the stock
// what can be changed on the page
export const now0 = () => ({ price: Object.fromEntries(Object.entries(SHOP).map(([k, g]) => [k, g.price])), bid: Object.fromEntries(Object.entries(SHOP).filter(([, g]) => g.bid).map(([k, g]) => [k, g.bid])), goods: 'gBuds', ad: 'gPower', lead: 14, cover: 30, mine: SHOP.gRing.price });

// ---------------- pieces ----------------
// goods: a drawing on a tile instead of a photo
const G = { gPower: 'M8 4h8a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12.6 9l-2 3.6h2.8l-2 3.4', gCharger: 'M7 8h10v6a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4zM9.5 8V4M14.5 8V4M12 18v3', gCable: 'M7 4v4a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V4zM9 10v5a4 4 0 0 0 4 4h0a4 4 0 0 0 4-4V9M15 9h4V5h-4z', gCase: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 6h3v3H9z', gBuds: 'M9 5a3 3 0 0 0-3 3c0 1.7 1.3 3 3 3v7M15 5a3 3 0 0 1 3 3c0 1.7-1.3 3-3 3v7', gRing: 'M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM9 3h6l-3 4z' };
export const pic = g => `<span class="thumb"><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${G[g]}"/></svg></span>`;
// pick: the name is a button that chooses this row
const goods = (t, g, sub = '', pick = null) => `<span class="pname">${pic(g)}<span class="col" style="min-width:0">${pick === null ? `<b class="ellipsis">${t[g]}</b>` : `<button type="button" class="choose" data-pick="${g}" aria-pressed="${pick}"><b class="ellipsis">${t[g]}</b></button>`}${sub ? `<span class="muted" style="font-size:13px">${sub}</span>` : ''}</span></span>`;
// a column: its name and 1 — a number, 2 — not on a phone, 3 — a number not on a phone
const table = (heads, rows, cls = '') => `<div class="tbl-wrap"><table class="tbl ${cls}"><thead><tr>${heads.map(([h, r], i) => `<th class="${r && i ? 'r' : ''}${r === 2 ? ' hs' : r === 3 ? ' hx' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr${r.on ? ' class="cur"' : ''}>${r.map((c, i) => `<td class="${heads[i][1] && i ? 'r num' : ''}${heads[i][1] === 2 ? ' hs' : heads[i][1] === 3 ? ' hx' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const plus = v => `<b class="${v < 0 ? 'apr' : ''}">${v > 0 ? '+' : ''}${fs(v)}</b>`;
const btn = (text, kind = 'ghost') => `<span class="btn sm ${kind}">${text}</span>`; // a picture of a button: nothing to press
const rows = (list, on, row) => list.map(g => Object.assign(row(g), { on: g === on }));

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

// what to order: the day comes when the stock lasts as long as the delivery takes; the amount lasts for the chosen days
export const ORDERS = v => ['gRing', 'gCase', 'gPower', 'gCharger'].map(g => { const { sold, stock, buy } = SHOP[g], qty = Math.max(1, Math.round(sold / 30 * v.cover)); return { g, stock, wait: Math.max(0, daysOf(g) - v.lead), qty, sum: qty * buy }; });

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
  products(t, s, x) {
    const v = x || now0(); return `<section class="card">${table([[t.cGoods], [t.cPrice, 2], [t.cUnit, 1], [t.cMargin, 3], [t.cSold, 2], [t.cLeft, 1]], rows(['gCharger', 'gCable', 'gPower', 'gCase', 'gRing', 'gBuds'], x && x.goods, g => { const p = v.price[g], u = unitOf(g, p), d = daysOf(g); return [goods(t, g, '', x ? x.goods === g : null), fs(p), plus(u), `<span class="${u < 0 ? 'apr' : ''}">${fp(u / p * 100, 0)}</span>`, fs(SHOP[g].sold), `<span class="${d < 8 ? 'apr' : ''}">${d ? `${d} ${t.days}` : t.over}</span>`]; }))}</section>`;
  },
  stock(t, s, x) {
    const v = x || now0(); return `<section class="card">${table([[t.cGoods], [t.cRest, 3], [t.cWhen, 1], [t.cHow, 1], [t.cSum, 2]], ORDERS(v).map(o => [goods(t, o.g), `${o.stock ? o.stock : '<b class="apr">0</b>'} ${t.pcs}`, o.wait ? `<span class="may">${t.inDays.replace('{n}', o.wait)}</span>` : `<b class="apr">${t.today}</b>`, `<b>${fs(o.qty)} ${t.pcs}</b>`, fs(o.sum)]))}</section>`;
  },
  supply: t => `<section class="card"><div class="chead"><h3 class="h2">${t.bill}</h3><span class="pill bad">−3 ${t.pcs}</span></div><div class="elines">${[[t.sent, `130 ${t.pcs}`], [t.took, `127 ${t.pcs}`], [t.miss, `<span class="apr">3 ${t.pcs}</span>`], [t.missSum, `123 000 ${t.sum}`], [t.argue, t.argueV]].map(([a, b]) => `<div class="eline"><span>${a}</span><b class="num">${b}</b></div>`).join('')}</div></section>`,
  finance(t, s) {
    const a = total(range(s.range, s.now)), k = a[1] / 93538500, exp = Math.round(5561360 * k), buy = Math.round(37347000 * k), kept = a[1] - a[0] - exp - buy, parts = [[t.fKept, kept, 62, 'Uzum'], [t.fBuy, buy, 38, t.kBuy], [t.fExp, exp, 20, t.kExp]], grey = g => `color-mix(in srgb, var(--t1) ${g}%, var(--s1))`;
    const line = (l, v, tot, share) => `<div class="eline${tot ? ' tot' : ''}"><span>${l}${share ? `<span class="muted" style="display:block;font-size:13px">${fp(share)} ${t.ofRevenue}</span>` : ''}</span><b class="num">${v}</b></div>`;
    return `<section class="card"><div class="money"><div class="col" style="gap:14px"><h3 class="h2">${t.net}</h3><span class="row" style="gap:10px;align-items:baseline"><b class="num bignum" data-n="net">${fs(a[0])}</b><span class="muted">${t.sum}</span></span>
<div class="share">${parts.map(([, v, g]) => `<i style="flex:${v} 1 0;--c:${grey(g)}"></i>`).join('')}<i style="flex:${a[0]} 1 0;--c:var(--accent)"></i></div><div class="sharekeys">${[...parts.map(([, v, g, n]) => [n, v, grey(g)]), [t.kYou, a[0], 'var(--accent)']].map(([n, v, c]) => `<span><i style="--c:${c}"></i><span class="t2">${n}</span><b class="num">${fp(v / a[1] * 100)}</b></span>`).join('')}</div>${chart(range(s.range, s.now), 'net', t, s.now)}</div>
<div class="col"><b>${t.made}</b><div class="elines">${line(t.revenue, fs(a[1]))}${parts.map(([l, v]) => line(l, fs(-v), 0, v / a[1] * 100)).join('')}${line(t.fNet, fs(a[0]), 1)}</div></div></div></section>`;
  },
  ads(t, s, x) {
    const v = x || now0(); return `<section class="card">${table([[t.cGoods], [t.cBid, 3], [t.cAfter, 1], [t.cVerdict, 1]], rows(['gPower', 'gCable', 'gCase', 'gRing'], x && x.ad, g => { const b = v.bid[g], cap = capOf(g); return [goods(t, g, '', x ? x.ad === g : null), `${b}%`, plus(unitOf(g) - SHOP[g].price * b / 100), b <= cap ? `<span class="pill ok">${t.good}</span>` : `<span class="pill bad">${t.lowerTo.replace('{n}', cap)}</span>`]; }))}</section>`;
  },
  market(t, s, x) {
    const mine = (x || now0()).mine; return `<section class="card">${table([[t.gRing.split(',')[0]], [t.cPrice, 1], [t.cSells, 2], [t.cYours, 1]], NEIGHBOURS.map(([n, p, sells, rest]) => { const d = mine - p; return [`<b>${t[n]}</b><br><span class="muted" style="font-size:13px">${rest ? `${t.restN} ${rest}` : t.over}</span>`, fs(p), `≈ ${sells} ${t.perDay}`, `${fs(mine)}<br><span class="${d > 0 ? 'apr' : 'gain'}" style="font-size:13px">${d ? `${d > 0 ? t.dearer : t.cheaper} ${fs(Math.abs(d))}` : t.same}</span>`]; }))}</section>`;
  },
  returns: t => `<section class="card"><div class="causes">${[[t.why1, 20, 30], [t.why2, 16, 24], [t.why3, 16, 24], [t.why4, 11, 16], [t.why5, 4, 6]].map(([w, n, p]) => `<span>${w}</span><span class="hbar"><i style="width:${p * 3}%"></i></span><b class="num">${n}</b><span class="num muted">${p}%</span>`).join('')}</div><div class="hintline">${ico('info', 16)}<span>${t.size17}</span></div></section>`,
  ai: t => `<section class="card wchat"><div class="b-out tail"><span class="b-txt">${t.q1}</span></div><div class="b-in tail"><span class="b-txt">${lossText(t)}</span><div class="elines"><div class="eline"><span>${t.a1now}</span><b class="num apr">−17 800</b></div><div class="eline"><span>${t.a1then}</span><b class="num">+11 000</b></div></div></div><div class="kb">${btn(t.a1btn, 'pri')}${btn(t.notNow)}</div><div class="wfield"><span class="muted">${t.message}</span><span class="tg-send">${ico('up', 17, '#fff', 2.4)}</span></div></section>`,
};
