#!/usr/bin/env python3
"""The site (index.html, uz/index.html): links, languages, themes, the 3D abacus and its story, the count of one's own
product, the rows that can be tried, the example window, phones; the flat abacus where there is no WebGL.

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
GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']  # WebGL2 without a graphics card
SOFT = 'window.hisobSoft3d = true'  # the page itself takes the flat abacus when there is no graphics card
BEADS = "(() => { const a = document.getElementById('stage').abacus; return a && a.num; })()"


def ready(pg):
    pg.wait_for_function("document.getElementById('stage').dataset.ready", timeout=30000)


def calm(pg, ms=15000):
    """waits until the abacus has nothing left to move"""
    pg.wait_for_timeout(250)
    try: pg.wait_for_function("(() => { const a = document.getElementById('stage').abacus; return !a || a.asleep; })()", timeout=ms)
    except Exception: errs.append('the abacus does not come to rest')


def part(pg, k):
    """scrolls to a part of the story, its heading where people read"""
    pg.evaluate("""k => { const e = document.querySelector(`[data-act="${k}"]`), h = e.querySelector('h1, h2').getBoundingClientRect(), sc = document.querySelector('.scene'), wide = getComputedStyle(sc).getPropertyValue('--wide').trim() === '1', top = wide ? 64 : sc.offsetHeight + 58; scrollTo({ top: k ? scrollY + h.top - (wide ? innerHeight * .4 : top + 40) : 0, behavior: 'instant' }); }""", k); calm(pg)


with sync_playwright() as pw:
    br = pw.chromium.launch(args=GL)
    for w, h in ((1440, 900), (1000, 800), (390, 844), (340, 700)):
        for lang, path in (('ru', ''), ('uz', 'uz/')):
            phone, full = w < 700, (w, lang) in ((1440, 'ru'), (390, 'uz'))  # the whole story once on a computer and once on a phone: here it is drawn without a graphics card, slowly
            ctx = br.new_context(viewport={'width': w, 'height': h}, is_mobile=phone, has_touch=phone, timezone_id='Asia/Tashkent'); ctx.add_init_script(SOFT); pg = ctx.new_page(); tag = f'{lang}_{w}'
            pg.on('pageerror', lambda e: errs.append(tag + ' ' + str(e)[:200])); pg.on('console', lambda m: m.type == 'error' and errs.append(tag + ' ' + m.text[:200]))
            pg.goto(BASE + path); pg.wait_for_selector('#win .kpi'); ready(pg); pg.wait_for_timeout(1200); calm(pg)
            check(f'language_{tag}', pg.evaluate('document.documentElement.lang') == lang and pg.locator('h1').count() == 1)
            check(f'no_sideways_{tag}', pg.evaluate('Math.max(document.documentElement.scrollWidth, innerWidth)') <= w, pg.evaluate('[document.documentElement.scrollWidth, innerWidth]'))
            ids = set(pg.evaluate("[...document.querySelectorAll('[id]')].map(e => e.id)")); hrefs = pg.evaluate("[...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href'))")
            check(f'links_{tag}', not [x for x in hrefs if x == '#' or (x.startswith('#') and x[1:] not in ids)] and len(ids) == len(pg.evaluate("[...document.querySelectorAll('[id]')].map(e => e.id)")), hrefs)
            check(f'button_to_cabinet_{tag}', all(a == ('app.html' if lang == 'ru' else '../app.html') for a in pg.evaluate("[...document.querySelectorAll('[data-cta]')].map(a => a.getAttribute('href'))")))
            text = pg.inner_text('body')
            if lang == 'uz':
                cyr = sorted(set(re.findall(r'[А-Яа-яЁё]+', text)) - {'Русский'}); check(f'all_in_uzbek_{tag}', not cyr, cyr[:12])
            # nothing in the page is cut: every text fits its box, tables on a phone show all their columns
            cut = pg.evaluate("""[...document.querySelectorAll('main *, header *, footer *')].filter(e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); if (r.width < 4 || c.textOverflow === 'ellipsis' || e.closest('#win .rail, .plans, .last, .chart, .sr, .scene')) return false;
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
            # nothing outside the window looks like a control and does nothing: every one belongs to a part that answers
            check(f'no_dead_buttons_{tag}', not pg.evaluate("[...document.querySelectorAll('main button, main input')].filter(e => !e.closest('#win, #own, [data-demo]')).map(e => e.outerHTML.slice(0, 90))"))
            # the story: a hundred beads of revenue, others take theirs one after another, 25 stay with the seller
            check(f'three_dimensions_{tag}', pg.evaluate("!document.getElementById('stage').dataset.flat && !!document.querySelector('.scene canvas').offsetWidth"))
            for k, want in ((0, (29, 40, 6, 25)), (9, (0, 0, 0, 100)), (1, (29, 0, 0, 71)), (2, (29, 40, 0, 31)), (3, (29, 40, 6, 25))) if full else ((2, (29, 40, 0, 31)),):
                if k == 9: pg.evaluate("scrollTo({ top: document.getElementById('stage').marks()[0].from - 5, behavior: 'instant' })"); calm(pg)  # the first screen has gone: the whole revenue is back
                else: part(pg, k)
                n = pg.evaluate(BEADS); got = (n['u'], n['p'], n['e'], n['y'])
                tags = pg.evaluate("[...document.querySelectorAll('.tags li:not(.off)')].map(li => { const r = li.getBoundingClientRect(), s = document.querySelector('.scene').getBoundingClientRect(); return [li.dataset.k, li.firstChild.textContent, r.top, r.bottom, r.right <= innerWidth && r.top >= s.top && r.bottom <= s.bottom + 1]; })")
                over = any(a[3] > b[2] + 1 for a, b in zip(tags, tags[1:]))
                check(f'story_{k}_{tag}', got == want and [num(x[1]) for x in tags] == [x for x in want if x], (got, tags)); check(f'words_beside_{k}_{tag}', all(x[4] for x in tags) and not over, tags)
            # the reader's own product: the slider and the typed number agree, a hundred beads always, a loss is red
            part(pg, 4); say = lambda: num(pg.inner_text('.sumup b')); b0 = pg.evaluate(BEADS)
            check(f'own_first_{tag}', say() == 31200 and sum(b0.values()) == 100 and b0['y'] == 24, (say(), b0))
            if full:
                pg.fill('[name=v-price]', '80000'); pg.evaluate('document.activeElement.blur()'); pg.wait_for_timeout(200); calm(pg); b1 = pg.evaluate(BEADS)  # on a phone the abacus leaves the top while a sum is typed
                check(f'own_loss_{tag}', say() == 80000 * 0.8 - 72000 and 'apr' in pg.get_attribute('.sumup', 'class') and b1['y'] == 10 and sum(b1.values()) == 100 and pg.evaluate("getComputedStyle(document.querySelector('.tags [data-k=y] b')).color") != pg.evaluate("getComputedStyle(document.querySelector('.tags [data-k=u] b')).color"), (say(), b1))
                pg.evaluate("(() => { const r = document.querySelector('[name=r-purchase]'); r.value = 300; r.dispatchEvent(new Event('input', { bubbles: true })); })()"); calm(pg)
                buy = num(pg.input_value('[name=v-purchase]')); check(f'own_slider_{tag}', 1000 < buy < 64000 and say() == 80000 * 0.8 - 8000 - buy and sum(pg.evaluate(BEADS).values()) == 100, (buy, say()))
                pg.fill('[name=v-price]', ''); pg.wait_for_timeout(80); check(f'own_empty_{tag}', pg.inner_text('.sumup b') == '—'); pg.fill('[name=v-price]', '129000'); calm(pg)
            # the rows: a price, a bid, a delivery, one's own price, questions
            d = lambda k, s='': pg.locator(f'[data-demo={k}] {s}'); slide = lambda k, name, v: (pg.evaluate("([k, n, v]) => { const r = document.querySelector(`[data-demo=${k}] [data-pull=${n}] input`); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); }", [k, name, v]), pg.wait_for_timeout(40))
            was = d('products', '.cur').inner_text(); slide('products', 'price', 285000); now = d('products', '.cur').inner_text()
            check(f'try_price_{tag}', '17' in was and '11' in now and '285' in d('products', '[data-o]').inner_text() and d('products', '.cur .apr').count() == 0 and d('products', '[data-back]').count() == 1, (was, now))
            d('products', '[data-back]').click(); pg.wait_for_timeout(900); check(f'try_price_back_{tag}', d('products', '.cur').inner_text() == was and d('products', '[data-back]').count() == 0, d('products', '.cur').inner_text())
            d('products', 'tbody tr').first.click(); pg.wait_for_timeout(80); check(f'try_pick_{tag}', d('products', 'tbody tr').first.get_attribute('class') == 'cur' and '129' in d('products', '[data-o]').inner_text())
            slide('ads', 'bid', 7); check(f'try_bid_{tag}', '21' in d('ads', '.cur').inner_text() and d('ads', '.cur .pill.ok').count() == 1, d('ads', '.cur').inner_text())
            slide('stock', 'lead', 3); a = d('stock', '[data-part=say]').inner_text(); slide('stock', 'cover', 60); b = d('stock', 'tbody').inner_text(); check(f'try_delivery_{tag}', '1' in a and '192' in b and '182' in b, (a, b))
            slide('market', 'mine', 53000); check(f'try_mine_{tag}', d('market', '.apr').count() == 0 and d('market', '.gain').count() == 3, d('market').inner_text()[:200])
            d('ai', '[data-q="1"]').click(); pg.wait_for_timeout(1100); check(f'try_question_{tag}', d('ai', '.talk.on').count() == 1 and d('ai', '.talk.on').get_attribute('data-talk') == '1' and d('ai', '.talk.on .eline').first.is_visible() and '14' in d('ai', '.talk.on').inner_text())
            d('ai', '[data-q="0"]').click(); pg.wait_for_timeout(1100); d('ai', '[data-do=yes]').click(); pg.wait_for_timeout(1000); check(f'try_yes_{tag}', d('ai', '.kb-done').count() == 1 and '285' in d('products', '[data-o]').inner_text() and '11' in d('products', '.cur').inner_text(), d('products', '.cur').inner_text())
            check(f'no_sideways_after_{tag}', pg.evaluate('document.documentElement.scrollWidth') <= w)
            if w == 1440: check(f'header_stays_{tag}', abs(pg.evaluate("document.querySelector('.top').getBoundingClientRect().top")) < 1 and pg.evaluate("document.documentElement.classList.contains('stuck')"))
            ctx.close()
    # themes, the way into the cabinet, old links
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}, color_scheme='light', reduced_motion='reduce'); pg = ctx.new_page(); pg.goto(BASE); pg.wait_for_timeout(300); bg = lambda: pg.evaluate('getComputedStyle(document.body).backgroundColor'); light = bg()
    pg.emulate_media(color_scheme='dark'); pg.reload(); pg.wait_for_timeout(300); check('dark_by_system', bg() != light, bg())
    pg.evaluate("localStorage.setItem('hisob.theme', 'light')"); pg.reload(); pg.wait_for_timeout(300); check('chosen_theme_wins', bg() == light)
    pg.click('header [data-cta]'); pg.wait_for_selector('input[name=token]'); check('button_opens_sign_in', pg.url.endswith('app.html') and pg.locator('a.lback').first.get_attribute('href') == './')
    pg.evaluate("localStorage.setItem('hisob.token', 'x')"); pg.goto(BASE); pg.wait_for_timeout(400); check('connected_sees_open', pg.inner_text('header [data-cta]').strip() == 'Открыть кабинет' and '/app.html' not in pg.url, pg.inner_text('header [data-cta]'))
    pg.evaluate("localStorage.removeItem('hisob.token')"); pg.goto('about:blank'); pg.goto(BASE + '#finance'); pg.wait_for_timeout(700); check('old_links_open_cabinet', '/app.html#finance' in pg.url, pg.url)
    pg.goto('about:blank'); pg.goto(BASE + '#faq'); pg.wait_for_timeout(500); check('own_anchors_stay', pg.url.endswith('#faq')); ctx.close()
    for lang in ('', 'uz/'):
        ctx = br.new_context(viewport={'width': 1024, 'height': 768}, reduced_motion='reduce'); ctx.add_init_script(SOFT); pg = ctx.new_page(); pg.goto(BASE + lang); ready(pg); pg.wait_for_timeout(300); n = pg.evaluate(BEADS); pg.click('#win [data-w=range][data-v=d7]'); pg.wait_for_timeout(300)
        check(f'less_motion_{lang or "ru"}', pg.evaluate("document.getAnimations().filter(a => a.effect.getComputedTiming().duration > 1).length") == 0 and n['y'] == 25 and pg.evaluate("document.getElementById('stage').abacus.asleep"), n); ctx.close()
        ctx = br.new_context(viewport={'width': 1024, 'height': 768}, java_script_enabled=False); pg = ctx.new_page(); pg.goto(BASE + lang); pg.wait_for_timeout(300)
        check(f'without_scripts_{lang or "ru"}', pg.locator('#win .kpi').count() == 4 and pg.locator('h1').is_visible() and pg.locator('#abacus').is_visible() and not pg.locator('.try').first.is_visible()); ctx.close()
    # the hand: a bead slides along its rod and pushes the others; beside the beads the abacus turns and comes back
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}); ctx.add_init_script(SOFT); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append('hand ' + str(e)[:200])); pg.goto(BASE); ready(pg); pg.wait_for_timeout(1500); calm(pg)
    at = pg.evaluate("(() => { const a = document.getElementById('stage').abacus, r = a.canvas.getBoundingClientRect(), p = a.at(a.x[93], a.rowY(9), 0.18), q = a.at(a.x[99] + 3.9, a.rowY(9), 0.18), e = a.at(0, a.rowY(0) + 3, 0); return [p[0] + r.left, p[1] + r.top, q[0] + r.left, q[1] + r.top, e[0] + r.left, r.top + 90]; })()")
    pg.mouse.move(at[0], at[1]); pg.mouse.down(); pg.mouse.move(at[2], at[3], steps=6); pg.mouse.up(); calm(pg); n = pg.evaluate(BEADS); check('hand_pushes_beads', n['y'] == 18 and sum(n.values()) == 100 and pg.evaluate("document.querySelector('.tags [data-k=y] b').textContent") == '18' and pg.evaluate("document.querySelector('.hint').classList.contains('off')"), n)
    x = pg.evaluate("[...document.getElementById('stage').abacus.x]"); check('nothing_through_the_posts', all(abs(v) < 6.75 for v in x) and all(x[i + 1] - x[i] > 0.94 for i in range(99) if i % 10 != 9), [round(v, 2) for v in x[90:]])
    near = lambda: pg.evaluate("(() => { const a = document.getElementById('stage').abacus; return a.at(6, 0, 0)[1] - a.at(-6, 0, 0)[1]; })()"); y0 = near(); pg.mouse.move(at[4], at[5]); pg.mouse.down(); pg.mouse.move(at[4] + 160, at[5] + 10, steps=5); pg.wait_for_timeout(200); y1 = near(); pg.mouse.up(); check('hand_turns', abs(y1 - y0) > 8, (y0, y1)); pg.wait_for_timeout(3500); calm(pg, 20000); pg.mouse.move(720, 450); calm(pg); check('comes_back', abs(near() - y0) < 6, (y0, near()))
    pg.evaluate("document.querySelector('#faq').scrollIntoView({ behavior: 'instant' })"); pg.wait_for_timeout(600); check('sleeps_out_of_sight', pg.evaluate("document.getElementById('stage').abacus.asleep")); pg.evaluate("document.querySelector('.scene canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()"); pg.wait_for_timeout(2600); check('lost_context_flat', pg.evaluate("document.getElementById('stage').dataset.flat") == '1'); ctx.close()
    # a phone in the hand, with real touches: the page scrolls over the beads and the rods, a finger that goes sideways leads them, a tap throws them
    ctx = br.new_context(viewport={'width': 390, 'height': 664}, device_scale_factor=2, is_mobile=True, has_touch=True); ctx.add_init_script(SOFT); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append('touch ' + str(e)[:200])); pg.goto(BASE); ready(pg); pg.wait_for_timeout(1500); calm(pg); cdp = ctx.new_cdp_session(pg)
    def finger(*pts, n=14):
        way = [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for a, b in zip(pts, pts[1:]) for i in range(1, n + 1)]; send = lambda k, q: cdp.send('Input.dispatchTouchEvent', {'type': k, 'touchPoints': [{'x': q[0], 'y': q[1], 'id': 1}] if q else []})
        send('touchStart', pts[0]); pg.wait_for_timeout(20); [(send('touchMove', q), pg.wait_for_timeout(12)) for q in way]; send('touchEnd', None); pg.wait_for_timeout(700)
    spot = lambda i, dx=0: pg.evaluate("([i, dx]) => { const a = document.getElementById('stage').abacus, r = a.canvas.getBoundingClientRect(), q = a.at(a.x[i] + dx, a.rowY(i / 10 | 0), .18); return [q[0] + r.left, q[1] + r.top]; }", [i, dx]); y = lambda: pg.evaluate('scrollY'); top = lambda: (pg.evaluate("scrollTo({ top: 0, behavior: 'instant' })"), pg.wait_for_timeout(500), calm(pg))
    q = spot(45); finger(q, (q[0], q[1] - 260)); check('page_scrolls_over_beads', y() > 150, y()); top()
    finger(spot(93), spot(93, 5)); calm(pg); n = pg.evaluate(BEADS); check('finger_leads_beads', n['y'] == 18 and y() == 0, (n, y())); finger(spot(84)); calm(pg); m = pg.evaluate(BEADS); check('tap_throws_beads', m['y'] == 12 and sum(m.values()) == 100, m)
    for name, sel in (('own', '[name=r-price]'), ('row', '[data-demo=products] input')):
        rod = lambda: pg.evaluate("s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return [r.left, r.top + r.height / 2, r.width, (e.value - e.min) / (e.max - e.min), e.value]; }", sel); place = lambda r: r[0] + 13 + (r[2] - 26) * r[3]
        near = lambda: (pg.evaluate("s => { const r = document.querySelector(s).getBoundingClientRect(); scrollTo({ top: scrollY + r.top - innerHeight * .6, behavior: 'instant' }); }", sel), pg.wait_for_timeout(400))
        near(); r = rod(); y0 = y(); far = r[0] + r[2] * (.85 if r[3] < .5 else .15); finger((far, r[1]), (far, r[1] - 220)); check(f'page_scrolls_over_rod_{name}', y() - y0 > 120 and rod()[4] == r[4], (y() - y0, r[4], rod()[4]))
        near(); r = rod(); finger((place(r), r[1]), (place(r) + 60, r[1] + 4)); check(f'finger_leads_slider_{name}', abs(place(rod()) - place(r) - 60) < 4, (place(r), place(rod())))
        near(); r = rod(); a = r[0] + r[2] * .15; finger((a, r[1]), (a + 100, r[1] + 5), n=24); check(f'slider_comes_to_finger_{name}', abs(place(rod()) - a - 100) < 5, (a + 100, place(rod()))); near(); r = rod(); finger((r[0] + r[2] * .3, r[1])); check(f'tap_moves_slider_{name}', abs(place(rod()) - r[0] - r[2] * .3) < 5, (r[0] + r[2] * .3, place(rod())))
    # the keyboard takes half of the screen: the field is not behind the abacus, and the abacus comes back with the keyboard gone
    pg.evaluate("(() => { const v = visualViewport; let h = null; Object.defineProperty(v, 'height', { get: () => h || innerHeight, configurable: true }); window.keyboard = x => { h = x ? innerHeight - 300 : null; v.dispatchEvent(new Event('resize')); }; const r = document.querySelector('[name=v-price]').getBoundingClientRect(); scrollTo({ top: scrollY + r.top - innerHeight * .75, behavior: 'instant' }); })()"); pg.wait_for_timeout(400)
    low = lambda: pg.evaluate("document.querySelector('.scene').getBoundingClientRect().bottom"); b0 = low(); pg.tap('[name=v-price]'); pg.evaluate('keyboard(true)'); pg.wait_for_timeout(400); b1 = low(); pg.evaluate('keyboard(false)'); pg.wait_for_timeout(400); check('keyboard_frees_the_field', b0 > 250 and b1 < 0 and low() == b0, (b0, b1, low()))
    # another app was open: the picture card is taken away and given back, the abacus stays in 3D
    pg.evaluate("document.activeElement.blur()"); top(); pg.evaluate("(() => { const g = document.querySelector('.scene canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); g.loseContext(); setTimeout(() => g.restoreContext(), 500); })()"); pg.wait_for_timeout(1200); part(pg, 2); n = pg.evaluate(BEADS); check('card_given_back', not pg.evaluate("document.getElementById('stage').dataset.flat") and n and (n['u'], n['p']) == (29, 40), n); ctx.close()
    # the saving mode gives thirty frames a second to everything, a weak card is slower the more pixels it has: at rest the abacus is sharp in both
    for name, cost in (('saving_mode', 'd => 33.34'), ('weak_card', 'd => Math.max(16.7, Math.ceil(d * d * 5 / 16.7) * 16.7)')):
        ctx = br.new_context(viewport={'width': 390, 'height': 664}, device_scale_factor=3, is_mobile=True, has_touch=True); ctx.add_init_script(SOFT + '; { const cost = ' + cost + "; let q = [], on = false, id = 0, t = 0; window.requestAnimationFrame = f => { q.push([++id, f]); if (!on) { on = true; setTimeout(() => { on = false; const l = q, c = document.querySelector('.scene canvas'); q = []; t += cost(c ? c.width / c.clientWidth : 1); l.forEach(([, g]) => g(t)); }, 3); } return id; }; window.cancelAnimationFrame = i => { q = q.filter(x => x[0] !== i); }; }"); pg = ctx.new_page(); pg.goto(BASE); ready(pg); seen = []
        for _ in range(14): pg.wait_for_timeout(250); seen.append(pg.evaluate("(() => { const c = document.querySelector('.scene canvas'); return c.width / c.clientWidth; })()"))
        calm(pg); pg.wait_for_timeout(500); end = pg.evaluate("(() => { const c = document.querySelector('.scene canvas'); return c.width / c.clientWidth; })()"); check(f'sharp_{name}', abs(end - 3) < .02 and min(seen) < 2 and not pg.evaluate("document.getElementById('stage').dataset.flat"), (seen, end)); ctx.close()
    # a phone on its side: the text beside the abacus, nothing under the camera; large letters on a small phone
    for lang in ('', 'uz/'):
        ctx = br.new_context(viewport={'width': 852, 'height': 340}, device_scale_factor=2, is_mobile=True, has_touch=True); ctx.add_init_script(SOFT); pg = ctx.new_page(); ctx.new_cdp_session(pg).send('Emulation.setSafeAreaInsetsOverride', {'insets': {'left': 59, 'right': 59, 'bottom': 21, 'top': 0}}); pg.goto(BASE + lang); ready(pg); pg.wait_for_timeout(1500); calm(pg); part(pg, 2); n = pg.evaluate(BEADS)
        side = pg.evaluate("[...document.querySelectorAll('.top .logo, .top .btn, h1, h2, .act p, .tags li:not(.off), .foot2 a, .card')].filter(e => !e.closest('#win')).map(e => { const r = e.getBoundingClientRect(); return [r.left, innerWidth - r.right, e.className || e.tagName]; }).filter(x => x[0] < 58.5 || x[1] < 58.5)"); box = pg.evaluate("(() => { const r = document.querySelector('.scene').getBoundingClientRect(); return [r.top, r.bottom]; })()")
        check(f'phone_on_its_side_{lang or "ru"}', not side and (n['u'], n['p']) == (29, 40) and abs(box[0]) < 1 and pg.evaluate('document.documentElement.scrollWidth') <= 852, (side[:4], n, box)); ctx.close()
    ctx = br.new_context(viewport={'width': 360, 'height': 640}, is_mobile=True, has_touch=True); ctx.add_init_script(SOFT); pg = ctx.new_page(); pg.goto(BASE); ready(pg); pg.wait_for_timeout(1500); pg.evaluate("(() => { const l = [...document.querySelectorAll('body, body *')].filter(e => !e.closest('svg')), f = l.map(e => [parseFloat(getComputedStyle(e).fontSize), getComputedStyle(e).lineHeight]); l.forEach((e, i) => { e.style.fontSize = f[i][0] * 1.3 + 'px'; if (/px$/.test(f[i][1])) e.style.lineHeight = parseFloat(f[i][1]) * 1.3 + 'px'; }); dispatchEvent(new Event('resize')); })()"); pg.wait_for_timeout(500); calm(pg)
    wide = pg.evaluate("[...document.querySelectorAll('.top .btn, .tags li:not(.off), h1, .lead, .big')].map(e => [e.textContent.slice(0, 20), e.getBoundingClientRect().right]).filter(x => x[1] > innerWidth - 4)"); check('large_letters_fit', not wide, wide); ctx.close()
    # Safari before 16.4 does not start a page that has «(?<=…)» or «(?<!…)» anywhere in its scripts
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../js'); old = [f for f in sorted(os.listdir(here)) if re.search(r'^(?!\s*//).*\(\?<[=!]', re.sub(r'//[^\n]*', '', open(os.path.join(here, f), encoding='utf8').read()), re.M)]; check('old_iphones_can_read_it', not old, old); br.close()
    # no WebGL2, or it is drawn without a graphics card: the flat abacus tells the same story
    br = pw.chromium.launch(args=['--disable-gpu', '--enable-unsafe-swiftshader']); pg = br.new_page(); pg.goto(BASE); ready(pg); check('no_card_flat', pg.evaluate("document.getElementById('stage').dataset.flat") == '1' and pg.locator('#abacus').is_visible()); br.close()
    br = pw.chromium.launch(args=['--disable-3d-apis']); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append('flat ' + str(e)[:200])); pg.goto(BASE); ready(pg); many = lambda: pg.evaluate("Object.fromEntries(['u', 'p', 'e', 'y', 'r'].map(k => [k, document.querySelectorAll('#abacus i.' + k).length]))"); a = many(); part(pg, 1); b = many(); part(pg, 4); pg.fill('[name=v-price]', '80000'); pg.wait_for_timeout(100); c = many()
    check('flat_story', pg.locator('#abacus').is_visible() and (a['u'], a['p'], a['e'], a['y']) == (29, 40, 6, 25) and (b['u'], b['y']) == (29, 71) and c['r'] == 10 and sum(c.values()) == 100, (a, b, c)); check('flat_words', num(pg.inner_text('.tags [data-k=y] b')) == -8000, pg.inner_text('.tags [data-k=y] b')); br.close()
bad = {k: v for k, v in checks.items() if v != 'OK'}
print(json.dumps({'checks': len(checks), 'failed': bad, 'errors': sorted(set(errs))[:8]}, ensure_ascii=False, indent=1)); sys.exit(1 if bad or errs else 0)
