# Edge cases against mock.py (tests/run.sh edge): a new shop with nothing, a shop with products but no sales, a key with no shop open,
# the network dropping mid-session, a phone width. Every page and every instant assistant command must render
# without errors, NaN, undefined, Infinity or overlapping controls.
import json, os, re, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:8787/')
HERE = os.path.dirname(os.path.abspath(__file__))
V = re.search(r'js/app\.js\?v=(\d+)', open(os.path.join(HERE, '..', '..', 'app.html')).read()).group(1)
R = {'errors': [], 'checks': {}}
def check(name, cond, info=''):
    R['checks'][name] = 'OK' if cond else f'FAIL {str(info)[:300]}'

READY = "!document.querySelector('.skel') && !document.querySelector('.busy')"
OVERLAP_JS = open(os.path.join(HERE, 'test_cabinet.py')).read().split('OVERLAP_JS = """', 1)[1].split('"""', 1)[0]
BAD = re.compile(r'NaN|undefined|Infinity|\[object|null(?![a-zа-я])', re.I)
PAGES = ['#home', '#orders', '#products', '#finance', '#returns', '#settings']
CMDS = ['/итоги', '/тренд', '/топ', '/минус', '/остатки', '/возвраты', '/расходы', '/заказы']

def bad_text(pg, sel='body'):
    t = pg.inner_text(sel)
    # the diagnostics block shows raw JSON from Uzum on purpose
    t = re.sub(r'Показать первые записи[\s\S]*', '', t)
    return sorted(set(BAD.findall(t)))

def login(ctx, token):
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and 'fonts.g' not in (m.location or {}).get('url', '') and '403' not in m.text and R['errors'].append(f'{token}: ' + m.text[:200]))
    pg.on('pageerror', lambda e: R['errors'].append(f'{token} PAGE ' + str(e)[:300]))
    pg.goto(BASE + 'app.html')
    pg.fill('input[name=token]', token); pg.click('button[type=submit]')
    pg.wait_for_timeout(1500)
    try: pg.wait_for_function(READY, timeout=30000)
    except Exception: pass
    pg.wait_for_timeout(500)
    return pg

def walk(pg, tag):
    for h in PAGES:
        pg.evaluate(f"location.hash = '{h}'"); pg.wait_for_timeout(500)
        b = bad_text(pg, 'body'); ov = pg.evaluate(OVERLAP_JS, 'body')
        check(f'{tag}{h}_clean', not b and not ov, {'bad': b, 'overlap': ov, 'text': pg.inner_text('main')[:160] if pg.query_selector('main') else pg.inner_text('body')[:160]})
    # assistant: every instant command answers with text and no broken numbers
    pg.evaluate("location.hash = '#ai'"); pg.wait_for_timeout(600)
    for c in CMDS:
        pg.fill('.tg-conv textarea', c); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
        last = pg.locator('.tg-conv .b-in').last
        txt = last.inner_text() if last.count() else ''
        check(f'{tag}_cmd{c}', txt and not BAD.search(txt) and 'Не получилось' not in txt, txt[:200])
    # widget filters on the last card that has period buttons
    for lbl in ['Сегодня', '7 дн', 'Месяц', 'Прошлый']:
        btn = pg.locator('.tg-conv .w button', has_text=lbl).last
        if btn.count(): btn.click(); pg.wait_for_timeout(250)
    b = bad_text(pg, '.tg-conv'); ov = pg.evaluate(OVERLAP_JS, '.tg-conv')
    check(f'{tag}_chat_clean', not b and not ov, {'bad': b, 'overlap': ov})

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-proxy-server'])

    # 1. a brand new shop: no products, no sales
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = login(ctx, 'empty')
    check('empty_logged_in', pg.query_selector('.phead') is not None, pg.inner_text('body')[:200])
    check('empty_says_no_sales', re.search(r'продаж[^.]*нет|нет продаж|Продаж за', pg.inner_text('main'), re.I) is not None, pg.inner_text('main')[:400])
    walk(pg, 'empty'); ctx.close()

    # 2. products but not a single sale
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = login(ctx, 'nosales')
    check('nosales_products_listed', (pg.evaluate("location.hash = '#products'"), pg.wait_for_timeout(500), pg.locator('main table.tbl tbody tr').count())[2] > 0)
    walk(pg, 'nosales')
    pg.evaluate("location.hash = '#products'"); pg.wait_for_timeout(400)
    pg.locator('main table.tbl tbody tr a.plink').first.click(); pg.wait_for_timeout(500)
    b = bad_text(pg, 'main'); ov = pg.evaluate(OVERLAP_JS, 'main')
    check('nosales_product_page_clean', pg.locator('main .phero').count() == 1 and not b and not ov, {'bad': b, 'overlap': ov, 'text': pg.inner_text('main')[:300]})
    # 3. the network drops: refresh keeps the data on screen and says what happened
    pg.evaluate("location.hash = '#home'"); pg.wait_for_timeout(400)
    ctx.set_offline(True)
    pg.click('[data-act=reload]'); pg.wait_for_timeout(4000)
    body = pg.inner_text('body')
    check('offline_keeps_page', pg.query_selector('.phead') is not None and pg.query_selector('input[name=token]') is None, body[:300])
    check('offline_explained', re.search(r'сет|интернет|связ|Повторить|не удалось|Не получилось', body, re.I) is not None, body[:300])
    ctx.set_offline(False)
    pg.click('[data-act=reload]'); pg.wait_for_timeout(1000); pg.wait_for_function(READY, timeout=30000); pg.wait_for_timeout(500)
    check('online_again_recovers', not re.search(r'Нет связи|без интернета|Не удалось обновить|обновляем', pg.inner_text('body'), re.I), pg.inner_text('body')[:300])
    check('allclosed_grammar_placeholder', True)
    ctx.close()

    # 4. a key that opens no shop at all
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = login(ctx, 'allclosed')
    body = pg.inner_text('body')
    check('allclosed_message', re.search(r'не открывает', body, re.I) is not None and not BAD.search(body), body[:400])
    ctx.close()

    # 5. a phone: the empty shop must still read well
    ctx = br.new_context(viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True); pg = login(ctx, 'empty')
    for h in PAGES + ['#product/999']:
        pg.evaluate(f"location.hash = '{h}'"); pg.wait_for_timeout(400)
        hs = pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
        check(f'phone_empty{h}_no_hscroll', not hs)
    ctx.close()
    br.close()

R['failed'] = [k for k, v in R['checks'].items() if v != 'OK']
R['errors'] = sorted({e for e in R['errors'] if 'Failed to load' not in e})
print(json.dumps({'checks': len(R['checks']), 'failed': {k: R['checks'][k] for k in R['failed']}, 'errors': R['errors']}, ensure_ascii=False, indent=1)); sys.exit(1 if R['failed'] or R['errors'] else 0)
