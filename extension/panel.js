// The small Hisob panel on Uzum Market pages: what was read here and the «Следить» button. It lives in its own shadow
// tree at the corner of the page and touches nothing of Uzum's.
(() => {
  const fs = v => (typeof v === 'number' ? Math.round(v).toLocaleString('ru-RU').replace(/\s/g, '\u00a0') : '—');
  const pl = (n, a, b, c) => { n = Math.abs(n) % 100; const m = n % 10; return n > 10 && n < 20 ? c : m === 1 ? a : m >= 2 && m <= 4 ? b : c; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent' }) + ', ' + new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
  const send = async (cmd, args) => { try { const r = await chrome.runtime.sendMessage({ cmd, args }); return r && r.ok ? r.v : null; } catch { return null; } };
  const LOGO = '<svg width="18" height="20" viewBox="7 6 18 20" aria-hidden="true"><rect x="7" y="6" width="5" height="20" rx=".9" fill="#fff"/><rect x="20" y="14" width="5" height="12" rx=".9" fill="#fff"/><circle cx="16" cy="17.25" r="3.25" fill="#F0AE4B"/></svg>';
  const CSS = `:host{all:initial}*{box-sizing:border-box}
.p{position:fixed;left:16px;bottom:16px;z-index:2147483000;width:292px;max-width:calc(100vw - 32px);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","Segoe UI",Inter,Roboto,sans-serif;color:#17181C;background:rgba(252,252,254,.88);-webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8);border:1px solid rgba(23,24,28,.12);border-radius:14px;box-shadow:0 1px 3px rgba(20,24,40,.1),0 14px 44px rgba(20,24,40,.2);padding:10px 14px 14px;animation:in .34s cubic-bezier(.22,.9,.24,1)}
@keyframes in{from{opacity:0;transform:translateY(10px) scale(.96)}}@media (prefers-reduced-motion:reduce){.p,.f{animation:none!important}}
.h{display:flex;align-items:center;gap:9px}.m{width:28px;height:28px;flex:none;border-radius:8px;background:#1C3CB2;display:flex;align-items:center;justify-content:center}.m svg{width:14px;height:15px}
.h b{flex:1;font-size:14px;font-weight:600}button,a{font:inherit;cursor:pointer}
.x{width:32px;height:32px;margin-right:-6px;flex:none;border:0;border-radius:8px;background:transparent;color:#62656C;font-size:17px;line-height:1}.x:hover{background:rgba(23,24,28,.06);color:#17181C}
.b{margin-top:6px;display:flex;flex-direction:column;gap:5px}.r{display:flex;justify-content:space-between;gap:12px}.r span{color:#62656C}.r b{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
.g{color:#14764A}.s{color:#62656C;font-size:12.5px}.a{display:flex;gap:8px;margin-top:8px}
.a button,.a a{flex:1;min-height:36px;display:flex;align-items:center;justify-content:center;border-radius:9px;border:0;padding:0 12px;font-weight:500;text-decoration:none;font-size:14px;white-space:nowrap;transition:filter .14s}.a button:hover,.a a:hover{filter:brightness(1.08)}
.pri{background:#1C3CB2;color:#fff}.on{background:rgba(28,60,178,.09);color:#1C3CB2}.gh{background:#fff;color:#17181C;box-shadow:0 0 0 1px rgba(23,24,28,.14),0 1px 1.5px rgba(23,24,28,.07)}.gh:hover{filter:brightness(.97)!important}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid rgba(74,108,224,.45);outline-offset:1px}
details{border-top:1px solid rgba(23,24,28,.1);padding-top:6px}summary{cursor:pointer;color:#43464D;font-weight:500;font-size:13px}
.v{max-height:180px;overflow:auto;margin-top:6px;display:grid;grid-template-columns:1fr auto auto;gap:3px 12px;font-size:13px;font-variant-numeric:tabular-nums}.v span:nth-child(3n+2),.v span:nth-child(3n){text-align:right}.v i{font-style:normal;color:#62656C;font-size:12px}
.f{position:fixed;left:16px;bottom:16px;z-index:2147483000;width:44px;height:44px;border-radius:13px;border:0;background:#1C3CB2;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(20,24,40,.25);animation:in .3s cubic-bezier(.22,.9,.24,1)}`;
  let host = null, root = null, cur = null, folded = null, open = false;
  function draw() {
    if (!cur) { if (host) host.remove(); host = null; return; }
    if (!host || !host.isConnected) { host = document.createElement('div'); host.id = 'hisob-panel'; root = host.attachShadow({ mode: 'closed' }); document.documentElement.append(host); }
    root.innerHTML = `<style>${CSS}</style>${folded ? `<button class="f" data-a="unfold" aria-label="Открыть панель Hisob" title="Hisob">${LOGO}</button>` : body()}`;
    root.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', act));
    const d = root.querySelector('details'); if (d) { d.open = open; d.addEventListener('toggle', () => { open = d.open; }); }
  }
  const row = (a, b, c = '') => `<div class="r"><span>${a}</span><b class="${c}">${b}</b></div>`;
  function body() {
    const { kind, value: v, mine, home, tracked } = cur, L = v.looks || [], last = L[L.length - 1], prev = L[L.length - 2];
    let title = 'Hisob', rows = '', act = '';
    if (kind === 'product') {
      const own = mine.includes(v.id), stock = Object.values(last.s).reduce((a, x) => a + (x[0] || 0), 0); let sold = 0;
      if (prev) for (const id in last.s) if (prev.s[id] && prev.s[id][0] !== null && last.s[id][0] !== null) sold += Math.max(0, prev.s[id][0] - last.s[id][0]);
      title = own ? 'Это ваш товар' : v.tracked ? 'Вы следите за товаром' : 'Hisob запомнил товар';
      rows = row('Остаток', `${fs(stock)} шт`) + (last.w ? row('Покупателей за неделю', fs(last.w)) : '') + (prev ? row('Ушло со склада', `${fs(sold)} шт`, sold ? 'g' : '') + `<span class="s">с ${when(prev.t)}</span>` : '<span class="s">Загляните сюда завтра: Hisob посчитает, сколько продали.</span>');
      const ids = Object.keys(last.s); if (ids.length > 1) rows += `<details><summary>${ids.length} ${pl(ids.length, 'вариант', 'варианта', 'вариантов')}</summary><div class="v"><i>Вариант</i><i style="text-align:right">Цена</i><i style="text-align:right">Остаток</i>${ids.map(id => `<span>${esc(v.names[id] || id)}</span><span>${fs(last.s[id][1])}</span><span>${fs(last.s[id][0])}</span>`).join('')}</div></details>`;
      if (!own) act = follow(v);
    } else if (kind === 'shop') {
      title = v.tracked ? 'Вы следите за магазином' : 'Hisob запомнил магазин';
      rows = row('Заказов всего', fs(last.o)) + (prev ? row('Новых заказов', '+' + fs(Math.max(0, last.o - prev.o)), 'g') + `<span class="s">с ${when(prev.t)}</span>` : '<span class="s">Загляните сюда завтра: Hisob покажет, сколько новых заказов.</span>');
      act = follow(v);
    } else {
      const d = v.days[v.days.length - 1], p = Object.keys(d.items).map(Number).sort((a, b) => a - b), at = list => p.filter(i => list.includes(d.items[i][0]));
      const my = at(mine), riv = at(tracked), ads = p.filter(i => d.items[i][4]).length;
      title = `Запомнили ${p.length} ${pl(p.length, 'товар', 'товара', 'товаров')} из выдачи`;
      rows = (mine.length ? row('Ваши места', my.length ? my.slice(0, 5).join(', ') : `нет в первых ${p.length}`, my.length ? 'g' : '') : '') + (tracked.length ? row('Места конкурентов', riv.length ? riv.slice(0, 5).join(', ') : `нет в первых ${p.length}`) : '') + row('Из них реклама', `${fs(ads)} из ${fs(p.length)}`) + '<span class="s">Листайте дальше или жмите «Показать ещё» — запомним и следующие.</span>';
    }
    return `<section class="p" aria-label="Hisob"><div class="h"><span class="m">${LOGO}</span><b>${title}</b><button class="x" data-a="fold" aria-label="Свернуть" title="Свернуть">–</button></div><div class="b">${rows}</div><div class="a">${act}<a class="gh" href="${esc(home)}" target="_blank" rel="noopener" title="Открыть «Конкуренты» в Hisob">В Hisob</a></div></section>`;
  }
  const follow = v => `<button class="${v.tracked ? 'on' : 'pri'}" data-a="follow" aria-pressed="${v.tracked}">${v.tracked ? '✓ Слежу' : 'Следить'}</button>`;
  async function act(e) {
    const a = e.currentTarget.dataset.a;
    if (a === 'fold' || a === 'unfold') { folded = a === 'fold'; draw(); send('folded', { on: folded }); return; }
    const v = await send('track', { kind: cur.kind, id: cur.value.id, on: !cur.value.tracked }); if (v && cur && cur.value.id === v.id) { cur.value = { ...cur.value, tracked: v.tracked }; draw(); }
  }
  let turn = 0;
  window.addEventListener('message', async e => {
    const m = e.data; if (e.source !== window || e.origin !== location.origin || !m || m.hisob !== 'look') return;
    const k = ++turn; if (!m.look) { cur = null; draw(); return; }
    const r = await send('look', { look: m.look }); if (k !== turn) return;
    if (r) { if (folded === null) folded = r.folded; if (!cur || cur.value.id !== r.value.id) open = false; } cur = r; draw();
  });
})();
