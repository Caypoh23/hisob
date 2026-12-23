// Uzum Seller API client. All calls go through the Hisob proxy (server.py locally, or the
// Supabase Edge Function online): the Uzum API does not allow browser calls from other sites.
const BASE = (window.HISOB_PROXY || '').replace(/\/$/, '');
export const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

export const auth = {
  get token() { return localStorage.getItem('hisob.token') || ''; },
  set token(v) { v ? localStorage.setItem('hisob.token', v) : localStorage.removeItem('hisob.token'); },
};

export class ApiError extends Error {
  constructor(status, data, path) {
    const e0 = data && typeof data === 'object' && Array.isArray(data.errors) ? data.errors[0] : null;
    const msg = (data && typeof data === 'object' && ((e0 && (e0.message || e0.code)) || (typeof data.message === 'string' && data.message) || (typeof data.error === 'string' && data.error) || (data.error && data.error.message)))
      || (typeof data === 'string' ? data.slice(0, 200) : '');
    super(`${status} ${msg || ''}`.trim());
    this.status = status; this.data = data; this.path = path; this.code = (e0 && e0.code) || ''; this.detail = msg || ''; this.daily = !!(data && data.daily);
  }
}

function qs(query) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null || v === '') continue;
    p.append(k, Array.isArray(v) ? v.join(',') : v); // Uzum: shopIds=12345,67890
  }
  const s = p.toString();
  return s ? '?' + s : '';
}

// Uzum limits requests per second and per day (X-RateLimit-* headers). Requests wait in one queue and start
// at least `gap` ms apart; the gap and the number in flight follow Uzum's headers. A 429 doubles the gap and
// the request is retried; when the daily limit is used up there is no point retrying.
const RL = { base: 600, gap: 600, conc: 2, active: 0, next: 0, waiting: [], epoch: 0, done: 0, dayLeft: null, dayLimit: null, rate: null, burst: null };
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const limits = RL;
export let onProgress = null;
export const setProgress = f => { onProgress = f; };
async function slot(epoch) {
  await new Promise(res => { const go = () => { RL.active++; res(); }; RL.active < RL.conc ? go() : RL.waiting.push(go); });
  const now = Date.now(), wait = RL.next - now;
  RL.next = Math.max(now, RL.next) + RL.gap;
  if (wait > 0) await sleep(wait);
  if (epoch !== RL.epoch) { release(); throw new ApiError(-1, 'отменено', ''); }
}
function release() { RL.active--; const next = RL.waiting.shift(); if (next) next(); }
function learn(h) {
  const rate = Number(h.get('X-RateLimit-Replenish-Rate')), burst = Number(h.get('X-RateLimit-Burst-Capacity'));
  const left = h.get('X-RateLimit-Remaining-Per-Day'), lim = h.get('X-RateLimit-Limit-Per-Day');
  if (rate > 0) { RL.rate = rate; RL.base = Math.ceil(1000 / rate) + 60; }
  if (burst > 0) { RL.burst = burst; RL.conc = Math.max(1, Math.min(3, burst)); }
  if (left !== null && left !== '' && Number.isFinite(Number(left))) RL.dayLeft = Number(left);
  if (lim !== null && lim !== '' && Number.isFinite(Number(lim))) RL.dayLimit = Number(lim);
}
// Drops everything still waiting in the queue (another shop load, logout).
export const cancelPending = () => { RL.epoch++; };

