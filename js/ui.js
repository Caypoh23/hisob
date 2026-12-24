// Small UI helpers shared by the pages.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const minus = s => s.replace(/^-/, '−').replace(/ -/, ' −');
export const fs = v => (v === null || v === undefined || !Number.isFinite(v)) ? '—' : Math.round(v) === 0 ? '0' : minus(Math.round(v).toLocaleString('ru-RU'));
export const fm = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v)) ? '—' : minus((v / 1e6).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const fp = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v)) ? '—' : minus(v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d })) + '%';
export const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const m = n % 10; return n > 10 && n < 20 ? c : m === 1 ? a : m >= 2 && m <= 4 ? b : c; };
// Times are shown in Tashkent time, like the Uzum cabinet, whatever the device's time zone.
const TZ = { timeZone: 'Asia/Tashkent' };
export const timeHM = t => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', ...TZ });
export const dateDM = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...TZ });
export const dateLong = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...TZ });

const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  bag: 'M5 7h14l1 14H4zM9 10V6a3 3 0 0 1 6 0v4',
  box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  chart: 'M4 20V11M10 20V5M16 20v-6M2 20h20',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  plug: 'M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  key: 'M2.5 21.5l9.6-9.6M8 16l2.5 2.5M5.5 18.5l2 2M19.5 7a4.5 4.5 0 1 1-9 0a4.5 4.5 0 1 1 9 0',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  power: 'M12 2.5v9M18.4 6.6a9 9 0 1 1-12.8 0',
  plus: 'M12 5v14M5 12h14',
  logout: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  check: 'M4 12.5l5 5L20 6.5', x: 'M6 6l12 12M18 6 6 18',
  send: 'M4 12 20 4l-6 16-3-7z', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', more: 'M12 5h.01M12 12h.01M12 19h.01', dots: 'M5 12a.6.6 0 1 0 1.2 0a.6.6 0 1 0-1.2 0M11.4 12a.6.6 0 1 0 1.2 0a.6.6 0 1 0-1.2 0M17.8 12a.6.6 0 1 0 1.2 0a.6.6 0 1 0-1.2 0', back: 'M19 12H5M11 18l-6-6 6-6',
  pin: 'M9 3h6l-1 6 4 3v2H6v-2l4-3zM12 14v7', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7', out: 'M7 17L17 7M9 7h8v8',
  menu: 'M4 7h16M4 12h16M4 17h10', check2: 'M2 12.5l4.5 4.5L15 8.5M9 15.5l1.5 1.5L19 8.5', chevd: 'M6 9l6 6 6-6', redo: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  table: 'M4 5h16v14H4zM4 10h16M10 5v14', window: 'M4 5h16v14H4zM4 9h16', unpin: 'M9 3h6l-1 6 4 3v2H6v-2l4-3zM12 14v7M3 3l18 18',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  down: 'M12 5v14M6 13l6 6 6-6', up: 'M12 19V5M5.5 11.5 12 5l6.5 6.5', bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5',
  truck: 'M2 6h12v10H2zM14 10h4l4 3v3h-8M6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  layers: 'M12 3 2.5 8 12 13l9.5-5zM2.5 12.5 12 17.5l9.5-5M2.5 17 12 22l9.5-5', mega: 'M3 10v4h3l11 5V5L6 10zM20.5 9.5a4 4 0 0 1 0 5M7 14l1.5 6H11l-1.2-4.6',
  chat: 'M21 11.5a8 8 0 0 1-8.2 8 9 9 0 0 1-3.4-.7L4 20l1.4-4.2a7.6 7.6 0 0 1-1-4.3 8 8 0 0 1 8.4-8 8 8 0 0 1 8.2 8z',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', chev: 'M9 6l6 6-6 6',
};
export const ico = (n, s = 20, c = 'currentColor', w = 1.8) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${(P[n] || '').split('M').filter(Boolean).map(d => `<path d="M${d}"></path>`).join('')}</svg>`;
// The logo (tools/brand/build.py): a tall bar — the revenue, a short one — what is left, the bead of an abacus between them.
export const mark = (h = 26) => `<svg class="mark" aria-hidden="true" height="${h}" width="${(h * 0.9).toFixed(1)}" viewBox="7 6 18 20"><rect x="7" y="6" width="5" height="20" rx=".9"/><rect x="20" y="14" width="5" height="12" rx=".9"/><circle class="bead" cx="16" cy="17.25" r="3.25"/></svg>`;
// The assistant's sign: the mark on a round lapis plate, wherever Hisob itself speaks.
export const orb = (s = 36) => `<span class="orb" style="width:${s}px;height:${s}px">${mark(Math.round(s * 0.5))}</span>`;
const WORD = 'M67 0V-720H193V0ZM425 0V-322Q425 -369 401 -393Q377 -417 331 -417Q291 -417 259.5 -399Q228 -381 210.5 -349Q193 -317 193 -275L180 -397Q206 -453 256 -486.5Q306 -520 376 -520Q459 -520 505.5 -473Q552 -426 552 -348V0ZM661 0V-510H787V0ZM1098 10Q992 10 929 -34.5Q866 -79 860 -158H975Q980 -119 1012 -99Q1044 -79 1098 -79Q1147 -79 1171.5 -94.5Q1196 -110 1196 -139Q1196 -160 1182 -173.5Q1168 -187 1129 -196L1047 -215Q963 -233 922.5 -271.5Q882 -310 882 -368Q882 -439 936.5 -479.5Q991 -520 1087 -520Q1182 -520 1239.5 -479.5Q1297 -439 1303 -368H1188Q1183 -399 1156.5 -415Q1130 -431 1084 -431Q1041 -431 1019 -417.5Q997 -404 997 -378Q997 -358 1014 -344.5Q1031 -331 1071 -321L1159 -301Q1234 -284 1272.5 -242Q1311 -200 1311 -143Q1311 -70 1255 -30Q1199 10 1098 10ZM1611 10Q1530 10 1468.5 -24Q1407 -58 1373 -118.5Q1339 -179 1339 -257Q1339 -335 1373 -394Q1407 -453 1468.5 -486.5Q1530 -520 1611 -520Q1693 -520 1754 -486.5Q1815 -453 1849 -394Q1883 -335 1883 -257Q1883 -179 1848.5 -118.5Q1814 -58 1753 -24Q1692 10 1611 10ZM1611 -91Q1651 -91 1683 -111.5Q1715 -132 1733 -169.5Q1751 -207 1751 -258Q1751 -333 1711.5 -376Q1672 -419 1611 -419Q1550 -419 1510 -376Q1470 -333 1470 -258Q1470 -207 1488.5 -169.5Q1507 -132 1538.5 -111.5Q1570 -91 1611 -91ZM2249 10Q2176 10 2129.5 -24.5Q2083 -59 2072 -120L2081 -121V0H1958V-720H2084V-395L2075 -397Q2088 -454 2136.5 -487Q2185 -520 2257 -520Q2325 -520 2375.5 -487.5Q2426 -455 2454 -396Q2482 -337 2482 -257Q2482 -176 2453 -116Q2424 -56 2372 -23Q2320 10 2249 10ZM2217 -94Q2278 -94 2314 -136.5Q2350 -179 2350 -256Q2350 -333 2313.5 -375Q2277 -417 2216 -417Q2156 -417 2119 -374.5Q2082 -332 2082 -255Q2082 -178 2119 -136Q2156 -94 2217 -94Z';
export const wordmark = (h = 22) => `<span class="logo" role="img" aria-label="Hisob">${mark(h)}<svg class="wm" aria-hidden="true" height="${h}" width="${(h * 3.334).toFixed(1)}" viewBox="0 -735 2494 748"><path d="${WORD}"/><circle cx="723.5" cy="-662" r="76"/></svg></span>`;
// The icon of the app: the mark on a lapis plate, the same as in the Dock.
export const appIcon = () => `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="hsp" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2A4DC9"/><stop offset="1" stop-color="#17329C"/></linearGradient></defs><path d="M0 11.2C0 7.28 0 5.32.76 3.82A7.1 7.1 0 0 1 3.82.76C5.32 0 7.28 0 11.2 0h9.6c3.92 0 5.88 0 7.38.76a7.1 7.1 0 0 1 3.06 3.06C32 5.32 32 7.28 32 11.2v9.6c0 3.92 0 5.88-.76 7.38a7.1 7.1 0 0 1-3.06 3.06C26.68 32 24.72 32 20.8 32h-9.6c-3.92 0-5.88 0-7.38-.76a7.1 7.1 0 0 1-3.06-3.06C0 26.68 0 24.72 0 20.8Z" fill="url(#hsp)"/><rect x="7" y="6" width="5" height="20" rx=".9" fill="#fff"/><rect x="20" y="14" width="5" height="12" rx=".9" fill="#fff"/><circle class="bead" cx="16" cy="17.25" r="3.25" fill="#F0AE4B"/></svg>`;
// Product pictures come in two sizes only: 36 in lists, 32 in compact places (chat cards). Any other size snaps to one of them.
export const thumb = (src, size = 40) => {
  const s = size < 40 ? 32 : 36, st = `width:${s}px;height:${s}px`;
  return src ? `<img class="thumb" src="${esc(src)}" alt="" loading="lazy" style="${st}">` : `<span class="thumb" style="${st}">${ico('box', s === 36 ? 17 : 15, 'var(--t3)')}</span>`;
};
// A photo that does not load gives its place to the cube a product without a photo has.
if (typeof document !== 'undefined') document.addEventListener('error', e => {
  const i = e.target; if (!i || i.tagName !== 'IMG') return;
  if (i.classList.contains('thumb')) i.outerHTML = thumb('', i.style.width === '32px' ? 32 : 40); else if (i.closest('.pphoto')) i.outerHTML = ico('box', 32, 'var(--t3)');
}, true);
export const delta = (v, goodUp = true, suffix = '%') => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  if (Math.abs(v) < 0.05) return `<span class="delta flat">→ 0${suffix}</span>`; // no change is neither good nor bad
  const up = v >= 0, good = up === goodUp;
  return `<span class="delta ${good ? 'up' : 'down'}">${up ? '↑' : '↓'} ${fp(Math.abs(v), 1).replace('%', '')}${suffix}</span>`;
};

