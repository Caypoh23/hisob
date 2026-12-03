// Uzum Seller API client. All calls go through the Hisob proxy (server.py locally, or the
// Supabase Edge Function in production): the Uzum API does not allow browser calls from other sites.
const BASE = (window.HISOB_PROXY || '').replace(/\/$/, '');

export const auth = {
  get token() { return localStorage.getItem('hisob.token') || ''; },
  set token(v) { v ? localStorage.setItem('hisob.token', v) : localStorage.removeItem('hisob.token'); },
};

export class ApiError extends Error {
  constructor(status, data, path) {
    const msg = (data && (data.message || data.error || (data.errors && data.errors[0] && (data.errors[0].message || data.errors[0].code)))) || (typeof data === 'string' ? data.slice(0, 200) : '');
    super(`${status} ${msg || ''}`.trim());
    this.status = status; this.data = data; this.path = path;
  }
}

function qs(query) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach(x => p.append(k, x)); else p.append(k, v);
  }
  const s = p.toString();
  return s ? '?' + s : '';
}

async function uz(path, { method = 'GET', query, body } = {}) {
  let r;
  try {
    r = await fetch(`${BASE}/uzum${path}${qs(query)}`, {
      method,
      headers: { Authorization: auth.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(0, 'Нет связи с сервером Hisob', path);
  }
  const text = await r.text();
  let data = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* plain text */ }
  if (!r.ok) throw new ApiError(r.status, data, path);
  if (data && typeof data === 'object' && !Array.isArray(data) && 'payload' in data) {
    if ((data.payload === null || data.payload === undefined) && data.errors && data.errors.length) throw new ApiError(r.status, data, path);
    return data.payload;
  }
  return data;
}

const arr = x => Array.isArray(x) ? x : [];

export const api = {
  shops: async () => arr(await uz('/v1/shops')),

  async products(shopId) {
    const out = [];
    for (let page = 0; page < 40; page++) {
      const d = await uz(`/v1/product/shop/${shopId}`, { query: { size: 100, page, filter: 'ALL' } });
      const list = arr(d && d.productList);
      out.push(...list.map(p => ({ ...p, _shopId: shopId })));
      const total = d && d.totalProductsAmount;
      if (list.length < 100 || (total && out.length >= total)) break;
    }
    return out;
  },

  async fbsOrders(shopIds, status = 'CREATED') {
    const out = [];
    for (let page = 0; page < 20; page++) {
      const d = await uz('/v2/fbs/orders', { query: { shopIds, status, page, size: 50 } });
      const list = arr(d && d.orders);
      out.push(...list);
      if (list.length < 50) break;
    }
    return out;
  },

  confirmOrder: id => uz(`/v1/fbs/order/${id}/confirm`, { method: 'POST' }),

  // Finance orders. The docs do not say whether dates are seconds or milliseconds (FBS uses seconds),
  // so try seconds first and remember what worked.
  async finance(shopIds, fromMs, toMs) {
    const pref = localStorage.getItem('hisob.finUnit');
    const units = pref === 'ms' ? ['ms', 's'] : ['s', 'ms'];
    let last = [];
    for (const u of units) {
      const f = u === 's' ? Math.floor(fromMs / 1000) : fromMs, t = u === 's' ? Math.floor(toMs / 1000) : toMs;
      const out = [];
      for (let page = 0; page < 60; page++) {
        const d = await uz('/v1/finance/orders', { query: { shopIds, dateFrom: f, dateTo: t, page, size: 100, group: false } });
        const list = arr(d && d.orderItems);
        out.push(...list);
        if (list.length < 100 || (d.totalElements && out.length >= d.totalElements)) break;
      }
      if (out.length) { localStorage.setItem('hisob.finUnit', u); return out; }
      last = out;
    }
    return last;
  },

  async expenses(shopIds, fromMs, toMs) {
    const out = [];
    for (let page = 0; page < 20; page++) {
      const d = await uz('/v1/finance/expenses', { query: { shopIds, dateFrom: Math.floor(fromMs / 1000), dateTo: Math.floor(toMs / 1000), page, size: 100 } });
      const list = arr(d && d.payments);
      out.push(...list);
      if (list.length < 100) break;
    }
    return out;
  },

  sendPrice: (shopId, productId, skuList) => uz(`/v1/product/${shopId}/sendPriceData`, { method: 'POST', body: { productId, skuList } }),

  async ai(system, messages) {
    let r;
    try {
      r = await fetch(`${BASE}/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth.token }, body: JSON.stringify({ system, messages, max_tokens: 1200 }) });
    } catch { throw new ApiError(0, 'Нет связи с сервером Hisob', '/ai'); }
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new ApiError(r.status, (data && data.error && (data.error.message || data.error)) || data, '/ai');
    return (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
  },
};
