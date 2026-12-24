// Сверка чисел в ответе помощника с данными. Модель пишет текст, но считать не умеет: она может сложить варианты
// в уме, пропустить строку или приписать число другому товару. Поэтому перед показом кабинет сам проверяет каждое
// число: оно должно быть в ответах инструментов, в данных или в вопросе продавца — либо получаться из чисел рядом
// (разница, доля, произведение), и тогда это действие пересчитывает код. Чистые функции, без DOM: tests/test_numcheck.mjs.

const SP = ' \u00a0\u202f\u2009';
const NUM = new RegExp(`\\d{1,3}(?:[${SP}]\\d{3})+(?!\\d)(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?`, 'g');
const MULT = { тыс: 1e3, ming: 1e3, минг: 1e3, млн: 1e6, mln: 1e6, млрд: 1e9, mlrd: 1e9 };
const UNIT = [
  ['pct', /^(?:%|процент|foiz|фоиз)/i],
  ['pp', /^(?:п\.\s?п|процентн)/i],
  ['money', /^(?:сум|сўм|so['‘’ʻʼ`]?m)/i],
  ['pcs', /^(?:шт|штук|dona|дона|ta(?![a-z])|та(?![а-яё])|продаж|заказ|возврат|отмен|отзыв|вариант|единиц|кол[её]ц|раз(?![а-яё])|sotuv|buyurtma)/i],
];
const MONTHS = 'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|янв|фев|мар|апр|июн|июл|авг|сен|окт|ноя|дек|yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|sentyabr|oktabr|oktyabr|noyabr|dekabr';
const APPROX = /(?:~|≈|около|примерно|почти|порядка|приблизительно|более|больше|свыше|до|taxminan|qariyb|деярли|тахминан)\s*$/i;
const letter = ch => !!ch && /[\p{L}]/u.test(ch);

// What is not a figure about the shop: dates, times, list numbers, sizes and names of variants, usual periods.
function mask(text, labels) {
  let t = String(text || '').replace(/[*_`#]/g, m => ' '.repeat(m.length));
  const blank = re => { t = t.replace(re, m => m.replace(/\d/g, '§')); };
  for (const l of labels) if (/\d/.test(l) && l.length >= 3) for (let i = t.toLowerCase().indexOf(l.toLowerCase()); i >= 0; i = t.toLowerCase().indexOf(l.toLowerCase(), i + l.length)) t = t.slice(0, i) + t.slice(i, i + l.length).replace(/\d/g, '§') + t.slice(i + l.length);
  blank(/\d{4}-\d{2}(?:-\d{2})?/g);
  blank(/(?:^|[^\d.,])(?:0[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])(?:\.(?:20)?\d{2})?(?![\d%])(?!\s*(?:%|млн|тыс|млрд|mln|ming))/gm);
  blank(/(?:^|[^\d])\d{1,2}:\d{2}(?!\d)/gm);
  blank(new RegExp(`(?:^|[^\\d])\\d{1,2}(?:\\s*[–—-]\\s*\\d{1,2})?[\\s-]+(?:${MONTHS})[а-яёa-z]*(?:\\s+20\\d{2})?`, 'gim'));
  blank(/(?:^|[^\d.,])20[2-3]\d(?=\s*(?:г\.|год|yil|йил|[).,;]|$))/gim);
  blank(/^\s*\d{1,2}[.)](?=\s)/gm);
  blank(/(?:топ|top)[\s-]*\d+/gi);
  blank(/(?:размер[а-яё]*|раз\.|size|o['‘’ʻʼ`]lcham[a-z]*)\s*(?:\d{1,3}(?:\s*(?:,|и|–|-|va)\s*)?)+/gi);
  blank(/(?:^|[^\d.,])(?:1|2|3|7|14|28|29|30|31|60|90)(?:\s*[–-]\s*\d{1,2})?[\s-]*(?:дн|день|дней|дня|днев|сут|недел|месяц|мес|час|мин|kun|кун|hafta|ҳафта|oy(?![a-z])|ой(?![а-яё]))/gim);
  blank(/[1-5](?:\s*[–-]\s*[1-5])?\s*(?:★|зв[её]зд|yulduz)/gi);
  blank(/(?:за|с|на)\s+1\s+(?:шт|штук)/gi);
  return t;
}

// Every figure of a text with its unit and the precision it was written with.
export function figures(text, labels = []) {
  const t = mask(text, labels), out = [];
  for (const m of t.matchAll(NUM)) {
    const i = m.index, before = t[i - 1], end = i + m[0].length;
    // «R21», «20W», «MS-15»: a part of a name, not a number
    if (letter(before) || before === '§' || t[end] === '§' || (before === '-' && letter(t[i - 2])) || (letter(t[end]) && !/^(?:шт|сум|тыс|млн|млрд|%)/.test(t.slice(end)))) continue;
    let tail = t.slice(end, end + 40).replace(new RegExp(`^[${SP}-]*`), '');
    const mu = tail.match(/^(тыс|млн|млрд|ming|минг|mln|mlrd)[а-яёa-z]*\.?\s*/i), mult = mu ? MULT[mu[1].toLowerCase()] : 1;
    if (mu) tail = tail.slice(mu[0].length);
    const unit = (UNIT.find(u => u[1].test(tail)) || [null])[0];
    const raw = m[0].replace(new RegExp(`[${SP}]`, 'g'), '').replace(',', '.'), dec = (raw.split('.')[1] || '').length;
    out.push({ i, end, value: Number(raw) * mult, dec, mult, unit, approx: APPROX.test(t.slice(Math.max(0, i - 16), i)), text: (m[0] + (mu ? ' ' + mu[1] : '') + (unit === 'pct' ? '%' : unit === 'pcs' ? ' шт' : unit === 'money' ? ' сум' : unit === 'pp' ? ' п.п.' : '')).replace(new RegExp(`[${SP}]+`, 'g'), ' ') });
  }
  return out;
}

// How far a written number may be from the real one: half of its last digit, and rounded thousands within 2%.
function tol(f) {
  let v = f.mult * 10 ** -f.dec / 2;
  if (f.mult === 1 && !f.dec && f.value >= 1000) { let z = 0; while (f.value % 10 ** (z + 1) === 0) z++; if (z >= 2) v = Math.max(v, Math.min(10 ** z / 2, f.value * 0.02)); }
  if (f.approx && f.value >= 20) v = Math.max(v, f.value * 0.05);
  return v + 1e-6;
}
const near = (f, x) => Math.abs(f.value - Math.abs(x)) <= tol(f);

// Numbers of an object: values and the ones inside its strings («Не подошёл размер — 5»).
const ID = /^(?:sku_id|sku_ids|product_id|пример_sku_id|штрихкод)$/;
function ids(o, set) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (ID.test(k)) [].concat(v).forEach(x => set.add(Number(x))); else ids(v, set); } }
function collect(o, set) {
  if (typeof o === 'number') { if (Number.isFinite(o)) set.add(Math.abs(o)); return; }
  if (typeof o === 'string') { for (const m of o.matchAll(NUM)) { const v = Number(m[0].replace(new RegExp(`[${SP}]`, 'g'), '').replace(',', '.')); if (Number.isFinite(v)) set.add(v); } return; }
  if (Array.isArray(o)) { o.forEach(x => collect(x, set)); return; }
  if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!ID.test(k)) collect(o[k], set);
}
// Rows about one variant (size, colour), so that a number is not given to a neighbour. «neutral» — everything else.
function byVariant(o, rows, neutral) {
  if (Array.isArray(o)) { o.forEach(x => byVariant(x, rows, neutral)); return; }
  if (!o || typeof o !== 'object') { collect(o, neutral); return; }
  const name = typeof o.вариант === 'string' ? o.вариант : typeof o.товар === 'string' && o.sku_id && o.товар.includes(' · ') ? o.товар.split(' · ').pop() : null;
  if (name && name.length >= 3 && !/^один вариант$/.test(name)) { const k = name.toLowerCase(); if (!rows.has(k)) rows.set(k, new Set()); collect(o, rows.get(k)); return; }
  for (const k of Object.keys(o)) if (!ID.test(k)) byVariant(o[k], rows, neutral);
}