// Every table sorts by a click on its header. With «state» the page sorts all rows itself (not only the shown ones).
// A data table. Columns: t — header html, r — right-aligned number, title — what the column means, ci — the column's
// index in the full list when some columns are hidden (sorting keeps working), hm — not shown on a phone, w — across
// the whole phone card, drop — may leave when the table is wider than its card (a bigger number leaves earlier), lbl — the
// label of a cell on a phone when the header is html. stack: on a phone each row becomes a card of «label: value»
// lines; mark — rows set apart in a neutral way (hl — the ones to worry about).
const plain = h => String(h).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
// A short word does not hang at the end of a line: «Прибыль / с продажи», never «Прибыль с / продажи».
const glueShort = s => String(s).replace(/(^|[\s(])([А-Яа-яЁё]{1,2}) (?=\S)/g, '$1$2\u00a0');
export function table(cols, rows, { total, cls = '', hl, mark, state, sort, stack = false } = {}) {
  const th = cols.map((c, j) => { const ci = c.ci ?? j, empty = !plain(c.t); return `<th class="${c.r ? 'r' : ''}${c.hm ? ' hm' : ''}${empty ? ' nosort' : ''}" data-col="${ci}"${c.drop ?? (c.hm ? 9 : 0) ? ` data-drop="${c.drop ?? 9}"${c.lbl ? ` data-name="${esc(plain(c.lbl).split(',')[0])}"` : ''}` : ''} ${c.title ? `title="${esc(c.title)}"` : ''} ${sort && sort.col === ci ? `aria-sort="${sort.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${empty ? '<span class="sr">Действия</span>' : glueShort(c.t)}</th>`; }).join('');
  const lab = cols.map(c => esc(c.lbl ?? plain(c.t)));
  const td = (v, j) => `<td class="${cols[j].r ? 'r num' : ''}${cols[j].hm ? ' hm' : ''}${cols[j].w ? ' across' : ''}" data-label="${lab[j]}">${v}</td>`;
  const tr = rows.map((r, i) => `<tr class="${hl && hl(i) ? 'hl' : mark && mark(i) ? 'cur' : ''}">${r.map(td).join('')}</tr>`).join('');
  const tt = total ? `<tfoot><tr class="tot">${total.map(td).join('')}</tr></tfoot>` : '';
  return `<div class="tbl-wrap"><table class="tbl sortable ${stack ? 'stack' : ''} ${cls}" ${state ? `data-state="${state}"` : ''}><thead><tr>${th}</tr></thead><tbody>${tr}</tbody>${tt}</table></div>`;
}
// A table wider than its card first gets tighter (details under a name and beside a price go), then its less important
// columns leave one by one, and a line under the table names them. So the sum, the deadline and the button stay in sight.
const wide = w => w.scrollWidth > w.clientWidth + 1;
function fold(w) {
  const t = w.querySelector(':scope > table'), hs = t && t.tHead ? [...t.tHead.rows[0].cells] : [];
  const show = (i, on) => { for (const r of t.rows) if (r.cells.length === hs.length) r.cells[i].hidden = !on; };
  hs.forEach((h, i) => { if (h.hidden) show(i, true); }); w.classList.remove('tight', 'tighter'); w.style.removeProperty('--nm'); delete w.dataset.cut;
  if (!t || !wide(w)) return;
  w.classList.add('tight'); const gone = [];
  for (const [h, i] of hs.map((x, i) => [x, i]).filter(([x]) => x.dataset.drop).sort((x, y) => y[0].dataset.drop - x[0].dataset.drop)) { if (!wide(w)) break; show(i, false); gone.push(h.dataset.name || plain(h.textContent).split(',')[0]); }
  w.classList.toggle('tighter', wide(w)); // the last step: names get narrower too
  if (gone.length) w.dataset.cut = gone.join(', ');
  // the room that is left goes to the names
  t.style.width = 'max-content'; const free = w.clientWidth - t.offsetWidth - 2; t.style.width = '';
  if (free > 6) w.style.setProperty('--nm', Math.min(320, 160 + free) + 'px');
}
// What still does not fit scrolls sideways: the table becomes a keyboard stop with a name, and the sticky first column
// gets a shadow once the rows move under it.
export function fitTables(root = document) {
  for (const w of root.querySelectorAll('.tbl-wrap')) {
    if (!w.clientWidth) continue; // inside a closed list: measured when it opens
    fold(w); const over = wide(w);
    if (over) { w.tabIndex = 0; w.setAttribute('role', 'region'); const h = w.closest('section') && w.closest('section').querySelector('h2'); w.setAttribute('aria-label', h ? plain(h.textContent) : 'Таблица'); }
    else { w.removeAttribute('tabindex'); w.removeAttribute('role'); w.removeAttribute('aria-label'); }
    w.classList.toggle('sx', w.scrollLeft > 2); w.classList.toggle('fit', !over);
  }
}
document.addEventListener('toggle', e => { if (e.target.open && e.target.querySelector) fitTables(e.target); }, true);
document.addEventListener('scroll', e => { const w = e.target; if (w && w.classList && w.classList.contains('tbl-wrap')) w.classList.toggle('sx', w.scrollLeft > 2); }, true);
// Sorting rows already on the page: numbers by value (spaces, «−», «%», «сум», «шт» understood), the rest by text.
const sortVal = cell => {
  if (!cell) return null;
  if (cell.dataset.v !== undefined && cell.dataset.v !== '') return Number(cell.dataset.v);
  const raw = cell.textContent.trim(), t = raw.replace(/[\s\u00a0]/g, '').replace(/−/g, '-').replace(/,/g, '.');
  if (!t || t === '—' || t === '-') return null;
  const m = t.match(/^[+]?(-?\d+(?:\.\d+)?)(?:%|сум|шт|дн\.?|п\.п\.)?$/i);
  return m ? Number(m[1]) : raw.toLowerCase();
};
export function sortTable(table, idx) {
  const th = table.tHead.rows[0].cells[idx]; if (!th) return;
  const dir = th.getAttribute('aria-sort') === 'descending' ? 'ascending' : 'descending';
  [...table.tHead.rows[0].cells].forEach(x => x.removeAttribute('aria-sort'));
  th.setAttribute('aria-sort', dir);
  const body = table.tBodies[0], rows = [...body.rows].filter(r => !r.classList.contains('tot')), tot = [...body.rows].filter(r => r.classList.contains('tot'));
  const k = dir === 'ascending' ? 1 : -1;
  rows.sort((a, b) => {
    const x = sortVal(a.cells[idx]), y = sortVal(b.cells[idx]);
    if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * k;
    return String(x).localeCompare(String(y), 'ru') * k;
  });
  body.append(...rows, ...tot);
}

// undo: what «Вернуть» does; such a message stays longer, so that there is time to press it.
export function toast(text, ms = 2600, undo = null) {
  document.querySelectorAll('.toast').forEach(t => t.remove()); // one at a time, the newest wins
  const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = text; document.body.appendChild(el);
  const bye = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  if (undo) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Вернуть'; b.addEventListener('click', () => { bye(); undo(); }); el.appendChild(b); ms = Math.max(ms, 7000); }
  setTimeout(bye, ms);
}

export function ask(title, body, buttons) {
  return new Promise(res => {
    const d = document.createElement('dialog');
    d.innerHTML = `<div class="col" style="gap:14px"><h2 class="h2">${title}</h2><div class="t2" style="line-height:1.5">${body}</div><div class="row wrap" style="justify-content:flex-end;gap:10px;margin-top:6px">${buttons.map(b => `<button class="btn ${b.kind || 'ghost'}" data-v="${b.v}">${b.t}</button>`).join('')}</div></div>`;
    document.body.appendChild(d);
    d.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { d.close(); d.remove(); res(b.dataset.v); } });
    d.addEventListener('cancel', () => { d.remove(); res(null); });
    d.showModal();
    const inp = d.querySelector('input'); if (inp) inp.focus();
  });
}

// Money fields (input[data-money]): digits only, grouped by thousands while typing — «95909» reads «95 909».
// The caret stays after the same digit, so editing in the middle works as usual.
export function fmtMoney(el) {
  const before = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/\D/g, '').length;
  const digits = el.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
  const out = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  if (out === el.value) return;
  el.value = out;
  if (document.activeElement === el) { let pos = 0, seen = 0; while (pos < out.length && seen < before) { if (/\d/.test(out[pos])) seen++; pos++; } el.setSelectionRange(pos, pos); }
}
export const moneyFields = root => root.querySelectorAll('input[data-money]').forEach(fmtMoney);
document.addEventListener('input', e => { if (e.target.matches && e.target.matches('input[data-money]')) fmtMoney(e.target); }, true);
// Backspace right after a space (or Delete right before one) removes the digit next to it, not just the space.
document.addEventListener('keydown', e => {
  const el = e.target; if (!el.matches || !el.matches('input[data-money]') || el.selectionStart !== el.selectionEnd) return;
  const i = el.selectionStart, sep = c => c === '\u00a0' || c === ' ';
  if (e.key === 'Backspace' && i > 0 && sep(el.value[i - 1])) el.setSelectionRange(i - 1, i - 1);
  else if (e.key === 'Delete' && sep(el.value[i])) el.setSelectionRange(i + 1, i + 1);
}, true);

