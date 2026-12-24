// Turns raw Uzum data into the numbers the cabinet shows. Every figure on screen comes from here.
// Days and months follow Tashkent time (UTC+5, no daylight saving), like the Uzum cabinet.
export const DAY = 86400000;
export const TZ_OFF = 5 * 3600000;
const ymd = t => { const d = new Date(t + TZ_OFF); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
export const startOfDay = t => Math.floor((t + TZ_OFF) / DAY) * DAY - TZ_OFF;
export const monthStart = (t, add = 0) => { const [y, m] = ymd(t); return Date.UTC(y, m + add, 1) - TZ_OFF; };
export const daysInMonth = t => { const [y, m] = ymd(t); return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); };
export const dayOfMonth = t => ymd(t)[2];

// Periods for the filter. Days end at Tashkent midnight; «to» is exclusive.
export const RANGES = { today: 'Сегодня', yesterday: 'Вчера', d7: '7 дней', d30: '30 дней', mtd: 'Этот месяц', last: 'Прошлый месяц', d90: '90 дней' };
export function rangeOf(r, now = Date.now()) {
  const sod = startOfDay(now), end = now + 1;
  switch (r && r.key) {
    case 'today': return [sod, end];
    case 'yesterday': return [sod - DAY, sod];
    case 'd7': return [sod - 6 * DAY, end];
    case 'mtd': return [monthStart(now), end];
    case 'last': return [monthStart(now, -1), monthStart(now)];
    case 'd90': return [sod - 89 * DAY, end];
    case 'custom': { const f = startOfDay(r.from), t = Math.min(startOfDay(r.to) + DAY, end); return [f, Math.max(t, f + 1)]; }
    default: return [sod - 29 * DAY, end];
  }
}
// The period to compare with: the same length right before; «today» against yesterday up to the same hour,
// «this month» against the same days of last month, «last month» against the month before.
export function prevRange(r, now = Date.now()) {
  const [f, t] = rangeOf(r, now), key = r && r.key;
  if (key === 'today') return [f - DAY, t - DAY];
  if (key === 'last') return [monthStart(now, -2), monthStart(now, -1)];
  if (key === 'mtd') { const lf = monthStart(now, -1); return [lf, Math.min(lf + (t - f), f)]; }
  return [f - (t - f), f];
}

// Uzum mixes Unix seconds, milliseconds and ISO strings. ISO without an offset is Tashkent time.
export const toMs = v => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) return toMs(Number(s));
    const iso = /^\d{4}-\d\d-\d\d$/.test(s) ? s + 'T00:00:00+05:00' : /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s) ? s + '+05:00' : s;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : null;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return v < 1e12 ? v * 1000 : v;
};

// Uzum gives SKU photos as a bare folder URL; the file name picks the size.
// Uzum photos: «…/<id>» or «…/<id>/t_product_80_low» → «…/<id>/t_product_<size>_high.jpg» (540 is the big one, 3:4)
export const imgUrl = (u, size = 80) => { if (!u) return ''; const s = String(u); return /\.(jpe?g|png|webp|gif)(\?|$)/i.test(s) ? s : s.replace(/\/+$/, '').replace(/\/t_product_\d+_[a-z]+$/i, '') + `/t_product_${size}_high.jpg`; };
export const imgOf = p => { const ph = p && p.photo; if (!ph) return ''; const v = ph['80'] || ph['120'] || ph['240'] || Object.values(ph)[0]; return (v && (v.high || v.low)) || ''; };

export const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : (v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v)) ? Number(v) : null));

// Purchase prices the seller entered in Hisob (manual or Excel) win over Uzum's. Cached: read on every row.
let cache = null;
export const purchaseOverrides = {
  all() {
    if (!cache) { try { cache = JSON.parse(localStorage.getItem('hisob.purchase') || '{}') || {}; } catch { cache = {}; } }
    return cache;
  },
  get(skuId) { const v = this.all()[skuId]; return v === undefined || v === null ? null : v; },
  setMany(map) {
    const next = { ...this.all() };
    for (const [k, v] of Object.entries(map)) { if (v === null) delete next[k]; else next[k] = v; }
    localStorage.setItem('hisob.purchase', JSON.stringify(next)); cache = next;
  },
};

