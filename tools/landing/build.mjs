// Builds the site: index.html (Russian) and uz/index.html (Uzbek).   node tools/landing/build.mjs
// Texts — text.mjs (a pair for each), look — site.css over the cabinet's styles.css, the example window — js/site.js:
// the same functions draw it here and in the browser. Never edit the built pages by hand.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..');
globalThis.document = { addEventListener() { } }; globalThis.addEventListener = () => { }; // ui.js listens to the page; there is no page here
const { VIEW, PAGE, pick } = await import('./text.mjs');
const { windowHtml, abacus, START } = await import('../../js/site.js');
const { VIEWS } = await import('../../js/example.js'), { ROWS } = await import('../../js/demos.js');
const { FIRST, posOf } = await import('../../js/stage.js');
const { ico, wordmark, mark, fs } = await import('../../js/ui.js');
const V = (readFileSync(join(ROOT, 'app.html'), 'utf8').match(/styles\.css\?v=(\d+)/) || [])[1];
// the modules of the page, in the order the browser meets them: named in the head, they come at once, not one after another
const modules = (f, seen = []) => { if (seen.includes(f)) return seen; seen.push(f); for (const m of readFileSync(join(ROOT, 'js', f), 'utf8').matchAll(/^import .*? from '\.\/([\w-]+\.js)/gm)) modules(m[1], seen); return seen; };
const css = readFileSync(join(HERE, 'site.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*/g, '\n').trim();
const SITE = 'https://caypoh23.github.io/hisob/';

function page(i) {
  const t = pick(VIEW, i), p = pick(PAGE, i), lang = ['ru', 'uz'][i], up = i ? '../' : '', app = up + 'app.html', calc = up + 'calc.html', other = i ? '../' : 'uz/';
  const soon = ` <span class="soon">${p.soon}</span>`, cta = (text, cls = '') => `<a class="btn ${cls}" data-cta href="${app}"><span class="open-out">${text}</span><span class="open-in">${p.open}</span></a>`;
  const row = (id, h, say, body) => `<section class="row2"${id ? ` id="${id}"` : ''}><div><h2>${h}</h2>${say ? `<p class="say">${say}</p>` : ''}</div><div>${body}</div></section>`;
  const two = (...list) => `<section class="row2 pair">${list.map(([h, say, body]) => `<div><h2>${h}</h2><p class="say">${say}</p>${body}</div>`).join('')}</section>`;
  const yes = `${ico('check', 17, 'currentColor', 2.2)}<span class="sr">${p.yes}</span>`, no = `<span aria-hidden="true">—</span><span class="sr">${p.no}</span>`;
  const plan = (name, cells, later) => `<tr><td>${name}${later ? soon : ''}</td>${cells.map(c => `<td class="${c === 0 ? 'none' : ''}">${c === 1 ? yes : c === 0 ? no : c}</td>`).join('')}</tr>`;
  const plans = [[p.x1, ['1', '1', p.upTo5, '10+']], [p.x2, [1, 1, 1, 1]], [p.x3, [0, 1, 1, 1]], [p.x4, [0, 1, 1, 1]], [p.x5, [0, 1, 1, 1]], [p.x6, [0, 1, 1, 1]], [p.x7, [0, 1, 1, 1]], [p.x8, [p.ask5, p.noLimit, p.noLimit, p.noLimit]], [p.x9, [0, 0, 1, 1], 1], [p.x10, [0, 0, 1, 1], 1], [p.x11, [0, 0, 1, 1], 1], [p.x12, ['1', '2', p.upTo5, p.noLimit], 1], [p.x13, [0, 0, 0, 1], 1], [p.x14, [0, 0, 0, 1]]];
  const list = (h, items, icon) => `<div><h3>${h}</h3><ul>${items.map(x => `<li>${ico(icon, 16)}<span>${x}</span></li>`).join('')}</ul></div>`;
  const s = { ...START, now: Date.now() };
  // the story: a part of it is a heading and a text; the last one counts the reader's product. A slider's bead is of the same stuff as the beads it moves
  const act = (n, h, say, more = '', id = '', cls = '') => `<section class="act${cls}" data-act="${n}"${id ? ` id="${id}"` : ''}><div class="col1"><h2>${h}</h2><p>${say}</p>${more}</div></section>`;
  const pull = ([k, label, m, unit]) => `<div class="pull" data-m="${m}"><label for="v-${k}">${label}</label><span class="val"><input id="v-${k}" name="v-${k}" ${k === 'commission' ? 'inputmode="decimal" maxlength="5"' : 'inputmode="numeric" data-money maxlength="13"'} autocomplete="off" value="${k === 'commission' ? FIRST[k] : fs(FIRST[k])}"><i>${unit}</i></span><span class="groove"><input type="range" name="r-${k}" min="0" max="1000" value="${posOf(k, FIRST[k])}" style="--f:${posOf(k, FIRST[k]) / 1000}" aria-label="${label}"></span></div>`;
  const pulls = [['price', p.oPrice, 'y', t.sum], ['purchase', p.oBuy, 'p', t.sum], ['commission', p.oFee, 'u', '%'], ['logistics', p.oShip, 'u', t.sum], ['other', p.oAds, 'e', t.sum]];
  return `<!DOCTYPE html>
<html lang="${lang}" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${p.title}</title>
<meta name="description" content="${p.desc}">
<meta property="og:type" content="website">
<meta property="og:title" content="${p.title}">
<meta property="og:description" content="${p.desc}">
<meta property="og:image" content="${SITE}icons/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F3F4F7">
<link rel="canonical" href="${SITE}${i ? 'uz/' : ''}">
<link rel="alternate" hreflang="ru" href="${SITE}">
<link rel="alternate" hreflang="uz" href="${SITE}uz/">
<link rel="icon" href="${up}icons/32.png" sizes="32x32" type="image/png">
<link rel="icon" href="${up}icons/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${up}icons/180.png">
<link rel="manifest" href="${up}manifest.webmanifest">
<script>
// Links to the old cabinet (/hisob/#home, #finance…) open the cabinet. The theme: the one chosen in the cabinet, else the system's.
// For someone already connected the buttons say «${p.open}».
(function () {
  var d = document.documentElement, t = null; d.classList.add('js');
  try {
    if (/^#(home|orders|products|product\\/|stock|finance|drill\\/|ads|returns|settings|ai|supply|market)/.test(location.hash)) { location.replace('${app}' + location.hash); return; }
    t = localStorage.getItem('hisob.theme'); if (localStorage.getItem('hisob.token')) d.dataset.in = '1';
  } catch (e) { /* no storage: as for a new visitor */ }
  d.dataset.theme = t === 'light' || t === 'dark' ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  if (d.dataset.theme === 'dark') document.querySelector('meta[name=theme-color]').content = '#18191C';
})();
</script>
<link rel="stylesheet" href="${up}styles.css?v=${V}">
${modules('site.js').map(f => `<link rel="modulepreload" href="${up}js/${f}?v=${V}">`).join('\n')}
<style>
${css}
</style>
</head>
<body>
<a class="skip" href="#content">${p.cta}</a>
<header class="top"><div class="sheet"><a class="home" href="./" aria-label="Hisob">${wordmark(23)}</a><nav aria-label="${p.menu}"><a href="#what">${p.navWhat}</a><a href="#how">${p.navHow}</a><a href="#pricing">${p.navPrice}</a><a href="#faq">${p.navFaq}</a></nav><a class="lang" href="${other}" hreflang="${i ? 'ru' : 'uz'}" lang="${i ? 'ru' : 'uz'}" aria-label="${p.other}"><span>${p.other}</span><b>${i ? 'RU' : 'UZ'}</b></a>${cta(p.connect, 'pri')}</div></header>
<main id="content">
<section class="stage" id="stage">
<div class="sheet first" data-act="0"><div class="col1"><h1>${p.h1}</h1><p class="lead">${p.lead}</p>
<div class="go">${cta(p.cta, 'pri big')}<a href="#own">${p.calc}</a></div>
<ul class="facts"><li>${ico('check', 16)}${p.t1}</li><li>${ico('lock', 16)}${p.t2}</li><li>${ico('tag', 16)}${p.t3}</li></ul></div><a class="cue" href="#count">${p.cue}${ico('down', 16)}</a></div>
<div class="scene"><canvas role="img" aria-label="${p.abLabel}"></canvas>${abacus(p.abLabel)}<ul class="tags" aria-hidden="true">${[['u', 29, t.tU], ['p', 40, t.tP], ['e', 6, t.tE], ['y', 25, t.tY]].map(([k, n, x]) => `<li data-k="${k}" class="off"><b>${n}</b><span>${x}</span></li>`).join('')}</ul><p class="hint off" aria-hidden="true">${p.hint}</p></div>
<div class="sheet tale">
${act(1, p.st1, p.st1t, '', 'count')}
${act(2, p.st2, p.st2t)}
${act(3, p.st3, p.st3t)}
${act(4, p.own, p.ownT, `<div class="sumup" role="status"><b class="num">+31&nbsp;200</b><span data-r="what">${t.oLeft}</span><small data-r="more">${t.margin} 24%</small></div><form class="pulls" autocomplete="off">${pulls.map(pull).join('')}</form><div class="go">${cta(p.ownCta, 'pri')}<a href="${calc}">${p.ownMore}</a></div>`, 'own', ' own')}
</div></section>
<section class="sheet live" id="live"><h2>${p.live}</h2><p>${p.liveT}</p>
<div id="win" role="region" aria-label="${p.winLabel}">${windowHtml(t, s)}</div></section>
<div class="sheet">
${row('what', p.r1, p.r1t, ROWS.products(t))}
${row('', p.r2, p.r2t, ROWS.ads(t))}
${row('', p.r3, p.r3t, ROWS.stock(t))}
${two([p.r4, p.r4t, VIEWS.supply(t)], [p.r5, p.r5t, VIEWS.returns(t)])}
${row('', p.r6, p.r6t, ROWS.market(t))}
${row('assistant', p.r7, p.r7t, ROWS.ai(t))}
${row('how', p.how, p.howT, `<ol class="steps">${[1, 2, 3].map(n => `<li><b>${p['s' + n]}</b><span>${p[`s${n}t`]}</span></li>`).join('')}</ol>`)}
${row('data', p.safe, p.safeT, `<div class="cols3">${list(p.read, [p.read1, p.read2, p.read3, p.read4], 'eye')}${list(p.does, [p.does1, p.does2], 'check')}${list(p.never, [p.never1, p.never2, p.never3], 'x')}</div>`)}
${row('pricing', p.price, p.priceT, `<div class="card plans"><div class="tbl-wrap" tabindex="0" role="region" aria-label="${p.after}"><table class="tbl"><thead><tr><th>${p.after}</th>${[[p.p0, '0'], [p.p1, '149 000'], [p.p2, '299 000'], [p.p3, '590 000']].map(([n, v]) => `<th>${n}<b class="num">${v.replace(' ', '&nbsp;')}</b><small>${p.perMonth}</small></th>`).join('')}</tr></thead><tbody>${plans.map(r => plan(...r)).join('')}</tbody></table></div></div>`)}
${row('next', p.next, '', `<ul class="nextl">${[p.n1, p.n2, p.n3, p.n4, p.n5].map(x => `<li>${x}</li>`).join('')}</ul>`)}
${row('faq', p.faq, '', `<div class="faq">${[1, 2, 3, 4, 5, 6, 7].map(n => `<details${n === 1 ? ' open' : ''}><summary>${p['q' + n]}</summary><p>${p['a' + n]}</p></details>`).join('')}</div>`)}
<section class="last" id="start"><h2>${p.end}</h2><p>${p.endT}</p>${cta(p.cta, 'big')}${mark(400)}</section>
</div>
</main>
<footer class="sheet"><div class="foot2"><a class="home" href="./" aria-label="Hisob">${wordmark(19)}</a><a href="${app}">${p.cabinet}</a><a href="${calc}">${p.calcL}</a><a href="${other}" hreflang="${i ? 'ru' : 'uz'}" lang="${i ? 'ru' : 'uz'}">${p.other}</a><span class="r">© 2026 Hisob. ${p.notUzum}</span></div></footer>
<script type="application/json" id="texts">${JSON.stringify(t).replace(/</g, '\\u003c')}</script>
<script type="module" src="${up}js/site.js?v=${V}"></script>
</body>
</html>
`;
}
mkdirSync(join(ROOT, 'uz'), { recursive: true });
for (const i of [0, 1]) { const html = page(i), out = i ? 'uz/index.html' : 'index.html'; if (/undefined|NaN|\[object/.test(html.replace(/<script[\s\S]*?<\/script>/g, ''))) throw new Error('an empty place in ' + out); writeFileSync(join(ROOT, out), html); console.log(out, Math.round(html.length / 1024) + ' KB'); }