// ---------------- tooltips ----------------
// One tooltip for icon-only controls: anything with data-tip, and any button or link that has a title but no visible text
// (its title moves to data-tip on first use, so the browser's own tooltip does not show as well). It appears 350 ms after
// the mouse comes, at once on keyboard focus; it hides on leave, blur, scroll, a click and Escape. Not on touch screens.
// The chart's bars carry their own data-tip and keep their own tooltip.
const TIP_DELAY = 350;
let tipEl = null, tipFor = null, tipWait = null, tipTimer = 0, tipRaf = 0, lastTouch = 0;
const fineHover = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
// words the control shows, not counting a counter badge (a rail item collapsed to its icon still needs its name)
const textLen = el => (el.innerText || '').replace(/\s+/g, '').length;
const visibleText = el => textLen(el) - [...el.querySelectorAll('.badge, .tg-badge')].reduce((n, x) => n + textLen(x), 0) > 0;
function tipTarget(node) {
  const el = node && node.closest ? node.closest('[data-tip], button[title], a[title]') : null;
  if (!el || el.closest('.chart')) return null;
  if (!el.dataset.tip) {
    const t = (el.getAttribute('title') || '').trim();
    if (!t || visibleText(el)) return null; // a control with words of its own keeps its native title
    el.dataset.tip = t; el.dataset.tipAuto = ''; el.removeAttribute('title');
    if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-label', t);
  }
  // a rail item whose label shows again on a wider screen needs no tooltip
  if (el.hasAttribute('data-tip-auto') && visibleText(el)) return null;
  return el.dataset.tip.trim() ? el : null;
}
function tipNode() {
  if (tipEl && tipEl.isConnected) return tipEl;
  tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.id = 'hs-tip'; tipEl.setAttribute('role', 'tooltip'); tipEl.hidden = true;
  document.body.appendChild(tipEl); return tipEl;
}
function placeTip() {
  if (!tipFor || !tipEl) return;
  if (!tipFor.isConnected) { hideTip(); return; }
  const r = tipFor.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight, gap = 8, m = 8;
  let below = r.top - gap - h < m, top = below ? r.bottom + gap : r.top - gap - h;
  if (below && top + h > innerHeight - m) { below = false; top = Math.max(m, r.top - gap - h); }
  const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, m), Math.max(m, document.documentElement.clientWidth - w - m));
  tipEl.style.left = Math.round(left) + 'px'; tipEl.style.top = Math.round(top) + 'px'; tipEl.dataset.place = below ? 'below' : 'above';
}
function follow() { placeTip(); if (tipFor) tipRaf = requestAnimationFrame(follow); }
function showTip(el) {
  clearTimeout(tipTimer);
  if (tipFor && tipFor !== el) hideTip();
  const t = tipNode(), host = el.closest('dialog[open]') || document.body; // inside a modal dialog it has to live in the dialog's top layer
  if (t.parentNode !== host) host.appendChild(t);
  t.textContent = el.dataset.tip; t.hidden = false; tipFor = el; tipWait = null;
  // described by the tooltip, unless it only repeats the control's name
  if ((el.getAttribute('aria-label') || '').trim() !== el.dataset.tip.trim()) {
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    if (!ids.includes(t.id)) el.setAttribute('aria-describedby', [...ids, t.id].join(' '));
  }
  placeTip(); t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  cancelAnimationFrame(tipRaf); tipRaf = requestAnimationFrame(follow);
}
function hideTip() {
  clearTimeout(tipTimer); cancelAnimationFrame(tipRaf); tipWait = null;
  if (tipFor) {
    const ids = (tipFor.getAttribute('aria-describedby') || '').split(/\s+/).filter(x => x && x !== 'hs-tip');
    if (ids.length) tipFor.setAttribute('aria-describedby', ids.join(' ')); else tipFor.removeAttribute('aria-describedby');
  }
  tipFor = null;
  if (tipEl) { tipEl.classList.remove('on'); tipEl.hidden = true; }
}
if (typeof document !== 'undefined') {
  document.addEventListener('touchstart', () => { lastTouch = Date.now(); hideTip(); }, { passive: true, capture: true });
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse' || !fineHover()) return;
    const el = tipTarget(e.target);
    if (!el) { if (tipFor && !tipFor.contains(e.target)) hideTip(); return; }
    if (el === tipFor || el === tipWait) return;
    hideTip(); tipWait = el; tipTimer = setTimeout(() => { if (el.isConnected && el.matches(':hover')) showTip(el); else tipWait = null; }, TIP_DELAY);
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const el = tipFor || tipWait;
    if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) hideTip();
  });
  document.addEventListener('focusin', e => {
    if (Date.now() - lastTouch < 800) return;
    const el = tipTarget(e.target);
    if (el && el === e.target && el.matches(':focus-visible')) showTip(el);
  });
  document.addEventListener('focusout', e => { if (tipFor && e.target === tipFor) hideTip(); });
  document.addEventListener('pointerdown', () => hideTip(), true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && tipFor) hideTip(); }, true);
  addEventListener('scroll', () => { if (tipFor) hideTip(); }, { passive: true, capture: true });
  addEventListener('resize', () => { if (tipFor) hideTip(); });
  addEventListener('hashchange', () => hideTip());
}