// The code does the sum itself: is this number a difference, a sum of two, a share, a change or a product of the numbers next to it?
function derived(f, around) {
  const L = [...new Set(around)].slice(0, 24);
  for (const a of L) for (const b of L) {
    if (a === b) continue;
    const pc = b ? [a / b * 100, (a - b) / b * 100] : [];
    const vals = f.unit === 'pct' ? pc : f.unit === 'pp' ? [a - b] : f.unit === 'pcs' ? [a - b, a + b, a * b / 100] : [a - b, a + b, a * b, a * b / 100, ...(b ? [a / b] : []), ...(f.unit ? [] : pc)];
    if (vals.some(v => near(f, v))) return true;
  }
  return false;
}

const nice = v => v.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
// text — the answer; sources — tool results and the page's data; asked — the seller's words; labels — names of variants.
// → { total, issues: [{ kind, text }] }: «unknown» is a number from nowhere, «ratio» — «10 из 30 (25%)», «owner» — a
// neighbour's number, «draft» — a correction in the middle of a sentence.
export function checkNumbers(text, { sources = [], asked = '', labels = [] } = {}) {
  const known = new Set(), rows = new Map(), neutral = new Set(), issues = [], said = new Set(), idset = new Set();
  sources.forEach(o => { ids(o, idset); collect(o, known); byVariant(o, rows, neutral); });
  const mine = figures(asked).map(f => f.value); mine.forEach(v => { known.add(v); neutral.add(v); });
  const inNames = new Set(); labels.forEach(l => collect(l, inNames)); // «17» is a size, «17 шт» is not
  const all = [...known], free = [...neutral], names = [...new Set([...labels, ...rows.keys()])].filter(l => l && l.length >= 2).sort((a, b) => b.length - a.length);
  const add = (kind, t) => { if (!said.has(t)) { said.add(t); issues.push({ kind, text: t }); } };
  const lines = String(text || '').split('\n'), F = lines.map(l => figures(l, names));
  let total = 0;
  lines.forEach((line, n) => {
    const good = [];
    const around = () => [...good, ...(F[n - 1] || []).map(f => f.value), ...(F[n + 1] || []).map(f => f.value), ...mine];
    const inLine = [...rows.keys()].filter(k => line.toLowerCase().includes(k)), owner = inLine.filter(k => !inLine.some(x => x !== k && x.includes(k)));
    const own = owner.length === 1 ? [...rows.get(owner[0]), ...free] : null;
    const rest = [];
    for (const f of F[n]) {
      if (!f.unit && f.mult === 1 && f.value <= 10) continue; // «три действия», «2 причины»
      if (!f.unit && f.value >= 1000 && idset.has(f.value)) continue; // an id is not a figure
      total++;
      if (all.some(x => near(f, x))) good.push(f.value); else if (f.unit || !inNames.has(f.value)) rest.push(f);
      if (own && f.unit && all.some(x => near(f, x)) && !own.some(x => near(f, x)) && !derived(f, F[n].filter(g => g !== f).map(g => g.value))) add('owner', `${f.text} — это число не про «${owner[0]}»`);
    }
    for (const f of rest) if (!derived(f, around())) add('unknown', f.text);
    // «10 из 30 (25%)»: the share must be the share of these two numbers
    const plain = mask(line, names);
    for (const m of plain.matchAll(/(\d[\d \u00a0]*)(?:\s*[а-яё]+\.?)?\s+из\s+(\d[\d \u00a0]*\d|\d)/gi)) {
      const a = Number(m[1].replace(/\D/g, '')), b = Number(m[2].replace(/\D/g, '')); if (!b || a > b) continue;
      const after = plain.slice(m.index + m[0].length).match(/^[^\d.;]{0,24}?(\d+(?:[.,]\d+)?)\s*%/), before = plain.slice(0, m.index).match(/(\d+(?:[.,]\d+)?)\s*%[^\d%.;]{0,6}$/);
      const p = [after, before].filter(Boolean).map(x => Number(x[1].replace(',', '.')));
      if (p.length && !p.some(x => Math.abs(x - a / b * 100) <= 0.6)) add('ratio', `«${a} из ${b}» — это ${nice(a / b * 100)}%, а не ${nice(p[0])}%`);
    }
  });
  if (/(?:(?:\.{3}|…|\()\s*(?:нет|ой|стоп|yo['‘’ʻʼ`]q)|(?:\.{3}|…|—|–|\(|,)\s*(?:точнее|вернее|aniqrog))[\s,:а-яёa-z'‘’ʻʼ`]{0,12}[«"]?[\d§A-ZА-ЯЁ]/u.test(String(text || '').replace(/\*/g, ''))) add('draft', 'правка на ходу посреди фразы');
  return { total, issues };
}
