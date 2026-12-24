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

  const int = t => { const m = String(t || '').replace(/[\s\u00a0\u202f]/g, '').match(/\d+/); return m ? +m[0] : null; };

  // A card on the screen. After «Показать ещё» a category keeps only its first goods in memory, the rest are only here.
  // Its two prices: with the seller's discount the second one is the old price, with Uzum's card discount — the seller's.
  function fromCard(a) {
    const q = k => { const e = a.querySelector(`[data-test-id="product-card__${k}"]`); return e ? e.textContent : ''; }, href = a.getAttribute('href') || '', m = href.match(/\/product\/(?:[^?]*-)?(\d+)(?:\?|$)/); if (!m) return null;
    const now = int(q('actual-price')), old = int(q('old-price')), pct = int((a.textContent.match(/↓\s*(\d+)\s*%/) || [])[1]), isOld = old && pct > 1 && Math.abs((1 - now / old) * 100 - pct) <= 1.5;
    const rt = [...a.querySelectorAll('[data-test-id="product-card__rating"]')].map(e => e.textContent.trim()), r = rt.map(t => t.match(/^\d(?:[.,]\d)?$/)).find(Boolean), rv = rt.map(t => t.match(/\(([\d\s\u00a0]+)/)).find(Boolean), img = a.querySelector('img');
    return { id: +m[1], sku: int((href.match(/skuId=(\d+)/) || [])[1]), title: text(a.title), price: old && !isOld ? old : now, rating: r ? parseFloat(r[0].replace(',', '.')) : null, reviews: rv ? int(rv[1]) : null, ad: /Реклама|Reklama/.test(a.textContent), img: small(img && img.src) };
  }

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
    const u = un(box.unitData); const items = u && u.products; if (!Array.isArray(items) || !items.length) return null;
    const words = text(q.get('query')); if (search && !words) return null;
    const cur = un(u.currentCategory) || {}; if (cat && cur.id && String(cur.id) !== cat[1]) return null; // still the previous category
    const page = Math.max(1, parseInt(q.get('currentPage'), 10) || 1), size = n(+un(box.pagesize)) || (search ? 48 : 24);
    // after «Показать ещё» one build keeps only the new page, the other the whole list
    const goods = items.map(p => ({ id: n(p.productId), sku: n(p.skuId), title: text(p.title), price: amount(p.prices && p.prices.seller) ?? amount(p.prices && p.prices.sell), rating: n(p.feedback && p.feedback.rating), reviews: n(p.feedback && p.feedback.quantity), ad: !!(p.promotion && (p.promotion.bidId || p.promotion.advCpoId)), img: small(p.photos && p.photos[0]) }));
    // a category: the order is taken from the screen, exact numbers from memory where they are there
    if (x) {
      const cards = [...document.querySelectorAll('a.product-card')].map(fromCard).filter(Boolean), known = new Map(goods.map(p => [p.id + ':' + p.sku, p]));
      if (cards.length) goods.splice(0, goods.length, ...cards.map(c => known.get(c.id + ':' + c.sku) || c));
    }
    // the list may hold several pages («Показать ещё»), the address names the last of them
    const offset = Math.max(0, page - Math.ceil(goods.length / size)) * size;
    // the address changes before the goods arrive: the old page's goods must not be written down as the new page's
    if (un(box.isLoading) === true) return null;
    const ids = goods.map(p => p.id + ':' + p.sku).join(), key = search ? words.toLowerCase() : cat[1];
    if (last && last.key === key && last.offset !== offset && last.ids === ids) return null;
    last = { key, offset, ids };
    return { kind: 'list', type: search ? 'search' : 'category', key, title: search ? words : text(cur.title) || document.title.split(/ от | dan /)[0].slice(0, 80), url: location.origin + path + (search ? '?query=' + encodeURIComponent(words) : ''), total: n(u.totalProducts), offset,
      items: goods.filter(p => p.id).slice(0, 240).map(({ sku, ...p }) => p) };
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
