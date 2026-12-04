// Turns raw Uzum data into the numbers the cabinet shows. Every figure on screen comes from here.
// Days and months follow Tashkent time (UTC+5, no daylight saving), like the Uzum cabinet.
export const DAY = 86400000;
export const TZ_OFF = 5 * 3600000;
const ymd = t => { const d = new Date(t + TZ_OFF); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
export const startOfDay = t => Math.floor((t + TZ_OFF) / DAY) * DAY - TZ_OFF;
export const monthStart = (t, add = 0) => { const [y, m] = ymd(t); return Date.UTC(y, m + add, 1) - TZ_OFF; };
export const daysInMonth = t => { const [y, m] = ymd(t); return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); };
export const dayOfMonth = t => ymd(t)[2];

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
        image: s.previewImage || c.previewImg || c.image || '',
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
export function attachSkus(items, idx) {
  let matched = 0;
  for (const it of items || []) {
    const s = resolveSku(it, idx);
    it._sku = s;
    it._key = s ? skuKey(s.skuId) : 'p' + (it.productId ?? '') + '|' + norm(it.skuTitle || it.skuCharValue || it.productTitle || '');
    if (s) matched++;
  }
  return matched;
}

export function purchaseOf(sku, item) {
  const o = sku ? purchaseOverrides.get(sku.skuId) : null;
  if (o !== null) return o;
  if (sku && sku.purchaseUzum) return sku.purchaseUzum;
  if (item && num(item.purchasePrice)) return num(item.purchasePrice);
  return null;
}

// One finance row → money. Assumption (check on «Подключения → Данные из Uzum»): sellerPrice is per unit;
// commission, logisticDeliveryFee and sellerProfit are totals for the row; cancelled units are not sold.
export function itemMoney(it) {
  const qty = Math.max(0, (num(it.amount) || 0) - (num(it.cancelled) || 0)), ret = Math.min(qty, num(it.amountReturns) || 0), price = num(it.sellerPrice) || 0;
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

// Uzum expenses: storage, fines and other services. Cancelled and refunded payments do not count;
// an INCOME payment is money back to the seller.
export function expenseRows(payments, from, to) {
  const out = [];
  for (const p of payments || []) {
    if (p.status === 'CANCELED' || p.status === 'REFUNDED') continue;
    const t = toMs(p.dateService ?? p.dateCreated);
    if (t === null || t < from || t >= to) continue;
    const v = Math.abs(num(p.paymentPrice) ?? 0);
    out.push({ t, name: p.name || p.source || '—', source: p.source || '', cost: p.type === 'INCOME' ? -v : v });
  }
  return out.sort((a, b) => b.t - a.t);
}
export const expensesIn = (payments, from, to) => expenseRows(payments, from, to).reduce((s, r) => s + r.cost, 0);

export function periods(items, payments, now) {
  const sod = startOfDay(now), ms = monthStart(now), lms = monthStart(now, -1);
  const withExp = (a, f, t) => { a.expenses = expensesIn(payments, f, t); a.net = a.profit - a.expenses; return a; };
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

export function daily(items, from, days) {
  const out = Array.from({ length: days }, (_, i) => ({ t: from + i * DAY, profit: 0, revenue: 0 }));
  for (const it of items || []) {
    if (!live(it)) continue;
    const m = itemMoney(it);
    if (m.date === null) continue;
    const i = Math.round((startOfDay(m.date) - from) / DAY);
    if (i >= 0 && i < days) { out[i].profit += m.profit; out[i].revenue += m.revenue; }
  }
  return out;
}

// Sales per SKU, keyed by it._key (a matched SKU is skuKey(skuId)).
export function perSku(items, from, to) {
  const map = new Map();
  for (const it of items || []) {
    if (!live(it)) continue;
    const m = itemMoney(it);
    if (m.date === null || m.date < from || m.date >= to) continue;
    const k = it._key || 'p' + it.productId;
    if (!map.has(k)) map.set(k, { key: k, sku: it._sku || null, title: (it._sku && it._sku.title) || it.productTitle || 'Товар', variant: it._sku ? it._sku.variant : (it.skuCharValue || it.skuTitle || ''), units: 0, revenue: 0, commission: 0, logistics: 0, payout: 0, purchase: 0, profit: 0, returns: 0, causes: {}, noPurchase: false });
    const s = map.get(k);
    s.units += m.qty; s.revenue += m.revenue; s.commission += m.commission; s.logistics += m.logistics; s.payout += m.payout;
    s.purchase += m.purchase; s.profit += m.profit; s.returns += m.ret; s.noPurchase = s.noPurchase || m.noPurchase;
    if (m.ret && it.returnCause) s.causes[it.returnCause] = (s.causes[it.returnCause] || 0) + m.ret;
  }
  return map;
}

export function commissionUnit(sku, stats) {
  if (stats && stats.units) return stats.commission / stats.units;
  const c = sku.commissionRaw;
  if (c === null || sku.price === null) return null;
  return c <= 1 ? sku.price * c : c <= 100 ? sku.price * c / 100 : c;
}

export function unitEconomics(sku, stats) {
  const purchase = purchaseOf(sku, null);
  const comm = commissionUnit(sku, stats);
  const logi = stats && stats.units ? stats.logistics / stats.units : null;
  const perDay = sku.avgd || (stats ? stats.units / 30 : 0);
  const stock = sku.stockFbo + sku.stockFbs;
  const unit = sku.price !== null && purchase !== null && comm !== null ? sku.price - purchase - comm - (logi || 0) : null;
  return { purchase, comm, logi, unit, margin: unit !== null && sku.price ? unit / sku.price * 100 : null, perDay, stock, days: perDay > 0 ? stock / perDay : null };
}

// ABC by revenue: A = the items that make the first 80%, B = the next 15%, C = the rest.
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
