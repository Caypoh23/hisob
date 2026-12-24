#!/usr/bin/env python3
"""The site (index.html, uz/index.html): links, languages, themes, the live example, the abacus, phones.

Needs: pip install playwright, and any server that gives the project's files, e.g.  PORT=8787 python3 server.py
Run:   python3 tests/site/test_site.py
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('HISOB_URL', 'http://localhost:8787/')
checks, errs = {}, []


def check(name, ok, detail=''):
    checks[name] = 'OK' if ok else f'FAIL {str(detail)[:400]}'


num = lambda s: int(re.sub(r'[^\d-]', '', s.replace('−', '-')) or 0)
with sync_playwright() as pw:
    br = pw.chromium.launch()
    for w, h in ((1440, 900), (1000, 800), (390, 844), (340, 700)):
        for lang, path in (('ru', ''), ('uz', 'uz/')):
            phone = w < 700
            ctx = br.new_context(viewport={'width': w, 'height': h}, is_mobile=phone, has_touch=phone, timezone_id='Asia/Tashkent'); pg = ctx.new_page(); tag = f'{lang}_{w}'
            pg.on('pageerror', lambda e: errs.append(tag + ' ' + str(e)[:200])); pg.on('console', lambda m: m.type == 'error' and errs.append(tag + ' ' + m.text[:200]))
            pg.goto(BASE + path); pg.wait_for_selector('#win .kpi'); pg.wait_for_timeout(400)
            check(f'language_{tag}', pg.evaluate('document.documentElement.lang') == lang and pg.locator('h1').count() == 1)
            check(f'no_sideways_{tag}', pg.evaluate('Math.max(document.documentElement.scrollWidth, innerWidth)') <= w, pg.evaluate('[document.documentElement.scrollWidth, innerWidth]'))
            ids = set(pg.evaluate("[...document.querySelectorAll('[id]')].map(e => e.id)")); hrefs = pg.evaluate("[...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href'))")
            check(f'links_{tag}', not [x for x in hrefs if x == '#' or (x.startswith('#') and x[1:] not in ids)] and len(ids) == len(pg.evaluate("[...document.querySelectorAll('[id]')].map(e => e.id)")), hrefs)
            check(f'button_to_cabinet_{tag}', all(a == ('app.html' if lang == 'ru' else '../app.html') for a in pg.evaluate("[...document.querySelectorAll('[data-cta]')].map(a => a.getAttribute('href'))")))
            text = pg.inner_text('body')
            if lang == 'uz':
                cyr = sorted(set(re.findall(r'[А-Яа-яЁё]+', text)) - {'Русский'}); check(f'all_in_uzbek_{tag}', not cyr, cyr[:12])
            # nothing in the page is cut: every text fits its box, tables on a phone show all their columns
            cut = pg.evaluate("""[...document.querySelectorAll('main *, header *, footer *')].filter(e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); if (r.width < 4 || c.textOverflow === 'ellipsis' || e.closest('#win .rail, .plans, .last, .chart, .sr')) return false;
                return (/auto|hidden|clip/.test(c.overflowX) && e.scrollWidth - e.clientWidth > 2) || (/hidden|clip/.test(c.overflowY) && e.scrollHeight - e.clientHeight > 3); }).map(e => e.tagName + '.' + e.className + ' ' + (e.scrollWidth - e.clientWidth) + '/' + (e.scrollHeight - e.clientHeight))""")
            check(f'nothing_cut_{tag}', not cut, cut[:6])
            # the example lives: each number has its chart, each period its sums, each page opens
            a = {k: num(pg.inner_text(f'#win [data-n={k}]')) for k in ('net', 'revenue', 'orders')}
            for k in ('revenue', 'margin', 'orders', 'net'):
                pg.click(f'#win [data-w=metric][data-v={k}]'); pg.wait_for_timeout(60)
                check(f'example_{k}_{tag}', pg.get_attribute(f'#win [data-v={k}][data-w=metric]', 'aria-selected') == 'true' and pg.locator('#win .chart .c').count() == 30)
            pg.click('#win [data-w=range][data-v=d7]'); pg.wait_for_timeout(1000)
            b = {k: num(pg.inner_text(f'#win [data-n={k}]')) for k in a}
            check(f'example_period_{tag}', pg.locator('#win .chart .c').count() == 7 and all(b[k] < a[k] for k in a) and pg.locator('#win [data-n] *').count() == 0, (a, b))
            pages = pg.evaluate("[...document.querySelectorAll('#win .rail [data-v]')].map(x => x.dataset.v)")
            for p in pages:
                pg.evaluate("v => document.querySelector(`#win .rail [data-v=${v}]`).click()", p); pg.wait_for_timeout(40); over = pg.evaluate("(() => { const m = document.querySelector('#win .main'); return [m.scrollWidth - m.clientWidth, m.scrollHeight - m.clientHeight]; })()")
                check(f'example_page_{p}_{tag}', pg.get_attribute(f'#win .rail [data-v={p}]', 'aria-current') == 'page' and pg.locator('#win .card').count() >= 1 and over[0] <= 1 and (over[1] <= 2 or p in ('home', 'finance')), over)
            check(f'example_pages_{tag}', len(pages) == 10)
            # a picture of a button is not a button; the live ones can be reached from the keyboard
            check(f'no_dead_buttons_{tag}', pg.evaluate("[...document.querySelectorAll('main button, main input')].filter(e => !e.closest('#win')).length") == 0)
            if w == 1440:
                pg.evaluate("document.querySelector('#abacus').scrollIntoView({ block: 'center', behavior: 'instant' })"); pg.wait_for_timeout(3200)
                n = pg.evaluate("(() => { const b = document.querySelector('#abacus').getBoundingClientRect(), mid = b.left + b.width / 2, g = k => [...document.querySelectorAll('#abacus .' + k)].map(e => e.getBoundingClientRect()); return { u: g('u').length, p: g('p').length, e: g('e').length, y: g('y').length, wait: document.querySelector('#abacus').classList.contains('wait'), inside: [...document.querySelectorAll('#abacus i')].every(e => { const r = e.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right + 1; }), first: g('u')[0].left - b.left, last: b.right - g('y').at(-1).right }; })()")
                check(f'abacus_{tag}', (n['u'], n['p'], n['e'], n['y']) == (29, 40, 6, 25) and not n['wait'] and n['inside'] and n['first'] < 20 and n['last'] < 20, n)
                check(f'header_stays_{tag}', abs(pg.evaluate("document.querySelector('.top').getBoundingClientRect().top")) < 1 and pg.evaluate("document.documentElement.classList.contains('stuck')"))
            ctx.close()
    # themes, the way into the cabinet, old links
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}, color_scheme='light'); pg = ctx.new_page(); pg.goto(BASE); pg.wait_for_timeout(300); bg = lambda: pg.evaluate('getComputedStyle(document.body).backgroundColor'); light = bg()
    pg.emulate_media(color_scheme='dark'); pg.reload(); pg.wait_for_timeout(300); check('dark_by_system', bg() != light, bg())
    pg.evaluate("localStorage.setItem('hisob.theme', 'light')"); pg.reload(); pg.wait_for_timeout(300); check('chosen_theme_wins', bg() == light)
    pg.click('header [data-cta]'); pg.wait_for_selector('input[name=token]'); check('button_opens_sign_in', pg.url.endswith('app.html') and pg.locator('a.lback').first.get_attribute('href') == './')
    pg.evaluate("localStorage.setItem('hisob.token', 'x')"); pg.goto(BASE); pg.wait_for_timeout(400); check('connected_sees_open', pg.inner_text('header [data-cta]').strip() == 'Открыть кабинет' and '/app.html' not in pg.url, pg.inner_text('header [data-cta]'))
    pg.evaluate("localStorage.removeItem('hisob.token')"); pg.goto('about:blank'); pg.goto(BASE + '#finance'); pg.wait_for_timeout(700); check('old_links_open_cabinet', '/app.html#finance' in pg.url, pg.url)
    pg.goto('about:blank'); pg.goto(BASE + '#faq'); pg.wait_for_timeout(500); check('own_anchors_stay', pg.url.endswith('#faq')); ctx.close()
    for lang in ('', 'uz/'):
        ctx = br.new_context(viewport={'width': 1024, 'height': 768}, reduced_motion='reduce'); pg = ctx.new_page(); pg.goto(BASE + lang); pg.wait_for_timeout(500); pg.click('#win [data-w=range][data-v=d7]')
        check(f'less_motion_{lang or "ru"}', pg.evaluate("document.getAnimations().filter(a => a.effect.getComputedTiming().duration > 1).length") == 0 and not pg.evaluate("document.querySelector('#abacus').classList.contains('wait')")); ctx.close()
        ctx = br.new_context(viewport={'width': 1024, 'height': 768}, java_script_enabled=False); pg = ctx.new_page(); pg.goto(BASE + lang); pg.wait_for_timeout(300)
        check(f'without_scripts_{lang or "ru"}', pg.locator('#win .kpi').count() == 4 and pg.locator('h1').is_visible()); ctx.close()
    br.close()
bad = {k: v for k, v in checks.items() if v != 'OK'}
print(json.dumps({'checks': len(checks), 'failed': bad, 'errors': sorted(set(errs))[:8]}, ensure_ascii=False, indent=1)); sys.exit(1 if bad or errs else 0)
