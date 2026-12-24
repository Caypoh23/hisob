// The small Hisob panel on Uzum Market pages: what was read here and the «Следить» button. It lives in its own shadow
// tree at the corner of the page and touches nothing of Uzum's.
(() => {
  const fs = v => (typeof v === 'number' ? Math.round(v).toLocaleString('ru-RU').replace(/\s/g, '\u00a0') : '—');
  const pl = (n, a, b, c) => { n = Math.abs(n) % 100; const m = n % 10; return n > 10 && n < 20 ? c : m === 1 ? a : m >= 2 && m <= 4 ? b : c; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Tashkent' }) + ', ' + new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
  const send = async (cmd, args) => { try { const r = await chrome.runtime.sendMessage({ cmd, args }); return r && r.ok ? r.v : null; } catch { return null; } };
  const LOGO = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2.5" width="4.6" height="19" rx="2.3" fill="#C8F53C"/><path d="M6.3 14.2C6.3 11.2 8.6 9.6 11.6 9.6s5.3 1.6 5.3 4.6v5" stroke="#C8F53C" stroke-width="4.6" fill="none" stroke-linecap="round"/><circle cx="16.9" cy="4.4" r="2.5" fill="#C8F53C"/></svg>';
  const CSS = `:host{all:initial}*{box-sizing:border-box}
.p{position:fixed;left:16px;bottom:16px;z-index:2147483000;width:292px;max-width:calc(100vw - 32px);font:14px/1.45 Inter,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0B0B0D;background:#fff;border:1px solid rgba(11,11,13,.12);border-radius:20px;box-shadow:0 14px 40px rgba(16,16,24,.18);padding:12px 14px 14px}
.h{display:flex;align-items:center;gap:10px}.m{width:30px;height:30px;flex:none;border-radius:9px;background:#0B0B0D;display:flex;align-items:center;justify-content:center}
.h b{flex:1;font-size:14px;font-weight:700}button,a{font:inherit;cursor:pointer}
.x{width:32px;height:32px;flex:none;border:0;border-radius:10px;background:transparent;color:#5F5F68;font-size:18px;line-height:1}.x:hover{background:#EEEEF1}
.b{margin-top:8px;display:flex;flex-direction:column;gap:6px}.r{display:flex;justify-content:space-between;gap:12px}.r span{color:#5F5F68}.r b{font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
.g{color:#3D6B00}.s{color:#5F5F68;font-size:12.5px}.a{display:flex;gap:8px;margin-top:8px}
.a button,.a a{flex:1;min-height:38px;display:flex;align-items:center;justify-content:center;border-radius:999px;border:0;padding:0 12px;font-weight:700;text-decoration:none;font-size:14px;white-space:nowrap}
.pri{background:#0B0B0D;color:#fff}.on{background:rgba(61,107,0,.12);color:#3D6B00}.gh{background:#EEEEF1;color:#0B0B0D}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid #2563EB;outline-offset:2px}
details{border-top:1px solid rgba(11,11,13,.08);padding-top:6px}summary{cursor:pointer;color:#44444C;font-weight:600;font-size:13px}
.v{max-height:180px;overflow:auto;margin-top:6px;display:grid;grid-template-columns:1fr auto auto;gap:3px 12px;font-size:13px;font-variant-numeric:tabular-nums}.v span:nth-child(3n+2),.v span:nth-child(3n){text-align:right}.v i{font-style:normal;color:#5F5F68;font-size:12px}
.f{position:fixed;left:16px;bottom:16px;z-index:2147483000;width:44px;height:44px;border-radius:14px;border:0;background:#0B0B0D;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(16,16,24,.25)}`;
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
