// «Свой склад» on the page «Остатки»: goods the seller keeps at home or in a storeroom before they go to Uzum.
// Entered by hand or from Excel and kept in this browser only (calc.js, ownStock).
import { S, render, dtable, col, C_NAME, errText, xlsxLib } from './app.js?v=59';
import { form, field } from './money.js?v=59';
import * as C from './calc.js?v=59';
import { esc, fs, plural, dateDM, timeHM, ico, toast, table } from './ui.js?v=59';

const SOON = 7, skuWord = n => plural(n, 'позиция', 'позиции', 'позиций');
const label = s => `${s.title}${s.variant ? `, ${s.variant}` : ''} · ${s.code}`;
function rows() {
  const { items } = C.ownStock.all();
  return S.skus.filter(s => items[s.skuId]).map(s => {
    const e = S.econ.get(s.skuId) || {}, own = items[s.skuId], days = e.perDay > 0 ? s.stockFbo / e.perDay : null;
    return { sku: s, img: s.image, title: s.title, variant: s.variant || s.code, own, value: e.purchase === null || e.purchase === undefined ? null : own * e.purchase, fbo: s.stockFbo, days, send: days !== null && days <= SOON };
  });
}
export const ownCount = () => rows().length;
export function ownStockCard() {
  const list = rows(), sum = f => list.reduce((a, r) => a + (f(r) || 0), 0), noP = list.filter(r => r.value === null).length;
  const btns = `<span class="row wrap" style="gap:8px"><button class="btn pri sm" data-own-act="edit">${ico('plus', 16)}Приход или расход</button><button class="btn ghost sm" data-own-act="tpl">${ico('download', 16)}Шаблон Excel</button><label class="btn ghost sm">${ico('upload', 16)}Загрузить<input type="file" accept=".xlsx,.xls" data-own-file hidden></label></span>`;
  const cols = [C_NAME, col('own', 'У вас, шт', r => r.own, r => `<b>${fs(r.own)}</b>`), col('value', 'По закупке, сум', r => r.value), col('fbo', 'На складе Uzum, шт', r => r.fbo),
    col('days', 'На Uzum хватит', r => r.days, r => (r.days === null ? '<span class="muted">нет продаж</span>' : r.send ? `<b class="apr">${r.fbo > 0 ? `${fs(Math.round(r.days))} дн.` : 'закончился'}</b><br><span class="muted" style="font-size:12px">пора отвезти</span>` : `${fs(Math.round(r.days))} дн.`), { d: 'asc' }),
    { k: 'act', t: '', lbl: '', v: () => null, h: r => `<button class="btn ghost sm" data-own-act="edit" data-id="${esc(r.sku.skuId)}">Изменить</button>`, r: 1 }];
  if (!list.length && !C.ownStock.all().log.length) return `<section class="card"><div class="empty">${ico('box', 28, 'var(--t3)')}<b>Запишите товар, который лежит у вас</b><span>Дома или на складе. Hisob подскажет, что пора отвезти на Uzum, и учтёт этот запас в датах заказа у поставщика. Данные хранятся только в этом браузере.</span>${btns.replace('class="row wrap" style="gap:8px"', 'class="row wrap" style="gap:8px;justify-content:center;margin-top:8px"')}</div></section>`;
  const log = C.ownStock.all().log.filter(x => S.skuMap.has(x.id)).slice(0, 30);
  return `<section class="card"><div class="chead"><h2>Свой склад</h2>${btns}</div>
${list.length ? dtable('own', cols, list, { sort: { k: 'days', dir: 'asc' }, hl: r => r.send, total: [`<b>Итого · ${fs(list.length)} ${skuWord(list.length)}</b>`, fs(sum(r => r.own)), fs(sum(r => r.value)) + (noP ? `<br><span class="apr" style="font-size:12px">без ${fs(noP)}, нет закупки</span>` : ''), fs(sum(r => r.fbo)), '', ''] }) : '<span class="t2">Запишите товар, который лежит у вас дома или на складе. Hisob подскажет, что пора отвезти на Uzum, и учтёт этот запас в датах заказа у поставщика.</span>'}
${log.length ? `<details data-keep="ownlog"${S.open.ownlog ? ' open' : ''}><summary class="muted">Последние движения</summary>${table([{ t: 'Когда' }, { t: 'Товар' }, { t: 'Изменение, шт', r: 1 }, { t: 'Стало, шт', r: 1 }, { t: 'Почему' }], log.map(x => { const s = S.skuMap.get(x.id); return [`${dateDM(x.t)}, ${timeHM(x.t)}`, esc(`${s.title}${s.variant ? `, ${s.variant}` : ''}`), `${x.d > 0 ? '+' : '−'}${fs(Math.abs(x.d))}`, fs(x.q), esc(x.why || '')]; }), { stack: true })}</details>` : ''}
<span class="foot">Количество меняете вы, данные хранятся только в этом браузере. Когда отправляете товар на Uzum, откройте накладную в разделе «Накладные» и спишите его одной кнопкой. Продажи FBS сами не списываются.</span></section>`;
}
export function ownTodo() {
  const l = rows().filter(r => r.send); if (!l.length) return [];
  return [[ico('truck', 20, 'var(--gain)'), `Пора отвезти на склад Uzum: ${fs(l.length)} ${skuWord(l.length)}`, l.sort((a, b) => a.days - b.days).slice(0, 2).map(r => esc(r.title)).join('; '), '#stock/own']];
}