// Uzum names statuses in Uzbek («Sotuvdagi», «Tugadi»); the cabinet speaks Russian.
const STATUS_RU = { IN_STOCK: 'в продаже', RUN_OUT: 'закончился', ARCHIVED: 'в архиве', SENT: 'едет на склад Uzum', BLOCKED: 'заблокирован', ON_MODERATION: 'на модерации', DRAFT: 'черновик', DEFECTED: 'брак' };
const skuStatus = st => (st && (STATUS_RU[st.value] || st.title)) || '';
export function normSkus(cards) {
  const out = [];
  for (const c of cards || []) {
    for (const s of c.skuList || []) {
      if (s.archived) continue;
      const commissionRaw = num(s.commission) ?? num(c.commission) ?? (c.commissionDto ? num(c.commissionDto.maxCommission) : null);
      const title = c.title || s.productTitle || 'Товар';
      out.push({
        skuId: s.skuId, productId: c.productId, shopId: c._shopId,
        title, variant: s.skuTitle && s.skuTitle !== title ? s.skuTitle : '',
        skuTitle: s.skuTitle || '', skuFullTitle: s.skuFullTitle || '',
        code: s.sellerItemCode || s.article || (s.barcode ? String(s.barcode) : '') || String(s.skuId),
        article: s.article || '', sellerItemCode: s.sellerItemCode || '', barcode: s.barcode ? String(s.barcode) : '',
        image: imgUrl(s.previewImage) || imgUrl(c.previewImg) || imgUrl(c.image),
        imageBig: imgUrl(s.previewImage, 540) || imgUrl(c.previewImg, 540) || imgUrl(c.image, 540),
        category: c.category || '', rating: num(c.rating), reviews: num(c.feedbackQuantity),
        status: skuStatus(s.status) || skuStatus(c.status),
        price: num(s.price), purchaseUzum: num(s.purchasePrice) || null, commissionRaw,
        stockFbo: num(s.quantityActive) || 0, stockFbs: num(s.quantityFbs) || 0,
        sold: num(s.quantitySold) || 0, returned: num(s.quantityReturned) || 0, retPct: num(s.returnedPercentage),
        defected: num(s.quantityDefected) || 0, missing: num(s.quantityMissing) || 0,
        avgd: num(s.avgdsales), paidStorage: num(s.paidStorageAmount) || 0, blocked: !!s.blocked,
      });
    }
  }
  return out;
}

// Finance and order rows from Uzum carry no skuId (see SellerOrderItemDto in the Uzum docs), so each row is
// matched to a SKU by the seller's code, then by product + SKU name, then by the product's only SKU.
const norm = s => String(s ?? '').toLowerCase().replace(/[\s\u00a0]+/g, ' ').trim();
export const skuKey = id => 's' + id;

export function skuIndex(skus) {
  const idx = { id: new Map(), code: new Map(), title: new Map(), product: new Map() };
  for (const s of skus) {
    idx.id.set(String(s.skuId), s);
    for (const c of [s.sellerItemCode, s.article, s.barcode]) if (c && !idx.code.has(norm(c))) idx.code.set(norm(c), s);
    for (const t of [s.skuTitle, s.skuFullTitle]) if (t) idx.title.set(s.productId + '|' + norm(t), s);
    const p = String(s.productId);
    if (!idx.product.has(p)) idx.product.set(p, []);
    idx.product.get(p).push(s);
  }
  return idx;
}

export function resolveSku(it, idx) {
  if (!it || !idx) return null;
  if (it.skuId !== undefined && it.skuId !== null && idx.id.has(String(it.skuId))) return idx.id.get(String(it.skuId));
  for (const c of [it.sellerSkuCode, it.sellerItemCode, it.barcode]) if (c && idx.code.has(norm(c))) return idx.code.get(norm(c));
  const p = String(it.productId ?? '');
  for (const t of [it.skuTitle, it.skuFullTitle, it.skuCharValue]) if (t && idx.title.has(p + '|' + norm(t))) return idx.title.get(p + '|' + norm(t));
  const list = idx.product.get(p);
  if (list && list.length === 1) return list[0];
  if (list && it.skuCharValue) {
    const v = norm(it.skuCharValue), hit = list.filter(s => norm(s.skuTitle).includes(v) || norm(s.skuFullTitle).includes(v));
    if (hit.length === 1) return hit[0];
  }
  return null;
}

