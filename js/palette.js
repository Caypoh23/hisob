// Quick search (⌘K, on Windows Ctrl+K): a page, a product, a period, an action — by name, from any place of the cabinet.
// What does not match anything can be asked: the last line sends the words to the assistant.
import { esc, ico } from './ui.js?v=62';

export const isMac = /mac|iphone|ipad/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
export const KEYS = isMac ? '⌘K' : 'Ctrl K';

const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ‘’'`]/g, '').trim();
// «ghb,skm» typed with the wrong keyboard layout means «прибыль»
const EN = '`qwertyuiop[]asdfghjkl;\'zxcvbnm,.', RU = 'ёйцукенгшщзхъфывапролджэячсмитьбю';
const swap = s => [...s].map(c => { const i = EN.indexOf(c), j = RU.indexOf(c); return i >= 0 ? RU[i] : j >= 0 ? EN[j] : c; }).join('');
// Every word has to be there; a word that starts the name is worth more than one found inside. 0 — no match.
function score(q, text) {
  const t = norm(text); let s = 0;
  for (const w of q.split(/\s+/).filter(Boolean)) { const i = t.indexOf(w); if (i < 0) return 0; s += i === 0 ? 4 : /[\s·,.(«/-]/.test(t[i - 1]) ? 3 : 1; }
  return s;
}
function mark(text, q) {
  const w = q.split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length)[0], t = String(text), i = w ? norm(t).indexOf(w) : -1;
  return i < 0 || norm(t).length !== t.length ? esc(t) : `${esc(t.slice(0, i))}<mark>${esc(t.slice(i, i + w.length))}</mark>${esc(t.slice(i + w.length))}`;
}
// groups: [{ title, items: [{ icon | img, text, sub, right, also — other words it answers to, run }], max }]
function find(groups, raw) {
  const q = norm(raw); if (!q) return groups.filter(g => g.start).map(g => ({ ...g, items: g.items.slice(0, g.start) }));
  const by = x => groups.map(g => {
    const hit = []; for (const it of g.items) { const a = score(x, it.text), b = a ? 0 : score(x, `${it.text} ${it.sub || ''} ${it.also || ''}`); if (a || b) hit.push([a * 10 + b, it]); }
    return { ...g, q: x, best: hit.reduce((m, h) => Math.max(m, h[0]), 0), items: hit.sort((a, b) => b[0] - a[0]).slice(0, g.max || 6).map(h => h[1]) };
  }).filter(g => g.items.length).sort((a, b) => b.best - a.best);
  const res = by(q); return res.length ? res : by(swap(q));
}

let open = null;
export function closePalette() { if (open) { const d = open; open = null; if (d.open) d.close(); d.remove(); } }
// source() → groups; asks(text) — sends the words to the assistant (null: there is no assistant here)
export function openPalette(source, asks) {
  if (open) { closePalette(); return; }
  if (document.querySelector('dialog[open]')) return; // another dialog waits for its answer
  const d = document.createElement('dialog'), groups = source(); let cur = 0, list = [], my = 0, mx = 0;
  d.className = 'cmdk'; d.setAttribute('aria-label', 'Быстрый поиск');
  d.innerHTML = `<div class="ck-in">${ico('search', 20)}<input type="text" role="combobox" aria-expanded="true" aria-controls="cklist" aria-autocomplete="list" aria-label="Раздел, товар, период или вопрос" placeholder="Раздел, товар или вопрос" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><kbd>esc</kbd></div><div class="ck-list" id="cklist" role="listbox" aria-label="Нашлось"></div>`;
  const inp = d.querySelector('input'), box = d.querySelector('.ck-list');
  const paint = () => {
    const q = inp.value.trim(), res = find(groups, q); list = []; let h = '';
    const line = (it, x) => { const k = list.push(it) - 1; return `<div class="ck-i" role="option" id="ck${k}" data-i="${k}" aria-selected="${k === cur}">${it.img || ico(it.icon || 'chev', 18)}<span class="ck-t">${it.plain ? it.text : mark(it.text, x || '')}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span>${it.right ? `<span class="ck-r">${esc(it.right)}</span>` : ''}</div>`; };
    cur = 0; for (const g of res) h += `<div class="ck-h">${esc(g.title)}</div>${g.items.map(it => line(it, g.q)).join('')}`;
    if (q && asks) h += `<div class="ck-h">Помощник</div>${line({ icon: 'chat', plain: 1, text: `Спросить: «${esc(q)}»`, run: () => asks(q) })}`;
    box.innerHTML = h || (q ? '<div class="ck-none">Ничего не нашлось</div>' : ''); pick(0, false); box.scrollTop = 0;
  };
  const pick = (k, scroll = true) => {
    if (!list.length) { inp.removeAttribute('aria-activedescendant'); return; }
    cur = (k + list.length) % list.length; box.querySelectorAll('.ck-i').forEach((el, i) => el.setAttribute('aria-selected', String(i === cur)));
    inp.setAttribute('aria-activedescendant', 'ck' + cur); if (scroll) box.querySelector('#ck' + cur).scrollIntoView({ block: 'nearest' });
  };
  const go = () => { const it = list[cur]; if (!it) return; closePalette(); it.run(); };
  inp.addEventListener('input', paint);
  d.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) { e.preventDefault(); pick(cur + 1); }
    else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) { e.preventDefault(); pick(cur - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); go(); }
  });
  // the pointer chooses only when it really moves: the list scrolling under a still pointer does not count
  box.addEventListener('pointermove', e => { if (e.clientX === mx && e.clientY === my) return; mx = e.clientX; my = e.clientY; const i = e.target.closest('.ck-i'); if (i && +i.dataset.i !== cur) pick(+i.dataset.i, false); });
  box.addEventListener('click', e => { const i = e.target.closest('.ck-i'); if (i) { pick(+i.dataset.i, false); go(); } });
  d.addEventListener('click', e => { if (e.target !== d) return; const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closePalette(); });
  d.addEventListener('close', () => { if (open === d) open = null; d.remove(); });
  document.body.appendChild(d); open = d; d.showModal(); paint(); inp.focus();
}
