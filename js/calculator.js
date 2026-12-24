// The free profit calculator (calc.html): no key, no requests to Uzum — everything is counted on this page.
import { money, quote } from './calc.js?v=66';
import { fs, fp, esc, wordmark, moneyFields } from './ui.js?v=66';

const saved = localStorage.getItem('hisob.theme');
document.documentElement.dataset.theme = saved === 'light' || saved === 'dark' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

const FIELDS = [['price', 'Цена продажи, сум', 1], ['purchase', 'Закупка за 1 шт, сум', 1], ['commission', 'Комиссия Uzum, %', 0, 'смотрите в кабинете Uzum'], ['logistics', 'Логистика Uzum за 1 шт, сум', 1],
  ['other', 'Упаковка, реклама и прочее за 1 шт, сум', 1, 'необязательно'], ['tax', 'Налог от цены, %', 0, 'необязательно'], ['count', 'Продаж в месяц, шт', 1, 'необязательно']];
document.getElementById('app').innerHTML = `<main class="login" style="align-items:flex-start"><div class="box" style="max-width:960px">
<div class="row" style="justify-content:space-between;gap:12px">${wordmark()}<a class="lback" href="./">О Hisob</a></div>
<h1 class="lh">Калькулятор прибыли на Uzum</h1>
<p class="lsub">Сколько останется вам с одной продажи. Ключ и регистрация не нужны.</p>
<div class="grid2"><form class="card" autocomplete="off">${FIELDS.map(([k, l, m, ph]) => `<label class="col" style="gap:6px"><span class="muted" style="font-size:14px">${l}</span><input class="input num-in" name="${k}" ${m ? 'inputmode="numeric" data-money' : 'inputmode="decimal"'} placeholder="${esc(ph || '')}"></label>`).join('')}</form>
<section class="card" aria-live="polite" id="out"></section></div>
<span class="lfoot">Комиссия и логистика зависят от категории и размера товара: берите их из кабинета Uzum. Hisob не связан с Uzum Market.</span></div></main>`;

const form = document.querySelector('form'), out = document.getElementById('out');
const share = v => { const n = Number(String(v).replace(',', '.').replace(/[\s%]/g, '')); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };
const line = (l, v, cls = '') => `<div class="eline ${cls}"><span>${l}</span><b class="num">${v}</b></div>`;
function draw() {
  const v = Object.fromEntries(FIELDS.map(([k, , m]) => [k, m ? money(form[k].value) || 0 : share(form[k].value)]));
  if (v.commission === null || v.tax === null) { out.innerHTML = '<h2>Результат</h2><div class="empty"><span class="apr">Процент — число от 0 до 100.</span></div>'; return; }
  if (!v.price || !v.purchase) { out.innerHTML = '<h2>Результат</h2><div class="empty">Впишите цену и закупку — посчитаем сразу.</div>'; return; }
  const q = quote(v), cls = q.unit < 0 ? 'apr' : '', mark = (l, p) => (p ? line(l, `от ${fs(p)} сум`) : '');
  out.innerHTML = `<h2>Прибыль с продажи</h2><b class="num bignum ${cls}">${q.unit > 0 ? '+' : ''}${fs(q.unit)} <small class="muted" style="font-size:16px">сум</small></b>
<div class="elines">${line('Маржа', fp(q.margin))}${line('ROI — прибыль к закупке', fp(q.roi))}${v.count ? line(`За месяц, ${fs(v.count)} шт`, `<span class="${cls}">${fs(q.unit * v.count)} сум</span>`) : ''}</div>
<div class="elines">${line('Цена', fs(v.price))}${line('− Закупка', fs(-v.purchase))}${line('− Комиссия Uzum', fs(-q.commission))}${line('− Логистика', fs(-v.logistics))}${v.other ? line('− Прочее', fs(-v.other)) : ''}${v.tax ? line('− Налог', fs(-q.tax)) : ''}${line('= Прибыль с продажи', `<span class="${cls}">${fs(q.unit)}</span>`, 'tot')}</div>
<div class="elines">${mark('Цена без убытка', q.even)}${mark('Цена для маржи 20%', q.m20)}${mark('Цена для маржи 30%', q.m30)}</div>
${form.commission.value.trim() ? '' : '<span class="foot apr">Комиссия не указана: прибыль завышена.</span>'}<a class="btn pri" href="app.html">Посчитать по всем моим товарам</a>`;
}
form.addEventListener('input', draw); form.addEventListener('submit', e => e.preventDefault());
moneyFields(form); draw();
