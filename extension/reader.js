// Reads what an open Uzum Market page already holds in memory and hands it to the extension.
// It makes no requests, opens nothing, presses nothing and changes nothing on the page: no page open — nothing read.
// Buyers' names and review texts are not read.
(() => {
  if (window.__hisobReader) return; window.__hisobReader = true;
  const un = v => (v && typeof v === 'object' && v.__v_isRef ? v.value : v);
  const n = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const amount = p => n(p && typeof p === 'object' ? p.amount : p);
  const small = u => (typeof u === 'string' ? u.replace(/t_product_\d+_(high|low)/, 't_product_240_low') : '');
  const text = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '');

  // The storefront has two builds: product, category and shop pages (Vue 3 / Nuxt) and search (Vue 2).
  function nuxt() {
    const el = document.querySelector('#__nuxt'), app = el && el.__vue_app__; if (!app) return null;
    const g = app.config.globalProperties, pinia = g.$pinia && g.$pinia.state && g.$pinia.state.value;
    return { pinia: pinia || {}, data: (app.$nuxt && app.$nuxt.payload && app.$nuxt.payload.data) || {} };
  }
  let v2 = null, last = null;
  function vuex() {
    if (!v2 || !v2.isConnected) v2 = [...document.body.querySelectorAll('div')].slice(0, 40).find(e => e.__vue__) || null;
    const st = v2 && v2.__vue__.$root && v2.__vue__.$root.$store; return st ? st.state : null;
  }

  function product(x) {
    const m = location.pathname.match(/\/product\/(?:.*-)?(\d+)\/?$/), pdp = x && x.pinia.pdp; if (!m || !pdp) return null;
    const p = un(pdp.product), list = un(pdp.skuList);
    if (!p || String(p.id) !== m[1] || !Array.isArray(list) || !list.length) return null; // the previous product is still in memory
    const shop = p.seller || {}, cat = p.category || {}, title = un(pdp.localizableTitle), ph = p.photos && p.photos[0];
    const skus = list.map(s => {
      const pb = s.priceBlock || {};
      return { id: n(s.id), name: (s.characteristics || []).map(c => c && c.value && text(c.value.text)).filter(Boolean).join(', '), stock: n(s.availableAmount),
        price: amount(pb.sellerPrice) ?? n(s.ghostSellPrice) ?? amount(pb.sellPrice) ?? n(s.purchasePrice), card: amount(pb.sellPrice) ?? n(s.purchasePrice), full: amount(pb.fullPrice) ?? n(s.fullPrice),
        type: text((s.stock && s.stock.type) || (s.sellerDeliveryDate && s.sellerDeliveryDate.stockType)) };
    }).filter(s => s.id);
    if (!skus.length || skus.every(s => s.stock === null && s.price === null)) return null;
    // «N человек купили на этой неделе» is only on the screen
    const week = [...document.querySelectorAll('[data-test-id="text__product-banner"]')].map(e => text(e.textContent)).find(t => /недел|hafta/i.test(t)) || '';
    return { kind: 'product', id: p.id, title: text((title && title.titleRu) || p.title), url: location.origin + location.pathname, img: small(ph && (ph.low || ph.high)), orders: n(p.ordersAmount), rating: n(p.rating), reviews: n(p.feedbackQuantity), week,
      shop: { id: n(shop.id), title: text(shop.title), slug: text(shop.url || shop.link), rating: n(shop.rating) }, cat: { id: n(cat.id), title: text(cat.title) }, skus };
  }

  function shop(x) {
    const m = location.pathname.match(/\/shop\/([^/]+)/); if (!m || !x) return null;
    const s = un(x.data['search:shop-page_seller-info:' + decodeURIComponent(m[1])]); if (!s || !n(s.id) || n(s.orders) === null) return null;
    const plp = x.pinia.productListPage, u = plp && un(plp.unitData);
    return { kind: 'shop', id: s.id, title: text(s.title), slug: text(s.link), url: `${location.origin}/${location.pathname.split('/')[1]}/shop/${m[1]}`, orders: s.orders, reviews: n(s.reviews), rating: n(s.rating), goods: u && !filtered(plp.sidebarFilter) ? n(u.totalProducts) : null };
  }

  const filtered = f => { f = un(f) || {}; return !!(f.selectedFilters && String(f.selectedFilters).length) || !!f.sorting; };
  // Places in the results count only in Uzum's own order: with a sort or a filter on, nothing is remembered.
  const PLAIN = /^(query|currentPage|utm_.*|needsCorrection|gclid|yclid|fbclid)$/;
  function list(x) {
    const path = location.pathname, q = new URLSearchParams(location.search), search = /\/search\/?$/.test(path), cat = path.match(/\/category\/(?:.*-)?(\d+)\/?$/);
    if (!search && !cat) return null;
    if ([...q.keys()].some(k => !PLAIN.test(k) && q.get(k))) return null;
    const st = x ? null : vuex(), box = x ? x.pinia.productListPage : st && st.filters && st.filters.initData; if (!box || filtered(box.sidebarFilter)) return null;
    const u = un(box.unitData); let items = u && u.products; if (!Array.isArray(items) || !items.length) return null;
    const words = text(q.get('query')); if (search && !words) return null;
    const cur = un(u.currentCategory) || {}; if (cat && cur.id && String(cur.id) !== cat[1]) return null; // still the previous category
    const page = Math.max(1, parseInt(q.get('currentPage'), 10) || 1), size = n(+un(box.pagesize)) || (search ? 48 : 24);
    // after «Показать ещё» one build keeps only the new page, the other the whole list
    const offset = items.length > size ? 0 : (page - 1) * size;
    // the address changes before the goods arrive: the old page's goods must not be written down as the new page's
    if (un(box.isLoading) === true) return null;
    const ids = items.map(p => p.productId + ':' + p.skuGroupId).join(), key = search ? words.toLowerCase() : cat[1];
    if (last && last.key === key && last.offset !== offset && last.ids === ids) return null;
    last = { key, offset, ids };
    return { kind: 'list', type: search ? 'search' : 'category', key, title: search ? words : text(cur.title) || document.title.split(/ от | dan /)[0].slice(0, 80), url: location.origin + path + (search ? '?query=' + encodeURIComponent(words) : ''), total: n(u.totalProducts), offset,
      items: items.slice(0, 240).map(p => ({ id: n(p.productId), title: text(p.title), price: amount(p.prices && p.prices.seller) ?? amount(p.prices && p.prices.sell), rating: n(p.feedback && p.feedback.rating), reviews: n(p.feedback && p.feedback.quantity), ad: !!(p.promotion && (p.promotion.bidId || p.promotion.advCpoId)), img: small(p.photos && p.photos[0]) })).filter(p => p.id) };
  }

  // A page is sent once it has settled (two equal looks in a row) and again only when it changes.
  let was = '', sent = '';
  function look() {
    if (document.visibilityState !== 'visible') return;
    let o = null; try { const x = nuxt(); o = product(x) || shop(x) || list(x); } catch { /* the page is changing or Uzum rebuilt it */ }
    const sig = o ? JSON.stringify(o) : '';
    if (sig && sig === was && sig !== sent) { sent = sig; window.postMessage({ hisob: 'look', look: o }, location.origin); }
    if (!sig && was) window.postMessage({ hisob: 'look', look: null }, location.origin);
    was = sig;
  }
  setInterval(look, 1000); look();
})();