async function uz(path, { method = 'GET', query, body } = {}) {
  const epoch = RL.epoch;
  for (let attempt = 0; ; attempt++) {
    await slot(epoch);
    let r, text;
    try {
      r = await fetch(`${BASE}/uzum${path}${qs(query)}`, {
        method,
        headers: { Authorization: auth.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      text = await r.text();
    } catch (e) {
      release();
      if (method === 'GET' && attempt < 2) { await sleep(800 * (attempt + 1)); continue; }
      throw new ApiError(0, 'Нет связи с сервером Hisob', path);
    }
    release();
    learn(r.headers);
    if (r.status === 429) {
      RL.gap = Math.min(Math.max(RL.gap, RL.base) * 2, 5000);
      if (RL.dayLeft === 0) throw new ApiError(429, { daily: true }, path);
      // A write is retried only on 429: then Uzum did not take it.
      if (attempt < 8) { const ra = Number(r.headers.get('Retry-After')); await sleep(Math.max(ra > 0 ? Math.min(ra, 30) * 1000 : 0, RL.gap)); continue; }
    } else {
      RL.gap = Math.max(RL.base, Math.round(RL.gap * 0.9));
      if (method === 'GET' && [502, 503, 504].includes(r.status) && attempt < 3) { await sleep(1000 * (attempt + 1)); continue; } // a 5xx on a write may already have happened
    }
    RL.done++; if (onProgress) onProgress(RL.done, RL.waiting.length + RL.active);
    let data = text;
    try { data = text ? JSON.parse(text) : null; } catch { /* plain text */ }
    if (!r.ok) throw new ApiError(r.status, data, path);
    if (data && typeof data === 'object' && !Array.isArray(data) && 'payload' in data) {
      if ((data.payload === null || data.payload === undefined) && data.errors && data.errors.length) throw new ApiError(r.status, data, path);
      return data.payload;
    }
    return data;
  }
}

const arr = x => Array.isArray(x) ? x : [];
// A finance row carries a dozen photo sizes (most of its weight); one small photo is enough.
const lean = it => {
  if (!it || !it.productImage) return it;
  const { productImage, ...rest } = it, ph = productImage.photo || {}, v = ph['80'] || ph['120'] || ph['240'] || Object.values(ph)[0];
  return { ...rest, _img: rest._img || (v && (v.high || v.low)) || '' };
};

// Pages through a list. With a total, the rest of the pages load in parallel (through the limiter above).
async function paged(get, list, total, { size, max }) {
  const first = await get(0);
  const out = [...list(first)];
  const t = Number(total(first)) || 0;
  if (t && out.length && t > out.length) {
    // the server may give fewer rows per page than asked; the limit is max pages of the asked size
    const per = out.length, pages = Math.ceil(t / per), n = Math.min(pages, Math.ceil(max * size / per));
    const rest = await Promise.all(Array.from({ length: n - 1 }, (_, i) => get(i + 1)));
    rest.forEach(d => out.push(...list(d)));
    out.truncated = pages > n;
  } else if (!t && out.length >= size) {
    for (let p = 1; ; p++) {
      if (p >= max) { out.truncated = true; break; }
      const l = list(await get(p)); out.push(...l);
      if (l.length < size) break;
    }
  }
  return out;
}

// Dates for finance are not documented as seconds or milliseconds. Rows carry milliseconds, so try that
// first, fall back to seconds, and remember what worked.
async function byUnit(key, order, fetchWith) {
  const pref = localStorage.getItem(key);
  const units = pref ? [pref, ...order.filter(u => u !== pref)] : order;
  let last = null, err = null;
  for (const u of units) {
    let out;
    try { out = await fetchWith(u); } catch (e) { if (e.status === 400) { err = e; continue; } throw e; } // a date in the wrong unit can be rejected
    if (out.length) { localStorage.setItem(key, u); return out; }
    last = last || out;
  }
  if (!last && err) throw err;
  return last || [];
}
const conv = (ms, u) => u === 's' ? Math.floor(ms / 1000) : Math.floor(ms);

export const api = {
  shops: async () => arr(await uz('/v1/shops')),

  products: shopId => paged(
    page => uz(`/v1/product/shop/${shopId}`, { query: { size: 1000, page, filter: 'ALL' } }),
    d => arr(d && d.productList).map(p => ({ ...p, _shopId: shopId })), d => d && d.totalProductsAmount, { size: 1000, max: 10 }),

  // One tab can need several statuses; history tabs only look back `days` days (dates in seconds, per the docs).
  async fbsOrders(shopIds, statuses, days) {
    const q = days ? { dateFrom: Math.floor((Date.now() - days * 86400000) / 1000), dateTo: Math.floor(Date.now() / 1000) } : {};
    const lists = await Promise.all([].concat(statuses).map(status => paged(
      page => uz('/v2/fbs/orders', { query: { shopIds, status, page, size: 50, ...q } }),
      d => arr(d && d.orders), d => d && d.totalAmount, { size: 50, max: 20 })));
    const out = lists.flat();
    out.truncated = lists.some(l => l.truncated);
    return out;
  },

  confirmOrder: id => uz(`/v1/fbs/order/${encodeURIComponent(id)}/confirm`, { method: 'POST' }),

  // reason: OUT_OF_STOCK | OUT_OF_PACKAGE | OUT_OF_TIME | OTHER
  cancelOrder: (id, reason, comment) => uz(`/v1/fbs/order/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: { reason, ...(comment ? { comment } : {}) } }),
  // PDF labels in base64. size: LARGE (58×40 mm) | BIG (43×25 mm)
  label: async (id, size) => { const d = await uz(`/v1/fbs/order/${encodeURIComponent(id)}/labels/print`, { query: { size } }); return (d && d.document) || []; },

  finance: (shopIds, fromMs, toMs) => byUnit('hisob.finUnit', ['ms', 's'], u => paged(
    page => uz('/v1/finance/orders', { query: { shopIds, dateFrom: conv(fromMs, u), dateTo: conv(toMs, u), page, size: 1000, group: false } }),
    d => arr(d && d.orderItems).map(lean), d => d && d.totalElements, { size: 1000, max: 60 })),

  expenses: (shopIds, fromMs, toMs) => byUnit('hisob.expUnit', [localStorage.getItem('hisob.finUnit') || 's', 's', 'ms'].filter((u, i, a) => a.indexOf(u) === i), u => paged(
    page => uz('/v1/finance/expenses', { query: { shopIds, dateFrom: conv(fromMs, u), dateTo: conv(toMs, u), page, size: 1000 } }),
    d => arr(d && d.payments), () => 0, { size: 1000, max: 30 })),

  // Return invoices from Uzum's warehouses to the seller (all shops of the seller, newest first, 50 a page).
  async warehouseReturns(maxPages = 20) {
    const out = [];
    for (let page = 0; page < maxPages; page++) { const l = arr(await uz('/v1/return', { query: { page, size: 50 } })); out.push(...l); if (l.length < 50) break; }
    return out;
  },

  // Supply invoices (FBO) of all shops of the seller with their goods: sent and accepted. Read only, 50 a page.
  async invoices(maxPages = 10) {
    const out = [];
    for (let page = 0; page < maxPages; page++) { const l = arr(await uz('/v1/invoice', { query: { page, size: 50 } })); out.push(...l); if (l.length < 50) return out; }
    out.truncated = true;
    return out;
  },

  sendPrice: (shopId, productId, skuList) => uz(`/v1/product/${encodeURIComponent(shopId)}/sendPriceData`, { method: 'POST', body: { productId, skuList } }),

  // Reviews of one product of the shop (uzum.uz's public reviews through the Hisob proxy): 100 a page, no buyers' names.
  async reviews(shopId, productId, page = 0) {
    let r;
    try { r = await fetch(`${BASE}/reviews/${encodeURIComponent(shopId)}/${encodeURIComponent(productId)}?page=${page}`, { headers: { Authorization: auth.token } }); } catch { throw new ApiError(0, 'Нет связи с сервером Hisob', '/reviews'); }
    const text = await r.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    if (!r.ok) throw new ApiError(r.status, data, '/reviews');
    return { reviews: Array.isArray(data && data.reviews) ? data.reviews : [], more: !!(data && data.more) };
  },

  // One round with the assistant. The answer is Anthropic's message: text blocks and tool_use blocks the cabinet runs.
  async ai(system, messages, tools, toolChoice = 'auto') {
    let r;
    try {
      r = await fetch(`${BASE}/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth.token }, body: JSON.stringify({ system, messages, tools, tool_choice: toolChoice, max_tokens: 3000 }) });
    } catch { throw new ApiError(0, 'Нет связи с сервером Hisob', '/ai'); }
    const text = await r.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    if (!r.ok) throw new ApiError(r.status, data, '/ai');
    return data && typeof data === 'object' ? data : { content: [{ type: 'text', text: String(data || '') }] };
  },
};

// Telegram bot (online version only; server.py answers «not configured»). The key goes in Authorization, as for Uzum.
async function tgCall(path, body) {
  let r;
  try {
    r = await fetch(`${BASE}/tg/${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: auth.token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError(0, 'Нет связи с сервером Hisob', '/tg/' + path); }
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  if (!r.ok) throw new ApiError(r.status, data, '/tg/' + path);
  return data && typeof data === 'object' ? data : {};
}
export const tgApi = {
  status: () => tgCall('status'), // { configured, bot, linked, name, prefs, lastRun, error }
  link: (body = {}) => tgCall('link', body), // { prefs?, purchase? } → { code, bot, url }
  prefs: body => tgCall('prefs', body), // { prefs?, purchase? }
  test: () => tgCall('test', {}),
  unlink: () => tgCall('unlink', {}),
};