// Marks every finance row with its SKU once per load; the calculations below read it._sku and it._key.
// Uzum often leaves purchasePrice empty on the product card but fills it on sales rows: the SKU takes the
// purchase price of its latest sale.
export function attachSkus(items, idx) {
  let matched = 0;
  for (const it of items || []) {
    const s = resolveSku(it, idx);
    it._sku = s;
    it._key = s ? skuKey(s.skuId) : 'p' + (it.productId ?? '') + '|' + norm(it.skuTitle || it.skuCharValue || it.productTitle || '');
    if (!s) continue;
    matched++;
    const p = num(it.purchasePrice), t = toMs(it.date) || 0, sp = unitPrice(it);
    if (p > 0 && t >= (s._pDate || 0)) { s.purchaseSales = p; s._pDate = t; }
    if (sp > 0 && t >= (s._sDate || 0)) { s.salePrice = sp; s._sDate = t; }
  }
  return matched;
}

// The purchase price of one unit. A price the seller set in Hisob wins everywhere. For a past sale the price Uzum
// wrote into that sale comes next — a new batch bought dearer must not change last month's profit; then the card's,
// then the latest sale's. Without a sale (today's economics) the card's comes first.
export function purchaseOf(sku, item) {
  const o = sku ? purchaseOverrides.get(sku.skuId) : null;
  if (o !== null) return o;
  if (item && num(item.purchasePrice)) return num(item.purchasePrice);
  if (sku && sku.purchaseUzum) return sku.purchaseUzum;
  if (sku && sku.purchaseSales) return sku.purchaseSales;
  return null;
}

// One finance row → money. Checked on real Uzum data (Dec 2026): the price per unit comes as sellPrice (the docs
// say sellerPrice); commission, logisticDeliveryFee and sellerProfit are totals for the row
// (2 × 9 900: commission 4 950, logistics 10 500, sellerProfit 4 350). Cancelled units are not sold.
export const unitPrice = it => num(it.sellPrice) ?? num(it.sellerPrice) ?? 0;
export function itemMoney(it) {
  const qty = Math.max(0, (num(it.amount) || 0) - (num(it.cancelled) || 0)), ret = Math.min(qty, num(it.amountReturns) || 0), price = unitPrice(it);
  const revenue = price * qty, commission = num(it.commission) || 0, logistics = num(it.logisticDeliveryFee) || 0;
  const payout = num(it.sellerProfit) ?? (revenue - commission - logistics - price * ret);
  const p = purchaseOf(it._sku || null, it);
  const cost = p === null ? 0 : p * (qty - ret);
  return { qty, ret, revenue, commission, logistics, returnsValue: price * ret, payout, purchase: cost, noPurchase: p === null && qty > ret, profit: payout - cost, date: toMs(it.date ?? it.dateIssued) };
}

const live = it => it.status !== 'CANCELED';

export function aggregate(items, from, to) {
  const a = { revenue: 0, commission: 0, logistics: 0, returnsValue: 0, purchase: 0, payout: 0, profit: 0, units: 0, returns: 0, orders: new Set(), noPurchaseUnits: 0 };
  for (const it of items || []) {
    if (!live(it)) continue;
    const m = itemMoney(it);
    if (m.date === null || m.date < from || m.date >= to) continue;
    a.revenue += m.revenue; a.commission += m.commission; a.logistics += m.logistics; a.returnsValue += m.returnsValue;
    a.purchase += m.purchase; a.payout += m.payout; a.profit += m.profit; a.units += m.qty; a.returns += m.ret;
    if (m.noPurchase) a.noPurchaseUnits += m.qty - m.ret;
    if (m.qty) a.orders.add(it.orderId ?? it.id);
  }
  a.orderCount = a.orders.size; delete a.orders;
  a.margin = a.revenue ? a.profit / a.revenue * 100 : null;
  return a;
}

// Finance rows by row id and by order id: expenses use it to tell which logistics payments are already
// inside the payout of a sale.
export function finIndex(items) {
  const byId = new Map(), byOrder = new Map();
  for (const it of items || []) { byId.set(String(it.id), it); if (it.orderId !== undefined && it.orderId !== null) byOrder.set(String(it.orderId), it); }
  return { byId, byOrder };
}
// A logistics payment («logistics-volume», «return-logistics-volume») is tied to an order. For a sale the same
// fee is already taken out of sellerProfit, so counting it again would halve the profit. Only logistics of
// orders that ended cancelled or returned (sellerProfit 0) is a cost of its own.
export function logisticsTwice(p, idx) {
  if (!idx || !(p.source === 'Логистика' || /logistics/i.test(p.code || ''))) return false;
  const m = String(p.name || '').match(/№\s*(\d+)/);
  const row = idx.byId.get(String(p.externalId)) || (m && idx.byOrder.get(m[1]));
  return !row || row.status !== 'CANCELED'; // no row: an order from before the window, its fee is in that sale
}

