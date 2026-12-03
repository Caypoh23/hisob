// Turns raw Uzum data into the numbers the cabinet shows. Every figure on screen comes from here.
export const DAY = 86400000;
export const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const monthStart = (t, add = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + add, 1).getTime(); };
export const daysInMonth = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
export const toMs = v => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') { const n = Number(v); return Number.isFinite(n) ? toMs(n) : Date.parse(v); }
  return v < 1e12 ? v * 1000 : v;
};

// Purchase prices the seller entered in Hisob (manual or Excel) win over Uzum's.
export const purchaseOverrides = {
  all() { try { return JSON.parse(localStorage.getItem('hisob.purchase') || '{}'); } catch { return {}; } },
  get(skuId) { const v = this.all()[skuId]; return v === undefined ? null : v; },
  setMany(map) { localStorage.setItem('hisob.purchase', JSON.stringify({ ...this.all(), ...map })); },
};

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null));

export function normSkus(cards) {
  const out = [];
  for (const c of cards || []) {
    for (const s of c.skuList || []) {
      if (s.archived) continue;
      const commissionRaw = num(s.commission) ?? num(c.commission);
      out.push({
        skuId: s.skuId, productId: c.productId, shopId: c._shopId,
        title: c.title || s.productTitle || 'Товар', variant: s.skuTitle && s.skuTitle !== c.title ? s.skuTitle : '',
        code: s.sellerItemCode || s.article || s.barcode || String(s.skuId), barcode: s.barcode ? String(s.barcode) : '',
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

export function purchaseOf(sku, item) {
  const o = sku ? purchaseOverrides.get(sku.skuId) : (item ? purchaseOverrides.get(item.skuId) : null);
  if (o !== null) return o;
  if (sku && sku.purchaseUzum) return sku.purchaseUzum;
  if (item && num(item.purchasePrice)) return num(item.purchasePrice);
  return null;
}

// One finance row → money. Assumption (check on «Подключения → Данные»): sellerPrice is per unit,
// commission / logisticDeliveryFee / sellerProfit are totals for the row.
export function itemMoney(it, skuMap) {
  const qty = num(it.amount) || 0, ret = num(it.amountReturns) || 0, price = num(it.sellerPrice) || 0;
  const revenue = price * qty, commission = num(it.commission) || 0, logistics = num(it.logisticDeliveryFee) || 0;
  const payout = num(it.sellerProfit) ?? (revenue - commission - logistics);
  const p = purchaseOf(skuMap && skuMap.get(it.skuId), it);
  const cost = p === null ? 0 : p * Math.max(0, qty - ret);
  return { qty, ret, revenue, commission, logistics, returnsValue: price * ret, payout, purchase: cost, noPurchase: p === null, profit: payout - cost, date: toMs(it.date ?? it.dateIssued) };
}

const live = it => it.status !== 'CANCELED';

export function aggregate(items, skuMap, from, to) {
  const a = { revenue: 0, commission: 0, logistics: 0, returnsValue: 0, purchase: 0, payout: 0, profit: 0, units: 0, returns: 0, orders: new Set(), noPurchaseUnits: 0 };
  for (const it of items) {
    if (!live(it)) continue;
    const m = itemMoney(it, skuMap);
    if (m.date === null || m.date < from || m.date >= to) continue;
    a.revenue += m.revenue; a.commission += m.commission; a.logistics += m.logistics; a.returnsValue += m.returnsValue;
    a.purchase += m.purchase; a.payout += m.payout; a.profit += m.profit; a.units += m.qty; a.returns += m.ret;
    if (m.noPurchase) a.noPurchaseUnits += m.qty;
    a.orders.add(it.orderId);
  }
  a.orderCount = a.orders.size; delete a.orders;
  a.margin = a.revenue ? a.profit / a.revenue * 100 : null;
  return a;
}

export function expensesIn(payments, from, to) {
  let s = 0;
  for (const p of payments || []) {
    const t = toMs(p.dateService ?? p.dateCreated);
    if (t === null || t < from || t >= to) continue;
    s += Math.abs(num(p.paymentPrice) ?? num(p.amount) ?? 0);
  }
  return s;
}

export function periods(items, skuMap, payments, now) {
  const sod = startOfDay(now), ms = monthStart(now), lms = monthStart(now, -1);
  const withExp = (a, f, t) => { a.expenses = expensesIn(payments, f, t); a.net = a.profit - a.expenses; return a; };
  const today = withExp(aggregate(items, skuMap, sod, now + 1), sod, now + 1);
  const yesterday = withExp(aggregate(items, skuMap, sod - DAY, sod), sod - DAY, sod);
  const mtd = withExp(aggregate(items, skuMap, ms, now + 1), ms, now + 1);
  const elapsed = Math.max((now - ms) / DAY, 0.5), k = daysInMonth(now) / elapsed;
  const forecast = {};
  for (const [key, v] of Object.entries(mtd)) forecast[key] = typeof v === 'number' && key !== 'margin' ? v * k : v;
  const last = withExp(aggregate(items, skuMap, lms, ms), lms, ms);
  const fmt = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  const monthName = t => new Date(t).toLocaleDateString('ru-RU', { month: 'long' });
  return [
    { key: 'today', name: 'Сегодня', sub: fmt(now), v: today },
    { key: 'yesterday', name: 'Вчера', sub: fmt(sod - DAY), v: yesterday },
    { key: 'mtd', name: cap(monthName(now)), sub: `1–${new Date(now).getDate()}`, v: mtd },
    { key: 'forecast', name: 'Прогноз', sub: monthName(now), v: forecast, forecast: true },
    { key: 'last', name: cap(monthName(lms)), sub: 'прошлый месяц', v: last },
  ];
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export function daily(items, skuMap, from, days) {
  const out = Array.from({ length: days }, (_, i) => ({ t: from + i * DAY, profit: 0, revenue: 0 }));
  for (const it of items) {
    if (!live(it)) continue;
    const m = itemMoney(it, skuMap);
    if (m.date === null) continue;
    const i = Math.floor((startOfDay(m.date) - from) / DAY);
    if (i >= 0 && i < days) { out[i].profit += m.profit; out[i].revenue += m.revenue; }
  }
  return out;
}

export function perSku(items, skuMap, from, to) {
  const map = new Map();
  for (const it of items) {
    if (!live(it)) continue;
    const m = itemMoney(it, skuMap);
    if (m.date === null || m.date < from || m.date >= to) continue;
    const k = it.skuId;
    if (!map.has(k)) map.set(k, { skuId: k, title: it.productTitle || it.skuTitle || 'Товар', variant: it.skuTitle || '', units: 0, revenue: 0, commission: 0, logistics: 0, payout: 0, purchase: 0, profit: 0, returns: 0, causes: {}, noPurchase: false });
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

export function abc(statsMap) {
  const rows = [...statsMap.values()].sort((a, b) => b.revenue - a.revenue);
  const total = rows.reduce((s, r) => s + r.revenue, 0) || 1;
  let acc = 0; const out = new Map();
  for (const r of rows) { acc += r.revenue; out.set(r.skuId, acc / total <= 0.8 ? 'A' : acc / total <= 0.95 ? 'B' : 'C'); }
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
