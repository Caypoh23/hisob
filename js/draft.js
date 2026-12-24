// «Сборная накладная» on the page «Остатки»: goods picked in «Когда заказывать» are put together into one supply list per
// shop. Uzum's official API cannot create an FBO supply, so the list is carried to Uzum's cabinet by hand (Excel or text).
// Kept in this browser only: { shopId: { skuId: units } }, and the lists already created in Uzum.
import { S, render, dtable, col, C_NAME, needBtn, errText, xlsxLib } from './app.js?v=63';
import { findCreated } from './slots.js?v=63';
import * as C from './calc.js?v=63';
import { esc, fs, plural, dateDM, ico, toast, ask } from './ui.js?v=63';

const KEY = 'hisob.draft', DONE = 'hisob.draftdone', MAX = 100, FRESH = 14 * C.DAY; // Uzum takes at most 100 SKUs in one supply
const read = (k, dflt) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? dflt; } catch { return dflt; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const skuWord = n => plural(n, 'позиция', 'позиции', 'позиций'), dayWord = n => plural(n, 'день', 'дня', 'дней');
export const picked = new Set(); // ticked rows of the table, not in a list yet

const draftOf = s => (read(KEY, {})[s.shopId] || {})[s.skuId] || 0;
// Units for «cover» days of sales, as in the column «Сколько».
const qtyFor = (s, cover) => { const e = S.econ.get(s.skuId); return Math.max(1, Math.round(((e && e.perDay) || 0) * cover)); };
export function addToDraft(list) { // [{ sku, qty }]: a product already in a list keeps the quantity the seller set
  const all = read(KEY, {}), shops = new Set(); let n = 0;
  for (const { sku: s, qty } of list) { const d = all[s.shopId] = all[s.shopId] || {}; shops.add(String(s.shopId)); if (!d[s.skuId]) { d[s.skuId] = qty; n++; } picked.delete(String(s.skuId)); }
  write(KEY, all); render();
  toast(n ? `Добавлено в накладную: ${fs(n)} ${skuWord(n)}${shops.size > 1 ? `. Магазинов ${shops.size}, у каждого своя накладная` : ''}` : 'Эти товары уже в накладной');
}
export const created = () => read(DONE, []); // lists already created in Uzum: { t, shop, items }
const recent = (s, now = Date.now()) => read(DONE, []).filter(x => now - x.t < FRESH && x.items[s.skuId]).sort((a, b) => b.t - a.t)[0] || null;

// Parts of the table «Когда заказывать»: a tick before the name, what is already in a list, the bar for the ticked rows.
export const pickName = () => ({ ...C_NAME, h: o => `<span class="row pickrow"><label class="pick"><input type="checkbox" data-draft-pick="${esc(o.sku.skuId)}" ${picked.has(String(o.sku.skuId)) || draftOf(o.sku) ? 'checked' : ''} ${draftOf(o.sku) ? 'disabled' : ''} aria-label="Выбрать: ${esc(o.title)}, ${esc(o.variant)}"></label>${C_NAME.h(o)}</span>` });
export const qtyCell = o => {
  const n = draftOf(o.sku), was = recent(o.sku), note = t => `<br><span class="muted" style="font-size:12px">${t}</span>`;
  return n ? `${fs(n)}<br><span class="gain" style="font-size:12px;font-weight:600">в накладной</span>` : `${fs(o.qty)}${was ? note(`${dateDM(was.t)} отправили ${fs(was.items[o.sku.skuId])}`) : ''}`;
};
export const inDraft = orders => orders.filter(o => draftOf(o.sku)).length;
export function dueBtn(orders) {
  const due = orders.filter(o => o.due && !draftOf(o.sku));
  return due.length ? `<button class="btn pri sm" data-draft-act="due">Собрать всё, что пора · ${fs(due.length)}</button>` : inDraft(orders) ? `<button class="btn ghost sm" data-draft-act="show">К накладной</button>` : '';
}
export function selBar(orders) {
  const sel = orders.filter(o => !draftOf(o.sku) && picked.has(String(o.sku.skuId))); if (!sel.length) return '';
  const cost = sel.reduce((a, o) => a + (o.cost || 0), 0);
  return `<div class="selbar" role="status"><span class="grow"><b>${fs(sel.length)} ${skuWord(sel.length)}</b> · ${fs(sel.reduce((a, o) => a + o.qty, 0))} шт${cost ? ` · ${fs(cost)} сум` : ''}</span><button class="btn sm" data-draft-act="unpick">Снять</button><button class="btn sm on" data-draft-act="picked">В накладную</button></div>`;
}

function rowsOf(shop) {
  const d = read(KEY, {})[shop] || {};
  return S.skus.filter(s => String(s.shopId) === String(shop) && d[s.skuId]).map(s => {
    const e = S.econ.get(s.skuId) || {}, q = d[s.skuId], buy = e.purchase ?? null;
    return { sku: s, img: s.image, title: s.title, variant: s.variant || s.code, q, stock: e.stock || 0, buy, sum: buy === null ? null : q * buy, days: e.perDay > 0 ? ((e.stock || 0) + q) / e.perDay : null };
  });
}
const shopName = id => (S.shops.find(s => String(s.id) === String(id)) || {}).name || 'Магазин ' + id;
export function draftCards() {
  const now = Date.now();
  const cards = S.shops.map(sh => ({ sh, rows: rowsOf(sh.id) })).filter(x => x.rows.length).map(({ sh, rows }, i) => {
    const units = rows.reduce((a, r) => a + r.q, 0), sum = rows.reduce((a, r) => a + (r.sum || 0), 0), noP = rows.filter(r => r.buy === null).length, id = `data-shop="${esc(sh.id)}"`;
    const cols = [C_NAME, col('stock', 'Сейчас, шт', r => r.stock), col('q', 'В накладную, шт', r => r.q, r => `<input class="input num-in" style="width:92px" type="number" min="1" max="100000" step="1" inputmode="numeric" data-draft-q="${esc(r.sku.skuId)}" ${id} value="${r.q}" aria-label="Сколько штук: ${esc(r.title)}, ${esc(r.variant)}">`),
      col('days', 'Хватит вместе', r => r.days, r => (r.days === null ? '<span class="muted">—</span>' : `${fs(Math.round(r.days))} дн.`), { title: 'Остаток и эта накладная при нынешних продажах' }), col('buy', 'Себестоимость, сум', r => r.buy, r => (r.buy === null ? needBtn(r.sku) : fs(r.buy))), col('sum', 'Сумма, сум', r => r.sum),
      { k: 'x', t: '', lbl: '', v: () => null, r: 1, h: r => `<button class="btn ghost sm" data-draft-act="remove" data-id="${esc(r.sku.skuId)}" ${id}>Убрать</button>` }];
    const warn = [rows.length > MAX ? `В накладной ${fs(rows.length)} позиций, а Uzum принимает не больше ${MAX}. Разделите её.` : '', noP ? `Укажите закупку у ${fs(noP)} ${plural(noP, 'позиции', 'позиций', 'позиций')}: Uzum просит себестоимость, и после создания её не изменить.` : ''].filter(Boolean);
    return `<section class="card" ${i ? '' : 'id="draft"'}><div class="chead"><h2>Сборная накладная${S.shops.length > 1 ? ` · ${esc(sh.name || 'Магазин ' + sh.id)}` : ''}</h2><span class="muted">${fs(rows.length)} ${skuWord(rows.length)} · ${fs(units)} шт</span></div>
${warn.map(w => `<div class="warnline"><span>${w}</span></div>`).join('')}${dtable('draft' + sh.id, cols, rows, { total: [`<b>Итого</b>`, '', `<b>${fs(units)}</b>`, '', '', `<b>${fs(sum)}</b>`, ''] })}
<div class="row wrap" style="gap:10px"><button class="btn pri" data-draft-act="excel" ${id}>${ico('download', 18)}Скачать Excel</button><button class="btn ghost" data-draft-act="copy" ${id}>${ico('copy', 18)}Скопировать список</button><button class="btn ghost" data-draft-act="done" ${id}>${ico('check', 18)}Создал в Uzum</button><button class="btn ghost" data-draft-act="clear" ${id}>Очистить</button></div>
<span class="foot">Сам Hisob накладную в Uzum не создаёт: официальный доступ Uzum этого не позволяет. Откройте <a href="https://seller.uzum.uz/" target="_blank" rel="noopener">кабинет Uzum</a> → «Поставки» → «Создать» → «Вручную», добавьте товары по этому списку. Время можно не выбирать: нажмите здесь «Создал в Uzum», и свободное время найдёт бот. Крупногабаритный товар Uzum просит везти отдельной накладной.</span></section>`;
  }).join('');
  const old = read(DONE, []).filter(x => now - x.t < 60 * C.DAY && S.shops.some(s => String(s.id) === String(x.shop)) && (S.shopSel === 'all' || String(S.shopSel) === String(x.shop))).sort((a, b) => b.t - a.t).slice(0, 10);
  const hist = old.length ? `<section class="card"><details data-keep="draftold"${S.open.draftold ? ' open' : ''}><summary><b>Созданные накладные</b> <span class="muted">· ${fs(old.length)}</span></summary><div class="col" style="margin-top:var(--sp-3)">${old.map(x => { const v = Object.values(x.items); return `<div class="row wrap" style="gap:10px;padding:10px 0;border-top:var(--hair) solid var(--line2)"><span class="grow"><b>${dateDM(x.t)}</b> · ${fs(v.length)} ${skuWord(v.length)}, ${fs(v.reduce((a, q) => a + q, 0))} шт${S.shops.length > 1 ? ` · ${esc(shopName(x.shop))}` : ''}</span><button class="btn ghost sm" data-draft-act="back" data-id="${x.t}">Вернуть в сборку</button></div>`; }).join('')}</div></details></section>` : '';
  return cards + hist;
}

const HEADS = ['Товар', 'Вариант', 'SKU ID', 'Код продавца', 'Штрихкод', 'Количество, шт', 'Себестоимость за 1 шт, сум'];
async function excel(shop) {
  let X; try { X = await xlsxLib(); } catch (e) { toast(errText(e)); return; }
  const ws = X.utils.aoa_to_sheet([HEADS, ...rowsOf(shop).map(r => [r.title, r.sku.variant || '', String(r.sku.skuId), r.sku.sellerItemCode || r.sku.article || r.sku.skuFullTitle || '', r.sku.barcode || '', r.q, r.buy === null ? '' : Math.round(r.buy)])]);
  ws['!cols'] = [60, 18, 12, 28, 16, 16, 26].map(wch => ({ wch }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Накладная'); X.writeFile(wb, `Накладная ${new Date(Date.now() + C.TZ_OFF).toISOString().slice(0, 10)}.xlsx`);
}
const text = shop => rowsOf(shop).map((r, i) => `${i + 1}. ${r.title}${r.sku.variant ? `, ${r.sku.variant}` : ''} (${r.sku.barcode || r.sku.code}): ${r.q} шт`).join('\n');
function change(shop, fn) { const all = read(KEY, {}), d = { ...(all[shop] || {}) }; fn(d); if (Object.keys(d).length) all[shop] = d; else delete all[shop]; write(KEY, all); }
const show = () => { const c = document.getElementById('draft'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-draft-act]'); if (!b) return;
  const a = b.dataset.draftAct, { id, shop } = b.dataset, cover = Number(b.dataset.cover) || 30, sku = i => S.skuMap.get(String(i));
  if (a === 'add') addToDraft([{ sku: sku(id), qty: Number(b.dataset.qty) }]);
  else if (a === 'picked' || a === 'due') { const { stockRows } = await import('./money.js?v=63'); addToDraft(stockRows().orders.filter(o => (a === 'due' ? o.due : picked.has(String(o.sku.skuId)))).map(o => ({ sku: o.sku, qty: o.qty }))); show(); }
  else if (a === 'low') { addToDraft(String(b.dataset.ids).split(',').map(sku).filter(Boolean).map(s => ({ sku: s, qty: qtyFor(s, cover) }))); location.hash = '#stock'; setTimeout(show, 60); }
  else if (a === 'unpick') { picked.clear(); render(); }
  else if (a === 'show') show();
  else if (a === 'remove') { change(shop, d => { delete d[id]; }); render(); }
  else if (a === 'excel') excel(shop);
  else if (a === 'copy') { try { await navigator.clipboard.writeText(text(shop)); toast('Список скопирован'); } catch { toast('Не получилось скопировать, скачайте Excel'); } }
  else if (a === 'clear') { if (await ask('Очистить накладную?', 'Список и количество пропадут. На накладные в Uzum это не влияет.', [{ t: 'Отмена', v: '' }, { t: 'Очистить', v: 'ok', kind: 'del' }]) === 'ok') { change(shop, d => { for (const k of Object.keys(d)) delete d[k]; }); render(); } }
  else if (a === 'done') { const items = read(KEY, {})[shop]; if (!items) return; write(DONE, [{ t: Date.now(), shop, items }, ...read(DONE, [])].slice(0, 50)); change(shop, d => { for (const k of Object.keys(d)) delete d[k]; }); render(); toast('Отметили. Ищем накладную в Uzum'); findCreated(); }
  else if (a === 'back') { const l = read(DONE, []), x = l.find(y => String(y.t) === id); if (!x) return; write(DONE, l.filter(y => y !== x)); change(x.shop, d => { for (const [k, q] of Object.entries(x.items)) if (!d[k]) d[k] = q; }); render(); show(); }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset || {};
  if (d.draftPick) { if (t.checked) picked.add(d.draftPick); else picked.delete(d.draftPick); render(); }
  else if (d.draftQ) { const v = Number(t.value); if (!Number.isInteger(v) || v < 1 || v > 100000) toast('Укажите количество целым числом, от 1'); else change(d.shop, x => { x[d.draftQ] = v; }); render(); }
});