// Uzum expenses: storage, ads, withdrawal fees and other services. Cancelled and refunded payments do not
// count; an INCOME payment is money back to the seller.
export function expenseRows(payments, from, to, idx) {
  const out = [];
  for (const p of payments || []) {
    if (p.status === 'CANCELED' || p.status === 'REFUNDED' || logisticsTwice(p, idx)) continue;
    const t = toMs(p.dateService ?? p.dateCreated);
    if (t === null || t < from || t >= to) continue;
    const v = Math.abs(num(p.paymentPrice) ?? 0);
    out.push({ t, name: p.name || p.source || '—', source: p.source || '', code: p.code || '', cost: p.type === 'INCOME' ? -v : v });
  }
  return out.sort((a, b) => b.t - a.t);
}
export const expensesIn = (payments, from, to, idx) => expenseRows(payments, from, to, idx).reduce((s, r) => s + r.cost, 0);

// Money for any period: sales from finance rows, minus Uzum's expenses dated in it.
export function summary(items, payments, from, to, idx) {
  const a = aggregate(items, from, to);
  a.expenses = expensesIn(payments, from, to, idx); a.net = a.profit - a.expenses;
  a.netMargin = a.revenue ? a.net / a.revenue * 100 : null;
  return a;
}

export function periods(items, payments, now, idx) {
  const sod = startOfDay(now), ms = monthStart(now), lms = monthStart(now, -1);
  const withExp = (a, f, t) => { a.expenses = expensesIn(payments, f, t, idx); a.net = a.profit - a.expenses; return a; };
  const today = withExp(aggregate(items, sod, now + 1), sod, now + 1);
  const yesterday = withExp(aggregate(items, sod - DAY, sod), sod - DAY, sod);
  const mtd = withExp(aggregate(items, ms, now + 1), ms, now + 1);
  const elapsed = Math.max((now - ms) / DAY, 1), k = daysInMonth(now) / elapsed;
  const forecast = {};
  for (const [key, v] of Object.entries(mtd)) forecast[key] = typeof v === 'number' && key !== 'margin' ? v * k : v;
  const last = withExp(aggregate(items, lms, ms), lms, ms);
  const fmt = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent' });
  const monthName = t => new Date(t).toLocaleDateString('ru-RU', { month: 'long', timeZone: 'Asia/Tashkent' });
  return [
    { key: 'today', name: 'Сегодня', sub: fmt(now), v: today },
    { key: 'yesterday', name: 'Вчера', sub: fmt(sod - DAY), v: yesterday },
    { key: 'mtd', name: cap(monthName(now)), sub: `1–${dayOfMonth(now)}`, v: mtd },
    { key: 'forecast', name: 'Прогноз', sub: monthName(now), v: forecast, forecast: true },
    { key: 'last', name: cap(monthName(lms)), sub: 'прошлый месяц', v: last },
  ];
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Net profit in equal steps (an hour, a day or a week) from «from» to «to»: sales of each step minus Uzum's
// expenses dated in it, so the bars add up to the period's net profit. No steps after «to».
export const HOUR = 3600000;
export function series(items, payments, from, to, step, idx) {
  const n = Math.max(1, Math.ceil((to - from) / step));
  const out = Array.from({ length: n }, (_, i) => ({ t: from + i * step, end: Math.min(to, from + (i + 1) * step), profit: 0, revenue: 0, units: 0, orders: 0 })), seen = new Set();
  for (const it of items || []) {
    if (!live(it)) continue;
    const m = itemMoney(it);
    if (m.date === null || m.date < from || m.date >= to) continue;
    const o = out[Math.floor((m.date - from) / step)];
    if (o) { o.profit += m.profit; o.revenue += m.revenue; o.units += m.qty; const id = it.orderId ?? it.id; if (m.qty && !seen.has(id)) { seen.add(id); o.orders++; } }
  }
  if (payments) for (const r of expenseRows(payments, from, to, idx)) { const o = out[Math.floor((r.t - from) / step)]; if (o) o.profit -= r.cost; }
  return out;
}
export const daily = (items, from, days, payments, idx) => series(items, payments, from, from + days * DAY, DAY, idx);

// The most frequent cause; on a tie a named cause wins over «не указал причину».
export function topCause(causes) {
  const vague = k => /не указал|не указана|^—$/i.test(k);
  return Object.entries(causes || {}).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1] || vague(a[0]) - vague(b[0]))[0] || null;
}
// Sales per SKU, keyed by it._key (a matched SKU is skuKey(skuId)). On real Uzum data a returned or cancelled
// order is a CANCELED row with amountReturns: with dateIssued the buyer got it and gave it back (a return),
// without it the order was cancelled before pick-up. Both are counted here; money comes from live rows only.
// issued — everything the buyers got: what stayed sold and what came back. The share of returns is counted from it.
export function perSku(items, from, to) {
  const map = new Map();
  for (const it of items || []) {
    const date = toMs(it.date ?? it.dateIssued);
    if (date === null || date < from || date >= to) continue;
    const k = it._key || 'p' + it.productId;
    if (!map.has(k)) map.set(k, { key: k, sku: it._sku || null, img: (it._sku && it._sku.image) || it._img || imgOf(it.productImage), title: (it._sku && it._sku.title) || it.productTitle || 'Товар', variant: it._sku ? it._sku.variant : (it.skuCharValue || it.skuTitle || ''), units: 0, issued: 0, revenue: 0, commission: 0, logistics: 0, payout: 0, purchase: 0, profit: 0, returns: 0, returnsValue: 0, cancels: 0, causes: {}, cancelCauses: {}, noPurchase: false });
    const s = map.get(k), cause = it.returnCause || 'Причина не указана';
    if (!live(it)) {
      const n = num(it.amountReturns) || 0; if (!n) continue;
      if (it.dateIssued) { s.issued += n; s.returns += n; s.returnsValue += unitPrice(it) * n; s.causes[cause] = (s.causes[cause] || 0) + n; }
      else { s.cancels += n; s.cancelCauses[cause] = (s.cancelCauses[cause] || 0) + n; }
      continue;
    }
    const m = itemMoney(it);
    s.units += m.qty; s.issued += m.qty; s.revenue += m.revenue; s.commission += m.commission; s.logistics += m.logistics; s.payout += m.payout;
    s.purchase += m.purchase; s.profit += m.profit; s.returns += m.ret; s.returnsValue += m.returnsValue; s.noPurchase = s.noPurchase || m.noPurchase;
    if (m.ret) s.causes[cause] = (s.causes[cause] || 0) + m.ret;
  }
  return map;
}

