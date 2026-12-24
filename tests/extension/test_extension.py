"""End-to-end check of the browser extension and the page «Конкуренты» in a real Chromium.

Uzum's pages are stand-ins with the same objects in memory as the live site had on 24 Dec 2026; nothing goes to uzum.uz.
Needs: pip install playwright, and a server with Hisob on http://localhost:8787 whose data loads with HISOB_TEST_KEY.
"""
import json, os, sys, tempfile, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
APP = os.environ.get('HISOB_URL', 'http://localhost:8787/') + 'app.html'
KEY = os.environ.get('HISOB_TEST_KEY', 'ads-key')
SHOTS = Path(os.environ.get('SHOTS', tempfile.mkdtemp()))
R = {}
def check(name, ok, info=''):
    R[name] = 'OK' if ok else f'FAIL {str(info)[:400]}'

NUXT = '''<!doctype html><meta charset=utf-8><title>%s</title><body><div id="__nuxt"><h1>%s</h1><span data-test-id="text__product-banner"></span></div><script>
const ref = v => ({ __v_isRef: true, value: v }); const S = %s;
const el = document.querySelector('#__nuxt'); el.__vue_app__ = { config: { globalProperties: { $pinia: { state: { value: S.pinia } } } }, $nuxt: { payload: { data: Object.fromEntries(Object.entries(S.data || {}).map(([k, v]) => [k, ref(v)])) } } };
window.__state = S; document.querySelector('[data-test-id]').textContent = S.week || '';
</script>'''
VUE2 = '''<!doctype html><meta charset=utf-8><title>Поиск</title><body><noscript></noscript><div class="app"><a class="product-card">x</a></div><script>
document.querySelector('.app').__vue__ = { $root: { $store: { state: { filters: { initData: %s } } } } }; </script>'''
def sku(i, name, stock, price, typ='FBO'):
    return {'id': i, 'characteristics': [{'title': 'Цвет', 'value': {'text': name}}] if name else [], 'fullPrice': price * 3, 'purchasePrice': round(price * .99), 'ghostSellPrice': price, 'availableAmount': stock, 'stock': {'type': typ},
            'priceBlock': {'sellPrice': {'amount': round(price * .99)}, 'sellerPrice': {'amount': price}, 'fullPrice': {'amount': price * 3}}}
def pdp(pid, title, skus, week='', orders=4000):
    return {'week': week, 'pinia': {'pdp': {'product': {'id': pid, 'title': title, 'rating': 4.1, 'feedbackQuantity': 860, 'ordersAmount': orders, 'photos': [{'high': 'https://images.uzum.uz/a/t_product_540_high.jpg', 'low': 'https://images.uzum.uz/a/t_product_240_low.jpg'}],
            'category': {'id': 12980, 'title': 'Беспроводные наушники'}, 'seller': {'id': 102091, 'title': 'NEWW', 'url': 'neww', 'rating': 4.2}}, 'localizableTitle': {'titleRu': title, 'titleUz': 'x'}, 'skuList': skus}}, 'data': {}}
def card(pid, price, ad=False, title='', grp=None):
    return {'productId': pid, 'skuGroupId': grp or pid, 'title': title or f'Товар {pid}', 'skuId': grp or pid, 'photos': ['https://images.uzum.uz/b/t_product_540_high.jpg'], 'prices': {'sell': {'amount': price - 1}, 'seller': {'amount': price}}, 'promotion': {'bidId': None, 'advCpoId': 'x' if ad else None}, 'feedback': {'quantity': 10, 'rating': 4.5}}

