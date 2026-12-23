// Reads what the opened page of uzum.uz already holds and tells page.js about it. It asks Uzum for nothing and opens nothing:
// a page that the seller has not opened stays unknown.
(() => {
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const nuxt = () => { const a = document.querySelector('#__nuxt'), app = a && a.__vue_app__; return app ? app.$nuxt || app.config.globalProperties.$nuxt : null; };
  const place = () => location.pathname.replace(/^\/(ru|uz)(?=\/)/, '');
  const key = p => { const m = /images\.uzum\.uz\/([\w-]+)\//.exec(typeof p === 'string' ? p : ''); return m ? m[1] : (p && p.photoKey) || ''; };

  function product(nx) {
    const s = (nx.$pinia && nx.$pinia.state.value) || {}, box = s.pdp || {}, p = box.product;
    if (!p || !num(p.id) || !new RegExp(`\\D${p.id}$`).test(place().replace(/\/$/, '')) || box.loading || !(box.skuList || []).length) return null;
    const skus = Object.fromEntries(box.skuList.map(k => [k.id, num(k.availableAmount) || 0])), low = box.skuList.filter(k => num(k.purchasePrice) > 0).sort((a, b) => a.purchasePrice - b.purchasePrice)[0];
    const lines = (s['pdp:merchandising'] || {}).banners, said = (Array.isArray(lines) ? lines : []).map(b => /^\s*(\d[\d\s]*)\D*купил/.exec(String((b && b.label) || ''))).find(Boolean);
    // no such line on a Russian page means that nobody bought this week; on an Uzbek one the text is another, so it stays unknown
    const week = said ? Number(said[1].replace(/\D/g, '')) : Array.isArray(lines) && !location.pathname.startsWith('/uz') ? 0 : null;
    const c = p.category || {}, sh = p.seller || {};
    return { kind: 'product', id: p.id, title: p.title || box.productTitle, price: low ? low.purchasePrice : null, full: low ? num(low.fullPrice) : null, reviews: num(p.feedbackQuantity), rating: num(p.rating), photo: key((p.photos || [])[0]),
      cat: num(c.id), path: (c.parentList || []).map(x => [x.id, x.title]), orders: num(p.ordersAmount), week, skus, shop: num(sh.id) ? { id: sh.id, title: sh.title, url: sh.url || sh.link } : null };
  }
  function tree(root) {
    const out = [], walk = (c, up, deep) => { if (!c || !num(c.id) || deep > 15) return; out.push([c.id, up, c.title_ru || c.title, num(c.productAmount) || 0]); for (const x of c.children || []) walk(x, c.id, deep + 1); };
    walk(root, null, 0); return out;
  }
  function list(nx) {
    const data = nx.payload.data, k = Object.keys(data).find(x => x.startsWith(`search:make-search_data-${location.pathname}-`) && x.endsWith('-items')), v = k && data[k]; if (!v || !(v.products || []).length) return [];
    const slug = (/^\/shop\/([^/]+)/.exec(place()) || [])[1], sh = slug && data[`search:shop-page_seller-info:${decodeURIComponent(slug)}`], c = v.category || v.currentCategory || {};
    const goods = v.products.map(p => ({ id: p.productId, title: p.title, price: num(((p.prices || {}).sell || {}).amount), full: num(((p.prices || {}).full || {}).amount), reviews: num((p.feedback || {}).quantity), rating: num((p.feedback || {}).rating), photo: key((p.photos || [])[0]) }));
    const out = [{ kind: 'list', cat: slug ? null : num(c.id), shop: sh ? num(sh.id) : null, total: num(v.totalProducts), goods }];
    if (sh && num(sh.id)) out.push({ kind: 'shop', id: sh.id, title: sh.title, url: sh.link, orders: num(sh.orders) });
    // with a filter on, the numbers of goods in the tree are of that filter only
    if (!slug && v.categoryTree && [...new URLSearchParams(location.search).keys()].every(q => q === 'currentPage' || q.startsWith('utm_'))) out.push({ kind: 'tree', cats: v.categoryTree.category });
    return out;
  }

  const told = new Map();
  setInterval(() => {
    let got = [];
    try { const nx = nuxt(); if (!nx) return; got = /^\/product\//.test(place()) ? [product(nx)] : /^\/(category|shop)\//.test(place()) ? list(nx) : []; } catch { return; }
    for (const d of got) {
      if (!d) continue;
      const mark = d.kind === 'tree' ? location.pathname : JSON.stringify([d.id, d.price, d.week, d.orders, d.cat, d.skus, (d.goods || []).map(g => [g.id, g.price])]);
      if (told.get(d.kind) === mark) continue; told.set(d.kind, mark);
      window.postMessage({ hisob: 'page', d: d.kind === 'tree' ? { ...d, cats: tree(d.cats) } : d }, location.origin);
    }
  }, 1000);
})();