// The price a sale actually happens at. The card price in Uzum is often the crossed-out one, and promotions move
// the real price a lot (one ring: 90 000 in the card, sold at 90 000, 39 000 and 9 900 within a week). So the
// economics of one sale use the average real price of the last 30 days, then the last sale's price, then the card.
// Two things are surer than the average: a price the seller set in Hisob (until new sales come), and a recent sale
// at the very price the card shows now — then the price has changed and the old promo sales no longer apply.
export function priceNow(sku, stats, now = Date.now()) {
  if (sku.setPrice) return sku.setPrice;
  const recent = sku.salePrice > 0 && sku._sDate && now - sku._sDate <= 14 * DAY;
  if (recent && sku.price > 0 && Math.abs(sku.price - sku.salePrice) <= sku.salePrice * 0.01) return sku.salePrice;
  if (stats && stats.units > 0 && stats.revenue > 0) return stats.revenue / stats.units;
  return sku.salePrice || sku.price;
}
// Commission per sale: the share Uzum took over 30 days applied to that price.
export function commissionUnit(sku, stats, price = priceNow(sku, stats)) {
  if (price === null || price === undefined) return null;
  if (stats && stats.revenue > 0) return price * stats.commission / stats.revenue;
  const c = sku.commissionRaw;
  if (c === null || c === undefined) return null;
  return c <= 1 ? price * c : c <= 100 ? price * c / 100 : c;
}
// stats: the SKU's sales over «days» days (the «30 дней» period: 29 full days and today so far).
// own: units in the seller's own warehouse. FBS goods lie there as well, so of the two numbers the larger one is taken.
export function unitEconomics(sku, stats, days = 30, own = 0) {
  const purchase = purchaseOf(sku, null), price = priceNow(sku, stats);
  const comm = commissionUnit(sku, stats, price);
  const logi = stats && stats.units ? stats.logistics / stats.units : null;
  // sales per day: the seller's own last 30 days, as on the pages; Uzum's avgdsales only when nothing sold
  const perDay = stats && stats.units > 0 ? stats.units / days : (sku.avgd || 0);
  const stock = sku.stockFbo + Math.max(sku.stockFbs, own);
  const unit = price !== null && price !== undefined && purchase !== null && comm !== null ? price - purchase - comm - (logi || 0) : null;
  return { price, listPrice: sku.price, purchase, comm, logi, unit, margin: unit !== null && price ? unit / price * 100 : null, perDay, stock, days: perDay > 0 ? stock / perDay : null };
}
export function abc(statsMap) {
  const rows = [...statsMap.values()].filter(r => r.revenue > 0).sort((a, b) => b.revenue - a.revenue);
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  let acc = 0; const out = new Map();
  for (const r of rows) { const before = acc / total; acc += r.revenue; out.set(r.key, before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C'); }
  return out;
}

// Largest-remainder rounding so shares always add up to 100.
export function pctRound(values) {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map(v => v / total * 100), fl = raw.map(Math.floor);
  let left = 100 - fl.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - fl[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { fl[i]++; left--; } });
  return fl;
}

// Money typed by people or exported from Excel: "12 500", "12,500", "1.250.000", "12500,50".
export function money(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').replace(/[\s\u00a0\u202f']/g, '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const seps = s.match(/[.,]/g) || [];
  if (seps.length > 1) {
    const last = s.search(/[.,][^.,]*$/), tail = s.slice(last + 1);
    s = new Set(seps).size > 1 && tail.length !== 3 ? s.slice(0, last).replace(/[.,]/g, '') + '.' + tail : s.replace(/[.,]/g, '');
  } else if (seps.length === 1) {
    const [a, b] = s.split(/[.,]/);
    s = b.length === 3 ? a + b : a + '.' + b;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// ---------------- the seller's own costs, stock money, reorder dates ----------------
// Costs Uzum does not know about (rent, wages, tax). Kinds: month — a sum per calendar month, spread evenly over its
// days; once — a single payment on its day; pct — a share of revenue. «from»/«to» are Tashkent midnights, «to» is the
// last day of the cost (or null). shop — a shop id, or 'all' for the whole business.
function jsonStore(key, empty) {
  let v = null;
  return {
    all() { if (v === null) { try { v = JSON.parse(localStorage.getItem(key) || 'null') ?? empty; } catch { v = empty; } } return v; },
    save(next) { localStorage.setItem(key, JSON.stringify(next)); v = next; },
  };
}
const costStore = jsonStore('hisob.costs', []);
export const costs = {
  all: () => (Array.isArray(costStore.all()) ? costStore.all() : []),
  put(c) { const l = this.all(); costStore.save(l.some(x => x.id === c.id) ? l.map(x => (x.id === c.id ? c : x)) : l.concat(c)); },
  remove(id) { costStore.save(this.all().filter(x => x.id !== id)); },
};
// One cost over [from, to). A day counts whole, today included: rent for the day is due whatever the hour.
// revenueOf(from, to, shop) gives the revenue a percentage is taken from.
export function costIn(c, from, to, revenueOf) {
  const f = Math.max(from, c.from), t = Math.min(startOfDay(to - 1) + DAY, c.to === null || c.to === undefined ? Infinity : startOfDay(c.to) + DAY);
  if (c.kind === 'once') return c.from >= from && c.from < to ? c.amount : 0;
  if (t <= f) return 0;
  if (c.kind === 'pct') return revenueOf(f, Math.min(t, to), c.shop) * c.amount / 100;
  let sum = 0;
  for (let m = monthStart(f); m < t; m = monthStart(m, 1)) sum += c.amount * (Math.min(t, monthStart(m, 1)) - Math.max(f, m)) / DAY / daysInMonth(m);
  return sum;
}

// Return on the money put into goods: what is left from a sale (or a period) in percent of the purchase price.
export const roi = (profit, purchase) => (profit === null || profit === undefined || !(purchase > 0) ? null : profit / purchase * 100);

// When to order again: the stock has to last until the supplier delivers. lead — days from the order to the shelf,
// cover — for how many days of sales to order. days: how long the stock lasts (unitEconomics).
export function reorder(e, { lead, cover }, now = Date.now()) {
  if (!e || !(e.perDay > 0) || e.days === null) return null;
  const wait = Math.floor(e.days - lead), date = startOfDay(now) + Math.max(0, wait) * DAY;
  const qty = Math.max(1, Math.round(e.perDay * cover));
  return { date, due: wait <= 0, gap: Math.max(0, Math.ceil(lead - e.days)), qty, cost: e.purchase === null ? null : qty * e.purchase };
}

// Money lying in stock. Slow stock: nothing sold for 30 days, or at today's pace it lasts longer than SLOW_DAYS.
export const SLOW_DAYS = 180;
export function stockMoney(sku, e, units30) {
  if (!e || !(e.stock > 0)) return null;
  const idle = !units30;
  return { stock: e.stock, value: e.purchase === null ? null : e.stock * e.purchase, idle, slow: idle || (e.days !== null && e.days > SLOW_DAYS) };
}

// One sale for the free calculator: every share in percent of the price. Prices round up to 100 sum.
export function quote({ price, purchase, commission = 0, logistics = 0, other = 0, tax = 0 }) {
  const share = (commission + tax) / 100, fixed = purchase + logistics + other;
  const at = m => (share + m < 1 ? Math.ceil(fixed / (1 - share - m) / 100 - 1e-9) * 100 : null);
  const unit = price > 0 ? price * (1 - share) - fixed : null;
  return { unit, commission: price * commission / 100, tax: price * tax / 100, margin: unit === null ? null : unit / price * 100, roi: roi(unit, purchase), even: at(0), m20: at(0.2), m30: at(0.3) };
}

// ---------------- supply invoices, losses, own warehouse ----------------
// Uzum's published rules (seller.uzum.uz/manual, read in Dec 2026): a claim about acceptance goes within 30 days;
// every unit accepted with a discrepancy costs 2 500 sum; a loss by Uzum's fault is paid back as the goods' value minus
// the commission, within 60 days of the claim, and the claim has to be for 500 000 sum or more.
export const CLAIM = { days: 30, fine: 2500, answer: 60, min: 500000 };

// Invoice rows name a SKU by its title; whether their id is the SKU id is not documented, so an id counts only when the
// product's name agrees with it.
export function invoiceFinder(skus) {
  const byTitle = new Map(), byId = new Map((skus || []).map(s => [String(s.skuId), s]));
  for (const s of skus || []) for (const t of new Set([s.skuFullTitle, s.skuTitle].filter(Boolean).map(norm))) byTitle.set(t, byTitle.has(t) && byTitle.get(t) !== s ? null : s);
  return (id, skuTitle, productTitle) => {
    const t = byTitle.get(norm(skuTitle)); if (t && (!productTitle || norm(t.title) === norm(productTitle) || norm(t.skuFullTitle) === norm(skuTitle))) return t;
    const s = byId.get(String(id)); return s && productTitle && norm(s.title) === norm(productTitle) ? s : null;
  };
}
const slotOf = r => { if (!r || /^CANCEL/i.test(r.status || '')) return null; const s = Array.isArray(r.timeSlots) ? r.timeSlots[0] : r, from = s ? toMs(s.timeFrom) : null; return from === null ? null : { from, to: toMs(s.timeTo) }; };
// One supply invoice. Totals are the sums of its rows when there are rows, so a number and its breakdown agree.
export function supplyInvoice(inv, find) {
  const st = inv.invoiceStatus || {}, value = String(st.value || inv.status || '').toUpperCase(), accepted = toMs(inv.dateAccepted);
  const canceled = /CANCEL|REJECT/.test(value), done = !canceled && (accepted !== null || value === 'ACCEPTED');
  const lines = (inv.productForInvoiceDto || []).flatMap(p => (p.skuForInvoiceDtoList && p.skuForInvoiceDtoList.length ? p.skuForInvoiceDtoList : [p]).map(x => {
    const sku = find(x.id, x.skuTitle, p.productTitle), sent = num(x.quantityToStock) || 0, got = done ? num(x.quantityAccepted) || 0 : num(x.quantityAccepted);
    return { sku, title: (sku && sku.title) || p.productTitle || x.skuTitle || 'Товар', variant: sku ? sku.variant || sku.code : x.skuTitle && x.skuTitle !== p.productTitle ? x.skuTitle : '', sent, got, diff: done ? got - sent : 0, purchase: purchaseOf(sku, x) };
  }));
  const sum = f => lines.reduce((a, l) => a + (f(l) || 0), 0), sent = lines.length ? sum(l => l.sent) : num(inv.totalToStock) || 0, got = lines.length ? sum(l => l.got) : num(inv.totalAccepted) || 0;
  const short = lines.length ? sum(l => Math.max(0, -l.diff)) : done ? Math.max(0, sent - got) : 0, extra = lines.length ? sum(l => Math.max(0, l.diff)) : done ? Math.max(0, got - sent) : 0;
  return { id: inv.id, num: inv.invoiceNumber ?? inv.id, shopId: inv.shopId, created: toMs(inv.dateCreated), accepted, until: accepted === null ? null : accepted + CLAIM.days * DAY, status: st.text || value.toLowerCase() || '—', value, done, canceled, open: !done && !canceled,
    stock: (inv.stock && (inv.stock.title || inv.stock.address)) || '', slot: slotOf(inv.timeSlotReservation), lines, sent, got, short, extra, fine: (short + extra) * CLAIM.fine,
    shortCost: lines.some(l => l.diff < 0 && l.purchase === null) || (short && !lines.length) ? null : sum(l => Math.max(0, -l.diff) * (l.purchase || 0)) };
}

// What Uzum pays back for one lost or damaged unit: the average sale price of 30 days (90 if there were no sales, then the
// last price, then the card's price) minus the commission. rows — the SKU's own finance rows. Returned sales do not count.
export function compensation(sku, rows, now = Date.now()) {
  const sales = (rows || []).filter(it => live(it)).map(it => ({ ...itemMoney(it), price: unitPrice(it) })).filter(m => m.qty > 0 && !m.ret && m.price > 0 && m.date !== null && m.date <= now).sort((a, b) => b.date - a.date);
  const of = (list, basis) => { const q = list.reduce((s, m) => s + m.qty, 0), v = list.reduce((s, m) => s + m.revenue, 0), c = list.reduce((s, m) => s + m.commission, 0); return { basis, value: v / q, commission: c / q, unit: Math.max(0, Math.round((v - c) / q)) }; };
  for (const d of [30, 90]) { const l = sales.filter(m => m.date >= now - d * DAY); if (l.length) return of(l, d); }
  if (sales.length) return of(sales.slice(0, 1), 'last');
  if (!(sku.price > 0)) return null;
  const c = commissionUnit(sku, null, sku.price);
  return c === null || c === undefined ? null : { basis: 'card', value: sku.price, commission: c, unit: Math.max(0, Math.round(sku.price - c)) };
}

const claimStore = jsonStore('hisob.claims', []);
export const claims = {
  all: () => (Array.isArray(claimStore.all()) ? claimStore.all() : []),
  put(c) { const l = this.all(); claimStore.save(l.some(x => x.id === c.id) ? l.map(x => (x.id === c.id ? c : x)) : l.concat(c)); },
  remove(id) { claimStore.save(this.all().filter(x => x.id !== id)); },
};
// Units already named in a claim that was not refused. kind: 'missing' | 'defected'.
export const claimed = (skuId, kind, list = claims.all()) => list.filter(c => c.state !== 'refused').flatMap(c => c.items).filter(i => String(i.skuId) === String(skuId) && i.kind === kind).reduce((s, i) => s + i.qty, 0);

// The seller's own warehouse, kept in this browser: { items: { skuId: units }, log: [{ t, id, d, q, why }], shipped: [invoice ids] }.
const ownStore = jsonStore('hisob.ownstock', {});
export const ownStock = {
  all() { const v = ownStore.all() || {}; return { items: v.items || {}, log: v.log || [], shipped: v.shipped || [] }; },
  get(id) { return this.all().items[String(id)] || 0; },
  // changes: [{ id, d }] adds or takes, [{ id, set }] a recount. Never below zero. Returns how many units really moved.
  move(changes, why, shipped = null, now = Date.now()) {
    const v = this.all(), items = { ...v.items }, log = []; let moved = 0;
    for (const c of changes) {
      const id = String(c.id), was = items[id] || 0, q = Math.max(0, Math.round(c.set ?? was + c.d));
      if (q) items[id] = q; else delete items[id];
      if (q !== was) { log.push({ t: now, id, d: q - was, q, why }); moved += Math.abs(q - was); }
    }
    ownStore.save({ items, log: log.concat(v.log).slice(0, 300), shipped: shipped === null ? v.shipped : v.shipped.concat(String(shipped)) });
    return moved;
  },
};