def main():
    state = {}  # path → html
    ext = Path(tempfile.mkdtemp()); zipfile.ZipFile(ROOT / 'extension/hisob-extension.zip').extractall(ext)  # what the seller really installs
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), headless=True, channel='chromium', viewport={'width': 1280, 'height': 860}, timezone_id='Asia/Tashkent',
                                                   args=[f'--disable-extensions-except={ext}/hisob-extension', f'--load-extension={ext}/hisob-extension', '--no-proxy-server'])
        asked = []
        def uzum(route):
            u = route.request.url; asked.append((route.request.resource_type, u)); path = u.split('uzum.uz', 1)[1].split('?')[0]
            if u.startswith('https://uzum.uz/') and path in state: return route.fulfill(content_type='text/html', body=state[path])
            route.fulfill(status=404, body='')
        ctx.route('https://*.uzum.uz/**', uzum); ctx.route('https://uzum.uz/**', uzum)
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
        store = lambda: sw.evaluate('chrome.storage.local.get(null)')
        # moves the whole history «days» back in time, as if the looks so far had been made then
        shift = lambda d: sw.evaluate('''async d => { const o = await chrome.storage.local.get(null), ms = d * 864e5; for (const k in o) if (/^[psq]:/.test(k)) { const v = o[k]; v.t -= ms; (v.looks || []).forEach(x => x.t -= ms); (v.days || []).forEach(x => { x.t -= ms; x.d -= d; }); } await chrome.storage.local.set(o); }''', d)
        errs = []
        def page():
            pg = ctx.new_page(); pg.set_default_timeout(8000); pg.on('pageerror', lambda e: errs.append(str(e)[:300])); return pg

        # 1. Hisob sees the extension and tells it which goods are the seller's own
        app = page(); app.goto(APP); app.fill('input[name=token]', KEY); app.click('button[type=submit]')
        app.wait_for_selector('.kpis', timeout=60000); app.wait_for_function("!document.querySelector('.skel')", timeout=60000); app.wait_for_timeout(1500)
        mine = store().get('mine', []); check('own_goods_passed', len(mine) > 3, mine)
        own = mine[0]
        app.evaluate("location.hash = '#market'"); app.wait_for_timeout(600)
        check('installed_no_instructions', 'Расширение работает' in app.inner_text('main') and 'chrome://extensions' not in app.inner_text('main'), app.inner_text('main')[:300])

        # 2. a product: all variants, only what the page holds
        u = page(); P = '/ru/product/naushniki-3067184'
        state[P] = NUXT % ('t', 'Наушники', json.dumps(pdp(3067184, 'Беспроводные наушники <b>TWS</b>', [sku(1, 'Черный', 51, 36000), sku(2, 'Зеленый', 86, 36000, 'FBS'), sku(3, 'Белый', 478, 35000)], '272 человека купили на этой неделе'), ensure_ascii=False))
        u.goto('https://uzum.uz' + P); u.wait_for_timeout(2600)
        d = store().get('p:3067184') or {}; L = d.get('looks', [])
        check('product_saved', len(L) == 1 and L[0]['s'] == {'1': [51, 36000, 'FBO'], '2': [86, 36000, 'FBS'], '3': [478, 35000, 'FBO']} and L[0]['w'] == 272 and L[0]['pr'] == 35000, d)
        check('product_facts', d.get('shop', {}).get('title') == 'NEWW' and d.get('names', {}).get('1') == 'Черный' and L[0]['o'] == 4000 and L[0]['n'] == 860, d)
        check('panel_shown', u.locator('#hisob-panel').count() == 1)
        u.screenshot(path=str(SHOTS / 'panel-product.png'))
        # the panel's tree is closed to the page; its button is pressed by place
        box = lambda: u.evaluate("(() => { const h = document.querySelector('#hisob-panel'); return !!h; })()")
        check('panel_present', box())
        app.bring_to_front(); app.wait_for_timeout(900); t = app.inner_text('main')
        check('hisob_shows_seen', 'Недавно открывали' in t and 'Беспроводные наушники <b>TWS</b>' in t and '272' in t, t[:600])
        app.click('[data-mk=follow][data-id="3067184"]'); app.wait_for_timeout(900)
        check('follow_from_hisob', store()['p:3067184']['tracked'] is True and 'За кем следите' in app.inner_text('main'))

        # 3. three days later: sales by the stock, a restock is not taken for sales
        shift(3)
        state[P] = NUXT % ('t', 'Наушники', json.dumps(pdp(3067184, 'Беспроводные наушники <b>TWS</b>', [sku(1, 'Черный', 21, 36000), sku(2, 'Зеленый', 186, 36000, 'FBS'), sku(3, 'Белый', 418, 31500)], '290 человек купили на этой неделе'), ensure_ascii=False))
        u.bring_to_front(); u.reload(); u.wait_for_timeout(2600); u.screenshot(path=str(SHOTS / 'panel-again.png'))
        app.bring_to_front(); app.wait_for_timeout(900); row = app.locator('table[data-state="d:rivals"] tbody tr').first.inner_text()
        check('sales_counted', '≈ 30 в день' in row.replace('\u00a0', ' ') and '90 шт за 3 дня' in row.replace('\u00a0', ' '), row)
        check('price_drop_seen', '↓ 10%' in row.replace('\u00a0', ' ') and '31 500' in row.replace('\u00a0', ' '), row)
        app.screenshot(path=str(SHOTS / 'list.png'), full_page=True)
        app.click('table[data-state="d:rivals"] tbody tr td:nth-child(3)'); app.wait_for_timeout(500); t = app.inner_text('main').replace('\u00a0', ' ')
        check('row_opens_page', app.evaluate('location.hash') == '#market/3067184')
        check('variants_sold', 'Продано за 3 дня' in t and 'Черный' in t and 'было пополнение' in t, t[:900])
        check('money', '≈ 1,1 млн' in t, t[:500])  # (30·36 000 + 60·35 000) / 3 = 1 060 000 a day

        # 4. compared with the seller's own product
        app.select_option('[data-mk-pair]', index=1); app.wait_for_timeout(400); t = app.inner_text('main').replace('\u00a0', ' ')
        sums = app.evaluate('''async () => { const m = await import('/js/app.js' + new URL([...document.scripts].find(s => s.src.includes('app.js')).src).search), id = document.querySelector('[data-mk-pair]').value, e = m.S.econ.get(m.S.skus.find(s => String(s.skuId) === id).skuId); return e.purchase === null ? null : Math.round(31500 - e.purchase - 31500 * e.comm / e.price - (e.logi || 0)); }''')
        cell = app.locator('.mk-cmp tbody tr').last.inner_text().replace('\u00a0', ' ').replace('−', '-')
        check('unit_at_rival_price', sums is None or f'{sums:,}'.replace(',', ' ') in cell, [sums, cell])
        app.screenshot(path=str(SHOTS / 'rival.png'), full_page=True)

        # 5. moving between pages without a reload: the old product still in memory is not written under the new address
        n0 = len(store()['p:3067184']['looks'])
        u.bring_to_front(); u.evaluate("history.pushState({}, '', '/ru/product/drugoj-555')"); u.wait_for_timeout(2500)
        check('no_mixup_between_products', 'p:555' not in store() and len(store()['p:3067184']['looks']) == n0 and u.locator('#hisob-panel').count() == 0, list(store()))

        # 6. a shop: exact orders
        SH = '/ru/shop/neww'; shop = lambda o: NUXT % ('s', 'NEWW', json.dumps({'pinia': {'productListPage': {'sidebarFilter': {'selectedFilters': ''}, 'unitData': {'totalProducts': 110, 'products': []}}}, 'data': {'search:shop-page_seller-info:neww': {'id': 102091, 'title': 'NEWW', 'link': 'neww', 'orders': o, 'reviews': 2042, 'rating': 4.2}}}, ensure_ascii=False))
        state[SH] = shop(9274); u.goto('https://uzum.uz' + SH); u.wait_for_timeout(2500); shift(1); state[SH] = shop(9310); u.reload(); u.wait_for_timeout(2500); u.screenshot(path=str(SHOTS / 'panel-shop.png'))
        app.bring_to_front(); app.evaluate("location.hash = '#market'"); app.wait_for_timeout(700); app.click('[data-mk=tab][data-v=shops]'); app.wait_for_timeout(300); t = app.inner_text('main').replace('\u00a0', ' ')
        check('shop_orders', '+36' in t and '9 310' in t and '≈ 36' in t, t[:700]); app.screenshot(path=str(SHOTS / 'shops.png'))

        # 7. search: places, «Показать ещё», ads, own goods, arrows; nothing is remembered with a sort on
        Q = '/ru/search'; box2 = lambda items: VUE2 % json.dumps({'isLoading': False, 'unitData': {'products': items, 'totalProducts': 1887, 'currentCategory': None}, 'sidebarFilter': {'selectedFilters': ''}}, ensure_ascii=False)
        first = [card(70100 + i, 10000 + i * 100, i % 3 == 0) for i in range(48)]; first[6] = card(own, 15000, title='Мой товар'); first[9] = card(3067184, 31500, True)
        state[Q] = box2(first); u.bring_to_front(); u.goto('https://uzum.uz/ru/search?query=Наушники'); u.wait_for_timeout(2500)
        q = store().get('q:search:наушники', {}); check('search_saved', q and len(q['days'][-1]['items']) == 48 and q['days'][-1]['items']['7'][0] == own and q['days'][-1]['total'] == 1887, list(store()))
        more = first + [card(70900 + i, 9000) for i in range(48)]
        u.evaluate("x => { history.pushState({}, '', '/ru/search?query=Наушники&currentPage=2'); document.querySelector('.app').__vue__.$root.$store.state.filters.initData.unitData.products = x; }", more); u.wait_for_timeout(2500)
        check('show_more', len(store()['q:search:наушники']['days'][-1]['items']) == 96)
        u.screenshot(path=str(SHOTS / 'panel-search.png'))
        shift(1); second = first[:]; second[6], second[2] = second[2], second[6]; state[Q] = box2(second)
        u.goto('https://uzum.uz/ru/search?query=Наушники'); u.wait_for_timeout(2500)
        state[Q] = box2(list(reversed(first))); u.goto('https://uzum.uz/ru/search?query=Наушники&sorting=price&ordering=ASCENDING'); u.wait_for_timeout(2500)
        q = store()['q:search:наушники']; check('sorted_list_ignored', len(q['days']) == 2 and q['days'][-1]['items']['3'][0] == own, q['days'][-1]['items'].get('3'))
        app.bring_to_front(); app.wait_for_timeout(600); app.click('[data-mk=tab][data-v=search]'); app.wait_for_timeout(300); app.screenshot(path=str(SHOTS / 'search.png'))
        app.click('table[data-state="d:rsearch"] a.plink'); app.wait_for_timeout(400); t = app.inner_text('main').replace('\u00a0', ' ')
        check('query_page', 'ваш товар' in t and '↑ 4' in t and 'реклама' in t, t[:800]); app.screenshot(path=str(SHOTS / 'query.png'))
        app.locator('tr', has_text='Товар 70101').locator('[data-mk=follow]').click(); app.wait_for_timeout(900)
        check('follow_from_search', store().get('p:70101', {}).get('tracked') is True)
        app.evaluate("location.hash = '#market/70101'"); app.wait_for_timeout(500); check('not_opened_yet_explained', 'появятся, когда вы откроете' in app.inner_text('main'))

        # 8. a category page (24 a page): the goods of page 1 are not written down as page 2
        CAT = '/ru/category/naushniki-10144'; items = [card(2000 + i, 5000) for i in range(24)]
        state[CAT] = NUXT % ('Наушники от 1 сум', 'c', json.dumps({'pinia': {'productListPage': {'isLoading': False, 'pagesize': 24, 'sidebarFilter': {'selectedFilters': '', 'sorting': ''}, 'unitData': {'totalProducts': 20104, 'currentCategory': {'id': 10144, 'title': 'Наушники'}, 'products': items}}}}, ensure_ascii=False))
        # the screen holds every card, the memory only the first page — as on the live site
        cards = lambda a, b, old='': ''.join(f'<a class="product-card" title="Карта {i}" href="/ru/product/x-{i}?skuId={i}"><img src="https://images.uzum.uz/c/t_product_540_high.jpg"><span data-test-id="product-card__actual-price">35\u00a0640</span><span>↓71%</span><span data-test-id="product-card__old-price">{old}</span><span data-test-id="product-card__rating">4.4</span><span data-test-id="product-card__rating">(1\u00a0096 отзывов)</span>{"<i>Реклама</i>" if i == a else ""}</a>' for i in range(a, b))
        state[CAT] = state[CAT].replace('</div><script>', '</div><main>' + ''.join(f'<a class="product-card" href="/ru/product/x-{2000 + i}?skuId={2000 + i}">1</a>' for i in range(24)) + '</main><script>')
        u.bring_to_front(); u.goto('https://uzum.uz' + CAT); u.wait_for_timeout(2500); u.evaluate("history.pushState({}, '', '?currentPage=2')"); u.wait_for_timeout(2500)
        check('late_page_not_mixed', len(store()['q:category:10144']['days'][-1]['items']) == 24, len(store()['q:category:10144']['days'][-1]['items']))
        u.evaluate("h => document.querySelector('main').insertAdjacentHTML('beforeend', h)", cards(3000, 3012, '36\u00a0000') + cards(3012, 3024, '125\u00a0000')); u.wait_for_timeout(2500)
        it = store()['q:category:10144']['days'][-1]['items']; check('second_page_saved', len(it) == 48 and it['1'] == [2000, 5000, 10, 4.5, 0] and it['25'] == [3000, 36000, 1096, 4.4, 1] and it['37'][1] == 35640, [len(it), it.get('1'), it.get('25'), it.get('37')])

        # 9. it only reads: no requests of its own to Uzum
        own_req = [x for x in asked if x[0] not in ('document', 'image')]; check('no_requests_to_uzum', not own_req, own_req[:5])
        # a page of Uzum cannot read or erase the history
        u.evaluate("window.postMessage({ hisob: 'ask', id: 1, cmd: 'clear' }, '*')"); u.wait_for_timeout(500); check('uzum_page_cannot_erase', 'p:3067184' in store())
        # broken memory of a page breaks nothing
        n = len(store()); state['/ru/product/x-777'] = NUXT % ('x', 'x', json.dumps({'pinia': {'pdp': {'product': {'id': 777}, 'skuList': [{'id': 'bad'}, {}]}}})); u.goto('https://uzum.uz/ru/product/x-777'); u.wait_for_timeout(2200); check('broken_page_ignored', len(store()) == n)

        # 10. phone width, dark and light, own words escaped, history erased only after «Стереть»
        app.bring_to_front(); app.set_viewport_size({'width': 390, 'height': 844})
        for h in ('#market', '#market/3067184', '#market/q/' + 'search%3A%D0%BD%D0%B0%D1%83%D1%88%D0%BD%D0%B8%D0%BA%D0%B8'):
            app.evaluate('h => location.hash = h', h); app.wait_for_timeout(500); over = app.evaluate("Math.max(document.scrollingElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('main .tbl-wrap')].map(w => getComputedStyle(w).overflowX === 'visible' ? 0 : w.scrollWidth - w.clientWidth))")
            check(f'phone_no_sideways_{h[:12]}', over <= 1, over); app.screenshot(path=str(SHOTS / f"phone{h.replace('#', '-').replace('/', '-')[:18]}.png"), full_page=True)
        check('titles_escaped', app.evaluate("!document.querySelector('main b b')"))
        app.set_viewport_size({'width': 1280, 'height': 860}); app.evaluate("location.hash = '#market'"); app.wait_for_timeout(400)
        app.click('[data-mk=clear]'); app.click('dialog [data-v=cancel]'); app.wait_for_timeout(300); check('clear_cancelled', 'p:3067184' in store())
        app.click('[data-mk=clear]'); app.click('dialog [data-v=ok]'); app.wait_for_timeout(900); check('clear_done', not [k for k in store() if k[1] == ':'] and 'Расширение работает' in app.inner_text('main'))
        check('no_page_errors', not errs, errs[:5]); ctx.close()

        # 11. without the extension: how to install it, and the archive is there
        b = p.chromium.launch(channel='chromium', args=['--no-proxy-server']); pg = b.new_page(viewport={'width': 1280, 'height': 860}); pg.goto(APP); pg.fill('input[name=token]', KEY); pg.click('button[type=submit]'); pg.wait_for_selector('.kpis', timeout=60000); pg.wait_for_function("!document.querySelector('.skel')", timeout=60000)
        pg.evaluate("location.hash = '#market'"); pg.wait_for_timeout(500); pg.screenshot(path=str(SHOTS / 'install.png'), full_page=True)
        with pg.expect_download() as dl: pg.click('.mk-install a[download]')
        check('archive_downloads', zipfile.ZipFile(dl.value.path()).testzip() is None and 'chrome://extensions' in pg.inner_text('main')); b.close()
    bad = {k: v for k, v in R.items() if v != 'OK'}; print(json.dumps({'checks': len(R), 'failed': bad}, ensure_ascii=False, indent=1)); print('shots', SHOTS); sys.exit(1 if bad else 0)

if __name__ == '__main__':
    try: main()
    except Exception as e: print(json.dumps({k: v for k, v in R.items() if v != 'OK'}, ensure_ascii=False, indent=1), len(R), 'so far', SHOTS); raise