const KINDS = { in: 'Приход', out: 'Расход', set: 'Пересчёт: стало' };
function edit(id) {
  const s0 = id ? S.skuMap.get(String(id)) : null, names = new Map(S.skus.map(s => [label(s), s]));
  form(`<h2 class="h2">Свой склад</h2>${s0 ? `<span class="t2"><b>${esc(label(s0))}</b><br>Сейчас у вас ${fs(C.ownStock.get(id))} шт</span>` : field('Товар', `<input class="input" name="sku" list="own-skus" autocomplete="off" placeholder="Начните вводить название или код"><datalist id="own-skus">${[...names.keys()].map(n => `<option value="${esc(n)}">`).join('')}</datalist>`)}
<div class="row wrap" style="gap:12px">${field('Что сделать', `<select name="kind">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>`)}${field('Штук', '<input class="input num-in" name="q" type="number" min="0" step="1" inputmode="numeric" autocomplete="off">')}</div>
${field('Комментарий (необязательно)', '<input class="input" name="why" maxlength="80" autocomplete="off" placeholder="Например, партия от поставщика">')}
<div class="row wrap" style="justify-content:flex-end;gap:10px"><button type="button" class="btn ghost" data-x="cancel">Отмена</button><button class="btn pri" value="ok">Сохранить</button></div>`, fd => {
    const v = String(fd.get('sku') || '').trim(), code = v.toLowerCase(), s = s0 || names.get(v) || S.skus.find(x => code && [x.code, x.barcode, x.sellerItemCode, String(x.skuId)].some(c => c && String(c).toLowerCase() === code));
    const kind = fd.get('kind'), raw = fd.get('q'), q = Number(raw);
    if (!s) return 'Выберите товар из списка.';
    if (raw === '' || !Number.isInteger(q) || q < 0 || (kind !== 'set' && !q)) return 'Укажите количество целым числом.';
    const have = C.ownStock.get(s.skuId);
    if (kind === 'out' && q > have) return `У вас записано только ${fs(have)} шт.`;
    C.ownStock.move([{ id: s.skuId, ...(kind === 'set' ? { set: q } : { d: kind === 'in' ? q : -q }) }], String(fd.get('why') || '').trim() || { in: 'Приход', out: 'Расход', set: 'Пересчёт' }[kind]);
    render(); toast('Сохранено'); return '';
  });
}
async function template() {
  let X; try { X = await xlsxLib(); } catch (e) { toast(errText(e)); return; }
  const ws = X.utils.aoa_to_sheet([['Товар', 'Вариант', 'SKU ID', 'Код продавца', 'У меня на складе, шт'], ...S.skus.map(s => [s.title, s.variant || '', String(s.skuId), s.sellerItemCode || s.article || '', C.ownStock.get(s.skuId) || ''])]);
  ws['!cols'] = [60, 18, 12, 28, 22].map(wch => ({ wch }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Свой склад'); X.writeFile(wb, 'Свой склад.xlsx');
}
// The filled template back: the SKU is found by «SKU ID», an empty cell leaves the product as it is, 0 clears it.
export function stockFromRows(list, known) {
  const h = list.findIndex(r => r.some(c => /sku id/i.test(c)) && r.some(c => /склад/i.test(c))); if (h < 0) return null;
  const ki = list[h].findIndex(c => /sku id/i.test(c)), qi = list[h].findIndex(c => /склад/i.test(c)), changes = []; let bad = 0;
  for (const r of list.slice(h + 1)) {
    const id = String(r[ki] ?? '').trim(), raw = String(r[qi] ?? '').replace(/[\s\u00a0]/g, ''); if (!id || raw === '') continue;
    const q = Number(raw); if (!known(id) || !Number.isInteger(q) || q < 0) { bad++; continue; }
    changes.push({ id, set: q });
  }
  return { changes, bad };
}
async function load(file) {
  const X = await xlsxLib(), wb = X.read(await file.arrayBuffer()), r = stockFromRows(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }), id => S.skuMap.has(id));
  if (!r) { toast('Не нашли колонки «SKU ID» и «У меня на складе». Скачайте шаблон и заполните его.', 6000); return; }
  C.ownStock.move(r.changes, 'Из Excel'); render(); toast(`Загружено: ${fs(r.changes.length)}${r.bad ? `. Не подошло строк: ${fs(r.bad)}` : ''}`, 5000);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-own-act]'); if (!b) return;
  if (b.dataset.ownAct === 'edit') edit(b.dataset.id); else template();
});
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('[data-own-file]') && e.target.files[0]) load(e.target.files[0]).catch(err => toast('Не удалось прочитать файл: ' + errText(err), 6000)); });
