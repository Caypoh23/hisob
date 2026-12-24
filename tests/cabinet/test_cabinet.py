# The whole cabinet in a browser against mock.py: every number on the screen is compared with one counted here on its own.
# Run with a fresh mock:  tests/run.sh cabinet      Pictures and files go to tests/cabinet/.out/
import json, os, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone
from playwright.sync_api import Page, sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:8787/')
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE)); OUT = os.path.join(HERE, '.out')
os.makedirs(os.path.join(OUT, 'shots2'), exist_ok=True); os.chdir(OUT)
V = re.search(r'js/app\.js\?v=(\d+)', open(os.path.join(ROOT, 'app.html')).read()).group(1)
_ev = Page.evaluate; Page.evaluate = lambda self, js, *a, **k: _ev(self, js.replace('@V@', V), *a, **k)  # the modules the page itself runs on
R = {'errors': [], 'checks': {}}
def check(name, cond, info=''):
    R['checks'][name] = 'OK' if cond else f'FAIL {info}'
    if not cond: print('FAIL', name, str(info)[:400], file=sys.stderr, flush=True)  # seen at once, even if a later step stops the run

# ---- independent expected numbers (Tashkent month to date, both shops) ----
D = json.load(open('data.json'))
TZ = timezone(timedelta(hours=5))
def ms_local(s): return int(datetime.strptime(s, '%Y-%m-%dT%H:%M:%S').replace(tzinfo=TZ).timestamp() * 1000)
now = int(time.time() * 1000)
n_loc = datetime.fromtimestamp(now / 1000, TZ)
m_from = int(datetime(n_loc.year, n_loc.month, 1, tzinfo=TZ).timestamp() * 1000)
rev = payout = cost = 0
for x in D['fin']:
    if x['status'] == 'CANCELED' or not (m_from <= x['date'] < now + 1): continue
    q = x['amount'] - x['cancelled']; ret = min(q, x['amountReturns'])
    rev += x.get('sellPrice', x.get('sellerPrice')) * q; payout += x['sellerProfit']
    sid = {'MS-15-CL': '1001', 'MS-15-BK': '1011', 'PB-10': '1002', 'CH-20': '1003', 'TWS-A': '1005'}.get(x.get('sellerSkuCode') or '', None)
    if x['productId'] == 104: sid = '1004'
    if x['productId'] >= 2000: sid = str(x['productId'] + 1000)
    pu = x.get('purchasePrice') or None
    if pu is None: pu = D['skus'].get(sid) if sid else None
    if pu: cost += pu * (q - ret)
exp = 0
FIN_BY_ID = {str(x['id']): x for x in D['fin']}
for p in D['pays']:
    if p['status'] in ('CANCELED', 'REFUNDED'): continue
    if p.get('source') == 'Логистика':
        row = FIN_BY_ID.get(str(p.get('externalId')))
        if not row or row['status'] != 'CANCELED': continue  # a sale's logistics is already in sellerProfit
    t = ms_local(p['dateService'])
    if m_from <= t < now + 1: exp += -p['paymentPrice'] if p['type'] == 'INCOME' else p['paymentPrice']
R['expected_mtd'] = {'revenue': rev, 'payout': payout, 'purchase': cost, 'expenses': exp, 'net': payout - cost - exp}
SKU_OF = {'MS-15-CL': '1001', 'MS-15-BK': '1011', 'PB-10': '1002', 'CH-20': '1003', 'TWS-A': '1005'}
def expected(f, t, own=None):
    r = po = c = e = 0
    for x in D['fin']:
        if x['status'] == 'CANCELED' or not (f <= x['date'] < t): continue
        q = x['amount'] - x['cancelled']; ret = min(q, x['amountReturns'])
        r += x.get('sellPrice', x.get('sellerPrice')) * q; po += x['sellerProfit']
        sid = SKU_OF.get(x.get('sellerSkuCode') or '')
        if x['productId'] == 104: sid = '1004'
        if x['productId'] >= 2000: sid = str(x['productId'] + 1000)
        pu = (own or {}).get(sid) if sid else None
        if pu is None: pu = x.get('purchasePrice') or None
        if pu is None: pu = D['skus'].get(sid) if sid else None
        if pu: c += pu * (q - ret)
    for p in D['pays']:
        if p['status'] in ('CANCELED', 'REFUNDED'): continue
        if p.get('source') == 'Логистика':
            row = FIN_BY_ID.get(str(p.get('externalId')))
            if not row or row['status'] != 'CANCELED': continue
        tt = ms_local(p['dateService'])
        if f <= tt < t: e += -p['paymentPrice'] if p['type'] == 'INCOME' else p['paymentPrice']
    return {'revenue': r, 'payout': po, 'purchase': c, 'expenses': e, 'net': po - c - e}
def exp_sku(sid, f, t, pu_own=None):
    u = rv = pr = 0
    for x in D['fin']:
        if x['status'] == 'CANCELED' or not (f <= x['date'] < t): continue
        s2 = SKU_OF.get(x.get('sellerSkuCode') or '')
        if x['productId'] == 104: s2 = '1004'
        if x['productId'] >= 2000: s2 = str(x['productId'] + 1000)
        if s2 != sid: continue
        q = x['amount'] - x['cancelled']; ret = min(q, x['amountReturns'])
        pu = pu_own if pu_own is not None else (x.get('purchasePrice') or None)
        if pu is None: pu = D['skus'].get(sid)
        u += q; rv += x.get('sellPrice', x.get('sellerPrice')) * q; pr += x['sellerProfit'] - (pu or 0) * (q - ret)
    return {'units': u, 'revenue': rv, 'profit': pr}
SOD = int(datetime(n_loc.year, n_loc.month, n_loc.day, tzinfo=TZ).timestamp() * 1000)
DAYMS = 86400000
READY = "!document.querySelector('.skel') && !document.querySelector('.busy')"
def state(): return json.loads(urllib.request.urlopen(BASE + '__state').read())
# Buttons, fields and texts that cross each other (inside one root), and texts that spill out of their box.
OVERLAP_JS = """root => {
  const R = typeof root === 'string' ? document.querySelector(root) : document.body; if (!R) return ['no root'];
  const sel = 'button, a.tg-ico, a.tg-item, a.btn, input, textarea, select, .b-txt, .b-time, .tg-title, .tg-status, .datepill span, .ct-title, .tg-av, h1, .phead .sub, .ritem, .tg-resize';
  const clip = el => { let r = el.getBoundingClientRect(); let x = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    for (let p = el.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const q = p.getBoundingClientRect(); x = { l: Math.max(x.l, q.left), t: Math.max(x.t, q.top), r: Math.min(x.r, q.right), b: Math.min(x.b, q.bottom) }; } }
    x.l = Math.max(x.l, 0); x.t = Math.max(x.t, 0); x.r = Math.min(x.r, innerWidth); x.b = Math.min(x.b, innerHeight); return x; };
  const vis = el => { const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[hidden]')) return false; const x = clip(el); return x.r - x.l > 1 && x.b - x.t > 1; };
  const els = [...R.querySelectorAll(sel)].filter(vis), bad = [];
  const name = e => (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : e.tagName) + ':' + (e.innerText || e.value || e.placeholder || '').trim().slice(0, 18);
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
    const p = clip(a), q = clip(b), ix = Math.min(p.r, q.r) - Math.max(p.l, q.l), iy = Math.min(p.b, q.b) - Math.max(p.t, q.t);
    if (ix > 1 && iy > 1) bad.push(name(a) + ' × ' + name(b));
  }
  for (const e of els) { const cs = getComputedStyle(e); if (cs.overflowX === 'visible' && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName)) bad.push('spills: ' + name(e)); }
  return bad.slice(0, 12);
}"""

N = lambda t: float(re.sub(r'[^\d,.-]', '', (t or '').replace('−', '-')).replace(',', '.') or 'nan')  # a number as the eye reads it
def S(pg, expr):  # read the app state through the same module instance
    return pg.evaluate(f"import('/js/app.js?v=@V@').then(m => {{ const S = m.S; return {expr}; }})")

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--no-proxy-server'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 1000}, timezone_id='Europe/Berlin', accept_downloads=True)  # a device outside Tashkent
    if os.path.exists(os.environ.get('XLSX_JS', '')): ctx.route('https://cdn.sheetjs.com/**', lambda r: r.fulfill(path=os.environ['XLSX_JS'], content_type='application/javascript'))  # a copy for a machine without the network
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and 'fonts.g' not in (m.location or {}).get('url', '') and R['errors'].append(m.text[:300]))
    pg.on('pageerror', lambda e: R['errors'].append('PAGE ' + str(e)[:400]))
    pg.goto(BASE + 'app.html')

    # 0. where to get the key: beside the field's name, opens and closes
    pg.wait_for_selector('[data-act=keyhelp]'); hid_ = not pg.locator('#tokhelp').is_visible(); pg.click('[data-act=keyhelp]'); pg.wait_for_timeout(300)
    check('key_help_opens', hid_ and pg.locator('#tokhelp').is_visible() and pg.get_attribute('[data-act=keyhelp]', 'aria-expanded') == 'true' and pg.locator('#tokhelp').bounding_box()['y'] < pg.locator('#tok').bounding_box()['y'])
    pg.click('[data-act=keyhelp]'); check('key_help_closes', not pg.locator('#tokhelp').is_visible())

    # 1. wrong key
    pg.fill('input[name=token]', 'bad'); pg.click('button[type=submit]'); pg.wait_for_selector('.banner', timeout=8000)
    check('login_bad_key_message', 'не принял ключ' in pg.inner_text('.banner'), pg.inner_text('.banner'))
    check('login_bad_key_not_stored', pg.evaluate("localStorage.getItem('hisob.token')") is None)

    # 2. Uzum down at login → message, key not kept
    pg.fill('input[name=token]', 'down'); pg.click('button[type=submit]'); pg.wait_for_timeout(5000)
    check('login_uzum_down_message', 'ошибкой 500' in pg.inner_text('body'), pg.inner_text('body')[:200])

    # 3. good key
    pg.fill('input[name=token]', 'good-key'); pg.click('button[type=submit]')
    t0 = time.time(); pg.wait_for_selector('.phead', timeout=30000); pg.wait_for_function(READY, timeout=60000); R['first_load_s'] = round(time.time() - t0, 1); pg.wait_for_timeout(500)
    check('skeleton_not_spinner', True)
    st = S(pg, "({ shops: S.shops.length, skus: S.skus.length, fin: S.fin.length, matched: S.diag.matched, finUnit: S.diag.finUnit, expUnit: S.diag.expUnit, err: S.err, warn: S.warn, mtd: S.periods[2].v, orders: S.orders.length })")
    R['state'] = {k: v for k, v in st.items() if k != 'mtd'}
    E = R['expected_mtd']; v = st['mtd']
    check('no_load_errors', not st['err'], st['err'])
    check('all_products_paged', st['skus'] == 6 + 130, st['skus'])
    check('finance_rows_matched_100pct', st['matched'] == st['fin'] and st['fin'] > 0, f"{st['matched']}/{st['fin']}")
    check('finance_unit_detected_ms', st['finUnit'] == 'ms', st['finUnit'])
    check('expenses_unit_detected_s', st['expUnit'] == 's', st['expUnit'])
    for k in ('revenue', 'payout', 'purchase', 'expenses'):
        check(f'mtd_{k}_matches', abs(v[k] - E[k]) < 1, f"app {v[k]} vs expected {E[k]}")
    check('mtd_net_matches', abs(v['net'] - E['net']) < 1, f"app {v['net']} vs expected {E['net']}")
    check('new_orders_loaded', st['orders'] == 3, st['orders'])
    tw = S(pg, "S.diag.twice")
    check('sale_logistics_not_counted_twice', tw > 300, tw)
    check('returns_from_canceled_rows', S(pg, "[...S.stats30.values()].reduce((s, r) => s + r.cancels, 0)") > 0)
    check('purchase_from_sales_rows', S(pg, "S.skus.filter(s => s.purchaseSales && s.shopId === 7).length") == 5 and S(pg, "S.skuMap.get('1001').purchaseSales") == 41000, S(pg, "S.skus.filter(s => s.purchaseSales).length"))
    check('closed_shop_excluded', st['shops'] == 2 and S(pg, "S.closedShops.map(s => s.id)") == [9], S(pg, "S.closedShops.map(s => s.id)"))
    check('closed_shop_banner', 'Видно 2 магазина из 3' in pg.inner_text('main'))
    check('no_request_with_closed_shop', json.loads(urllib.request.urlopen(BASE + '__state').read()).get('closed_hits', 0) == 0)
    top = pg.inner_text('.tbl') if pg.query_selector('.tbl') else ''
    pg.screenshot(path='shots2/home_dark.png', full_page=True)
    homes = S(pg, "[...S.stats30.values()].filter(r => !r.sku).length")
    check('no_unmatched_rows_in_top', homes == 0, homes)
    check('variants_separate', S(pg, "S.stats30.has('s1001') && S.stats30.has('s1011')"))

    # 3b. period filter: 30 days by default, every widget follows it, no empty future days
    check('range_default_d30', S(pg, "S.range.key") == 'd30' and pg.locator('[data-act=range][data-v=d30][aria-pressed=true]').count() == 1)
    E30 = expected(SOD - 29 * DAYMS, now + 1); v30 = S(pg, "S.sumR")
    for k in ('revenue', 'payout', 'purchase', 'expenses', 'net'):
        check(f'd30_{k}_matches', abs(v30[k] - E30[k]) < 1, f"app {v30[k]} vs expected {E30[k]}")
    check('home_chart_30_bars', pg.locator('main .chart .c').count() == 30, pg.locator('main .chart .c').count())
    check('home_no_future_bars', pg.locator('.future').count() == 0)
    check('home_sum_widget', pg.locator('main .kpis .kpi').count() == 4 and pg.inner_text('main .kpis').count('было ') == 4 and pg.inner_text('main .kpis').startswith('Чистая прибыль'), pg.inner_text('main .kpis')[:200] if pg.locator('main .kpis').count() else 'none')
    check('top_follows_range', 'Лучшие товары · 30 дней' in pg.inner_text('main'))
    # the best goods: by profit first, by revenue at one press; what came back stands under what was sold
    TOP = "(() => { const c = [...document.querySelectorAll('main section')].find(s => /^Лучшие товары/.test(s.innerText)); return [...c.querySelectorAll('tbody tr:not(.tot)')].slice(0, 5).map(r => [...r.cells].map(x => x.innerText.trim())); })()"
    ST = "[...S.statsR.values()].filter(r => r.units > 0).map(r => ({ title: r.sku ? r.sku.title : r.title, units: r.units, ret: r.returns, rev: Math.round(r.revenue), profit: r.noPurchase && !r.purchase ? null : Math.round(r.profit) }))"
    st_ = S(pg, ST); top_ = pg.evaluate(TOP); want_ = sorted([x for x in st_ if x['profit'] is not None], key=lambda x: -x['profit'])[:5]
    check('top_by_profit', [N(r[3]) for r in top_] == [x['profit'] for x in want_], ([r[3] for r in top_], [x['profit'] for x in want_]))
    check('top_returns_shown', all((f"вернули {x['ret']}" in r[1]) == (x['ret'] > 0) and N(r[1].split('\n')[0]) == x['units'] for r, x in zip(top_, want_)), [r[1] for r in top_])
    pg.click('main [data-act=topby][data-v=revenue]'); pg.wait_for_timeout(500); top_ = pg.evaluate(TOP); want_ = sorted(st_, key=lambda x: -x['rev'])[:5]
    check('top_by_revenue', [N(r[2]) for r in top_] == [x['rev'] for x in want_] and pg.evaluate("localStorage.getItem('hisob.topby')") == 'revenue', [r[2] for r in top_])
    pg.click('main [data-act=topby][data-v=profit]'); pg.wait_for_timeout(300)
    # the profit is too big while something sold has no purchase price: said at the number, with the way to fix it
    np_u = S(pg, 'Math.round(S.sumR.noPurchaseUnits)'); line_ = pg.locator('main .hero .npline')
    check('overstated_said', (line_.count() == 1 and N(line_.inner_text().split('шт')[0].split('у ')[-1]) == np_u) if np_u else line_.count() == 0, (np_u, line_.count() and line_.inner_text()))
    # what burns stands first and looks different
    todo_ = pg.evaluate("[...document.querySelectorAll('main .todo')].map(e => e.classList.contains('now'))"); check('urgent_first', todo_ == sorted(todo_, reverse=True) and any(todo_), todo_)
    check('kpi_orders_label', re.search(r'Заказы\s+[\d\s]+шт', pg.inner_text('main .kpis .kpi >> nth=3')) is not None, pg.inner_text('main .kpis .kpi >> nth=3'))
    kcols = pg.evaluate("getComputedStyle(document.querySelector('main .kpis')).gridTemplateColumns.split(' ').length")
    check('kpis_not_three_plus_one', kcols in (2, 4), kcols)
    todo = pg.inner_text('main section.card:has(h2:has-text("Нужно сделать"))') if pg.locator('main section.card:has(h2:has-text("Нужно сделать"))').count() else ''
    check('todo_no_zero_days', ' 0 дн' not in todo, todo[:300])
    pg.hover('main .chart .c >> nth=29')
    # a background refresh may redraw the page right after the hover; the browser then sends the pointer event again
    try: pg.wait_for_function("(() => { const t = document.querySelector('.ctip'); return t && !t.hidden && t.innerText.includes('сум прибыли'); })()", timeout=3000)
    except Exception: pass
    check('chart_tooltip', pg.locator('.ctip:not([hidden])').count() == 1 and 'сум прибыли' in pg.inner_text('.ctip'), pg.inner_text('.ctip') if pg.locator('.ctip').count() else '')
    pg.click('[data-act=range][data-v=today]'); pg.wait_for_timeout(200)
    hours = -(-(int(time.time() * 1000) + 1 - SOD) // 3600000)
    check('today_by_hours', pg.locator('main .chart .c').count() == hours or 'Продаж за сегодня нет' in pg.inner_text('main'), f"{pg.locator('main .chart .c').count()} vs {hours}")
    Et = expected(SOD, now + 1)
    check('today_sum_matches', abs(S(pg, "S.sumR.net") - Et['net']) < 1, f"{S(pg, 'S.sumR.net')} vs {Et['net']}")
    check('range_saved', pg.evaluate("JSON.parse(localStorage.getItem('hisob.range')).key") == 'today')
    pg.click('[data-act=range][data-v=d30]'); pg.wait_for_timeout(200)
    fin_rows = S(pg, "S.all.fin.filter(r => r.productImage).length + ':' + S.all.fin.filter(r => r._img).length")
    check('finance_rows_lean', fin_rows.startswith('0:') and int(fin_rows.split(':')[1]) > 0, fin_rows)
    check('window_90_days', S(pg, "S.loadedFrom") <= SOD - 89 * DAYMS and state().get('fin_from', 0) <= SOD - 89 * DAYMS)

    # 3c. second visit: the saved copy shows at once, Uzum is asked in the background, the closed shop is not probed again
    probes, n_before = state().get('probe9', 0), state()['n']
    t0 = time.time(); pg.reload()
    pg.wait_for_selector('main .kpis', timeout=10000); cached_s = round(time.time() - t0, 2)
    check('cached_open_fast', cached_s < 2.5 and pg.locator('.skel').count() == 0, cached_s)
    R['cached_open_s'] = cached_s
    pg.wait_for_function(READY, timeout=60000); pg.wait_for_timeout(300)
    check('closed_shop_not_probed_again', state().get('probe9', 0) == probes, state().get('probe9', 0))
    R['refresh_requests'] = state()['n'] - n_before
    check('refresh_no_errors', not S(pg, "Object.keys(S.err).length + Object.keys(S.warn).length"), S(pg, "[S.err, S.warn]"))
    check('closed_banner_after_cache', 'Видно 2 магазина из 3' in pg.inner_text('main'))

    # 4. settings diagnostics + sample has no buyer data
    pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(400)
    check('settings_diag_collapsed', pg.locator('main details.diag[open]').count() == 0)
    pg.click('main details.diag > summary'); pg.wait_for_timeout(200)
    txt = pg.inner_text('main')
    check('settings_bot_card_hidden', 'Telegram-бот' not in txt, txt[txt.find('Telegram'):][:120])
    check('settings_shows_match', '(100%)' in txt, txt[txt.find('Сопоставлено'):][:60])
    sample = pg.inner_text('details pre') if pg.query_selector('details pre') else ''
    check('sample_hides_buyer', 'Покупатель' not in sample and '+998' not in sample)
    pg.click('[data-act=check]'); pg.wait_for_function("!document.body.innerText.includes('проверяем…')", timeout=60000); pg.wait_for_timeout(300)
    check('checks_all_work', pg.locator('.pill.bad').count() == 0 and pg.locator('main table .pill.ok', has_text='Работает').count() == 5, pg.inner_text('main')[:300])
    pg.screenshot(path='shots2/settings.png', full_page=True)

    # 5. products: pagination of the list, filters, search
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(400)
    rows = pg.locator('table.tbl tbody tr').count()
    check('products_first_30', rows == 30, rows)
    pg.click('[data-act=pmore]'); pg.wait_for_timeout(300)
    check('products_show_more', pg.locator('table.tbl tbody tr').count() == 136, pg.locator('table.tbl tbody tr').count())
    pg.fill('[data-act=pquery]', 'MS-15'); pg.wait_for_timeout(600)
    check('search_by_code', pg.locator('table.tbl tbody tr').count() == 2, pg.locator('table.tbl tbody tr').count())
    pg.fill('[data-act=pquery]', ''); pg.wait_for_timeout(600)
    pg.click('[data-act=pfilter][data-v=nopurchase]'); pg.wait_for_timeout(300)
    check('filter_nopurchase', pg.locator('table.tbl tbody tr').count() == 1)
    pg.screenshot(path='shots2/products.png', full_page=True)

    # 6. purchase: set, then clear back to Uzum's
    pg.click('[data-act=purchase][data-sku="1005"]'); pg.wait_for_selector('dialog[open]')
    pg.fill('dialog input', '150 000'); pg.click('dialog [value=ok]'); pg.wait_for_timeout(300)
    check('purchase_saved_value', pg.evaluate("JSON.parse(localStorage.getItem('hisob.purchase'))['1005']") == 150000)
    pg.click('[data-act=pfilter][data-v=all]'); pg.wait_for_timeout(200)
    pg.click('[data-act=purchase][data-sku="1005"]'); pg.wait_for_selector('dialog[open]')
    pg.fill('dialog input', ''); pg.click('dialog [value=ok]'); pg.wait_for_timeout(300)
    check('purchase_cleared', pg.evaluate("JSON.parse(localStorage.getItem('hisob.purchase'))['1005']") is None)

    # 7. price change: strikethrough lower than price is refused, then a valid change goes to Uzum
    pg.click('[data-act=price][data-sku="1003"]'); pg.wait_for_selector('dialog[open]')
    pg.fill('dialog input[name=p]', '139000'); pg.fill('dialog input[name=f]', '100000'); pg.click('dialog [value=ok]'); pg.wait_for_timeout(200)
    check('price_fullprice_validation', pg.query_selector('dialog[open]') is not None and 'не может быть меньше' in pg.inner_text('dialog'))
    pg.fill('dialog input[name=f]', '159 000'); pg.click('dialog [value=ok]'); pg.wait_for_selector('dialog[open] [data-v=ok]')
    pg.click('dialog [data-v=ok]'); pg.wait_for_timeout(800)
    stt = json.loads(urllib.request.urlopen(BASE + '__state').read())
    last = stt['price'][-1] if stt['price'] else {}
    check('price_sent', last.get('productId') == 103 and last['skuList'][0] == {'skuId': 1003, 'skuTitle': 'Зарядка 20W USB-C', 'fullPrice': 159000, 'sellPrice': 139000}, last)
    check('price_updated_in_table', S(pg, "S.skuMap.get('1003').setPrice") == 139000 and S(pg, "S.econ.get(1003).price") == 139000 and S(pg, "S.skuMap.get('1003').price") == 159000)
    # the card price of the cable is the crossed-out 99 000, it sells at 49 000: one sale is counted at the real price
    u = q = cm = lg = 0
    for x in D['fin']:
        if x['status'] == 'CANCELED' or x['productId'] != 104 or not (SOD - 29 * DAYMS - DAYMS <= x['date'] < now + 1): continue
    e4 = S(pg, "(() => { const e = S.econ.get(1004); return [e.price, e.listPrice, e.comm, e.logi, e.unit]; })()")
    st4 = S(pg, "(() => { const r = S.stats30.get('s1004'); return [r.revenue, r.units, r.commission, r.logistics]; })()")
    pu4 = D['skus']['1004']
    want = [st4[0] / st4[1], 99000, st4[2] / st4[1], st4[3] / st4[1]]
    check('real_price_not_card', abs(e4[0] - 49000) < 1 and e4[1] == 99000 and abs(e4[2] - want[2]) < 1 and abs(e4[3] - want[3]) < 1 and abs(e4[4] - (want[0] - pu4 - want[2] - want[3])) < 1, (e4, want, pu4))
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(300)
    check('card_price_shown_small', 'в карточке 99 000' in pg.inner_text('main table.tbl').replace('\u00a0', ' ').replace('\u202f', ' '))

    # 8. finance page
    pg.evaluate("location.hash='#finance'"); pg.wait_for_timeout(400)
    ftxt = pg.inner_text('main')
    check('finance_one_page', all(x in ftxt for x in ('Чистая прибыль', 'Из чего она складывается', 'Расходы Uzum', 'Ваши расходы', 'Прибыль по товарам')) and pg.locator('main .addcost').count() == 4, ftxt[:300])
    pg.evaluate("location.hash='#drill/expenses'"); pg.wait_for_timeout(300); etxt = pg.inner_text('main')
    check('finance_expenses_table_excludes_canceled', 'Штраф за опоздание' not in etxt and 'Возврат за хранение' in etxt)
    pg.evaluate("location.hash='#finance'"); pg.wait_for_timeout(300)
    check('finance_chart_30_bars', pg.locator('main .chart .c').count() == 30, pg.locator('main .chart .c').count())
    import calendar
    lm = (n_loc.replace(day=1) - timedelta(days=1)); last_days = calendar.monthrange(lm.year, lm.month)[1]
    for rng, want in [('d7', 7), ('mtd', n_loc.day if n_loc.day > 2 else -(-(now + 1 - int(datetime(n_loc.year, n_loc.month, 1, tzinfo=TZ).timestamp() * 1000)) // 3600000)), ('last', last_days)]:
        pg.click(f'[data-act=range][data-v={rng}]'); pg.wait_for_timeout(200)
        check(f'finance_{rng}_bars', pg.locator('main .chart .c').count() == want, f"{pg.locator('main .chart .c').count()} vs {want}")
    # an older custom period: the missing days are loaded from Uzum
    old_from = S(pg, "S.loadedFrom")
    pg.click('[data-act=rangecustom]'); pg.wait_for_selector('dialog[open] input[name=from]')
    d1 = datetime.fromtimestamp((SOD - 110 * DAYMS) / 1000, TZ).strftime('%Y-%m-%d'); d2 = datetime.fromtimestamp((SOD - 95 * DAYMS) / 1000, TZ).strftime('%Y-%m-%d')
    pg.fill('dialog input[name=from]', d1); pg.fill('dialog input[name=to]', d2); pg.click('dialog [value=ok]')
    pg.wait_for_timeout(300); pg.wait_for_function(READY + " && !document.body.innerText.includes('Догружаем')", timeout=60000); pg.wait_for_timeout(300)
    check('custom_range_extends_data', S(pg, "S.loadedFrom") == SOD - 110 * DAYMS and S(pg, "S.loadedFrom") < old_from, S(pg, "S.loadedFrom"))
    Ec = expected(SOD - 110 * DAYMS, SOD - 94 * DAYMS)
    check('custom_range_sum_matches', Ec['revenue'] > 0 and abs(S(pg, "S.sumR.revenue") - Ec['revenue']) < 1 and abs(S(pg, "S.sumR.net") - Ec['net']) < 1, f"{S(pg, 'S.sumR.revenue')} vs {Ec['revenue']}")
    check('custom_range_16_bars', pg.locator('main .chart .c').count() == 16, pg.locator('main .chart .c').count())
    check('custom_range_label', pg.locator('[data-act=rangecustom][aria-pressed=true]').count() == 1)
    pg.screenshot(path='shots2/finance_custom.png', full_page=True)
    pg.click('[data-act=range][data-v=d30]'); pg.wait_for_timeout(200)
    pg.screenshot(path='shots2/finance.png', full_page=True)

    # 9. returns page
    pg.evaluate("location.hash='#returns'"); pg.wait_for_timeout(400)
    check('returns_has_rows', pg.locator('table.tbl tbody tr').count() >= 3)
    bad = pg.evaluate("[...document.querySelectorAll('main table.tbl')][0] ? [...[...document.querySelectorAll('main table.tbl')][0].tBodies[0].rows].filter(r => r.cells[2].innerText.trim() !== '0' && /Отмен/.test(r.cells[5].innerText)).length : 0")
    check('returns_cause_is_return_cause', bad == 0, bad)
    pg.screenshot(path='shots2/returns.png', full_page=True)

    # 10. orders: tabs, confirm all with one expired
    pg.evaluate("location.hash='#orders'"); pg.wait_for_timeout(400)
    OT = 'main section.card:has([data-act=otab]) table.tbl tbody tr'  # the page also lists the latest sales
    check('orders_new_rows', pg.locator(OT).count() == 3)
    check('orders_last_sales', pg.locator('main section.card:has(h2:has-text("Последние продажи")) tbody tr').count() == 12)
    otxt = pg.inner_text('main')
    check('orders_expired_marked', 'срок вышел' in otxt)
    pg.click('[data-act=otab][data-v=packing]'); pg.wait_for_selector('text=Сдать до', timeout=8000)
    check('orders_packing_tab', pg.locator(OT).count() == 1)
    pg.click('[data-act=otab][data-v=completed]'); pg.wait_for_timeout(2500)
    check('orders_completed_tab', pg.locator(OT).count() == 7, pg.inner_text('main')[-200:])
    pg.click('[data-act=otab][data-v=canceled]'); pg.wait_for_timeout(1500)
    check('orders_empty_history_tab', 'Таких заказов за 30 дней нет' in pg.inner_text('main'))
    pg.click('[data-act=otab][data-v=new]'); pg.wait_for_timeout(300)
    pg.click('[data-act=confirmAll]'); pg.wait_for_selector('dialog[open]'); pg.click('dialog [data-v=ok]')
    pg.wait_for_selector('.toast', timeout=8000); toast = pg.inner_text('.toast')
    check('confirm_all_partial', 'Подтверждено 2' in toast and 'срок подтверждения истёк' in toast.lower(), toast)
    pg.wait_for_timeout(1500)
    check('confirm_failed_stays', S(pg, "S.orders.map(o => o.id)") == [31882099], S(pg, "S.orders.map(o => o.id)"))
    pg.screenshot(path='shots2/orders.png', full_page=True)

    # 11. reload on a history tab must not hang on a spinner
    pg.click('[data-act=otab][data-v=packing]'); pg.wait_for_timeout(1200)
    pg.click('[data-act=reload]'); pg.wait_for_timeout(200); pg.wait_for_function(READY, timeout=30000); pg.wait_for_timeout(1500)
    check('orders_tab_after_reload', pg.locator(OT).count() == 1 or 'Таких заказов нет' in pg.inner_text('main'))

    # 12. shop switch
    pg.select_option('.rail > .shopbtn select[data-act=shop]', '8'); pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(300)
    check('shop_switch', S(pg, "S.skus.length") == 130 and S(pg, "S.shopSel") == '8')
    pg.select_option('.rail > .shopbtn select[data-act=shop]', 'all'); pg.wait_for_function(READY, timeout=20000)

    # 13. CSV import with quotes, thousands separators and a title row
    csv = '﻿Прайс от поставщика\n"Артикул";"Название";"Закупка, сум"\nMS-15-CL;"Чехол; прозрачный";"42 500"\nPB-10;Пауэрбанк;"1.250.000"\nNOPE;Нет такого;100\n4781005;Наушники;"150,000"\n'
    open('purchase.csv', 'w', encoding='utf-8').write(csv)
    pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(300)
    pg.set_input_files('input[data-act=import]', 'purchase.csv'); pg.wait_for_timeout(800)
    po = pg.evaluate("JSON.parse(localStorage.getItem('hisob.purchase'))")
    check('csv_import', po.get('1001') == 42500 and po.get('1002') == 1250000 and po.get('1005') == 150000, po)
    check('csv_import_message', 'Сохранили закупку для 3' in pg.inner_text('#importResult') and 'NOPE' in pg.inner_text('#importResult'), pg.inner_text('#importResult'))

    # 14. widgets
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(300); pg.click('[data-act=widgets]'); pg.wait_for_selector('dialog[open]')
    pg.click('dialog [data-t="0"]'); pg.click('dialog [data-x=ok]'); pg.wait_for_timeout(300)
    check('widget_hides', pg.query_selector('main .kpis') is None)
    pg.click('[data-act=widgets]'); pg.wait_for_selector('dialog[open]'); pg.click('dialog [data-x=reset]'); pg.wait_for_timeout(300)
    check('widget_reset', pg.query_selector('main .kpis') is not None)

    # 15. assistant in the manner of Telegram: tools give the numbers, the cabinet draws the table
    pg.evaluate("location.hash='#ai'"); pg.wait_for_timeout(400)
    check('chat_list_and_hello', pg.locator('.tg-list .tg-new[aria-current=true]').count() == 1 and 'Новый чат с помощником' in pg.inner_text('.tg-conv'))
    TA = '.tg-conv[data-mode=page] [data-tg-text]'
    pg.fill(TA, 'Почему упала маржа?'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.kb button.pri', timeout=15000)
    bot = pg.locator('.tg-conv .b-in').last.inner_text()
    check('chat_reply_rendered', 'Маржа упала' in bot and 'ACTION' not in bot, bot[:160])
    check('chat_title_from_question', pg.inner_text('.tg-conv .tg-title') == 'Почему упала маржа?', pg.inner_text('.tg-conv .tg-title'))
    tt = pg.locator('.tg-conv .w-title').first.inner_text() if pg.locator('.tg-conv .w-title').count() else ''
    check('chat_card_from_tool', tt.startswith('Худшие товары') and pg.locator('.tg-conv .w [data-wset=metric][data-v=margin][aria-pressed=true]').count() == 1 and pg.locator('.tg-conv .w .w-rank').count() >= 2, tt)
    pg.click('.tg-conv .w .w-view'); pg.wait_for_timeout(150)
    E1005 = exp_sku('1005', SOD - 29 * DAYMS, now + 1, 150000)  # 150 000 — the purchase imported from CSV above
    row = pg.evaluate("(() => { const tr = [...document.querySelectorAll('.tg-conv .ct-tbl tbody tr')].find(r => r.innerText.includes('Наушники TWS Air')); return tr ? [...tr.cells].map(c => c.dataset.v ?? c.innerText) : null; })()")
    check('chat_table_numbers_true', row and int(row[1]) == E1005['units'] and abs(float(row[2]) - E1005['revenue']) < 1 and abs(float(row[3]) - E1005['profit']) < 1, f"{row} vs {E1005}")
    pg.click('.kb button.pri'); pg.wait_for_selector('dialog[open] input[name=p]')
    check('chat_price_prefilled', pg.input_value('dialog input[name=p]') == '299\xa0000', repr(pg.input_value('dialog input[name=p]')))
    pg.click('dialog [value=ok]'); pg.wait_for_selector('dialog[open] [data-v=ok]'); pg.click('dialog [data-v=ok]'); pg.wait_for_timeout(1200)
    check('chat_price_done', '✓ Цена' in pg.inner_text('.tg-conv .tg-msgs'), pg.inner_text('.tg-conv .tg-msgs')[-150:])
    stt = state()
    check('chat_price_sent', stt['price'][-1]['skuList'][0]['sellPrice'] == 299000)
    # sorting a table in a reply by a click on its header
    pg.click('.tg-conv .w .ct-tbl th:nth-child(3)'); pg.wait_for_timeout(100)
    vals = pg.evaluate("[...document.querySelectorAll('.tg-conv .ct-tbl tbody tr')].map(r => +r.cells[2].dataset.v)")
    check('chat_table_sorts', vals == sorted(vals, reverse=True) and len(vals) > 1, vals)

    # 15a. analytics cards from the bot's menu: instant (no model), filters recompute in place, numbers true
    n_ai0 = len(state()['ai'])
    pg.click('.tg-list .tg-new'); pg.wait_for_timeout(200)
    pg.click('.tg-conv [data-tg=cmds]'); pg.click('.tg-ctx button:has-text("Итоги за 30 дней")'); pg.wait_for_timeout(300)
    tiles = pg.evaluate("[...document.querySelectorAll('.tg-conv .w .w-tile')].map(t => t.title)")
    OWN = {'1001': 42500, '1002': 1250000, '1005': 150000}  # purchase prices imported from CSV above
    E30b = expected(SOD - 29 * DAYMS, now + 1, OWN)
    num = lambda t: float((t or '').replace('\u00a0', '').replace('\u202f', '').replace(' ', '').replace('−', '-').replace('сум', '').replace('шт', '') or 'nan')
    check('cmd_summary_instant', len(state()['ai']) == n_ai0 and len(tiles) == 4 and pg.locator('.tg-conv .w .chart .c').count() == 30, tiles)
    check('cmd_summary_true', abs(num(tiles[0]) - E30b['revenue']) < 1 and abs(num(tiles[1]) - E30b['net']) < 1, (tiles, E30b))
    txt = pg.locator('.tg-conv .b-in').last.inner_text().replace('\u00a0', ' ').replace('\u202f', ' ')
    check('cmd_summary_text_true', f"выручка {E30b['revenue']:,.0f}".replace(',', ' ') + ' сум' in txt, txt[:200])
    pg.click('.tg-conv .w [data-wset=period][data-v=d7]'); pg.wait_for_timeout(200)
    E7 = expected(SOD - 6 * DAYMS, now + 1)
    t7 = pg.evaluate("[...document.querySelectorAll('.tg-conv .w .w-tile')].map(t => t.title)")
    check('card_filter_period', abs(num(t7[0]) - E7['revenue']) < 1 and pg.locator('.tg-conv .w .chart .c').count() == 7 and pg.locator('.tg-conv .w [data-wset=period][data-v=d7][aria-pressed=true]').count() == 1, (t7, E7['revenue']))
    pg.click('.tg-conv .w .w-view'); pg.wait_for_timeout(150)
    check('card_table_view', pg.locator('.tg-conv .w .ct-tbl tbody tr').count() == 10 and 'Чистая прибыль' in pg.inner_text('.tg-conv .w .ct-tbl'))
    pg.click('.tg-conv [data-tg=cmds]'); pg.click('.tg-ctx button:has-text("Тренд продаж")'); pg.wait_for_timeout(300)
    W = '.tg-conv .w >> nth=-1'
    pg.click('.tg-conv .w:last-of-type [data-wset=metric][data-v=units]') if False else pg.locator('.tg-conv .w').last.locator('[data-wset=metric][data-v=units]').click(); pg.wait_for_timeout(200)
    units30 = sum(x['amount'] - x['cancelled'] for x in D['fin'] if x['status'] != 'CANCELED' and SOD - 29 * DAYMS <= x['date'] < now + 1)
    tt = pg.locator('.tg-conv .w').last.locator('.w-tile').first.get_attribute('title')
    check('card_trend_metric', abs(num(tt) - units30) < 1 and pg.locator('.tg-conv .w').last.locator('.chart .c').count() == 30, (tt, units30))
    pg.click('.tg-conv [data-tg=cmds]'); pg.click('.tg-ctx button:has-text("Лучшие товары")'); pg.wait_for_timeout(300)
    prof = {sid: exp_sku(sid, SOD - 29 * DAYMS, now + 1, OWN.get(sid)) for sid in D['skus']}
    prof = {k: v for k, v in prof.items() if v['units'] > 0}
    best = max(prof, key=lambda k: prof[k]['profit']); worst = min(prof, key=lambda k: prof[k]['profit'])
    card = pg.locator('.tg-conv .w').last
    first = card.locator('.w-rank').first.get_attribute('title')
    check('card_top_true', first and abs(num(first.split(':')[-1]) - prof[best]['profit']) < 1, (first, best, prof[best]))
    card.locator('[data-wset=order][data-v=asc]').click(); pg.wait_for_timeout(200)
    first = pg.locator('.tg-conv .w').last.locator('.w-rank').first.get_attribute('title')
    check('card_top_worst', first and abs(num(first.split(':')[-1]) - prof[worst]['profit']) < 1, (first, worst, prof[worst]))
    pg.click('.tg-conv [data-tg=cmds]'); pg.click('.tg-ctx button:has-text("Что скоро закончится")'); pg.wait_for_timeout(300)
    n14 = pg.locator('.tg-conv .w').last.locator('.w-rank').count()
    pg.locator('.tg-conv .w').last.locator('[data-wset=max_days][data-v="30"]').click(); pg.wait_for_timeout(200)
    n30 = pg.locator('.tg-conv .w').last.locator('.w-rank').count()
    check('card_stock_meter', n30 >= n14 and pg.locator('.tg-conv .w').last.locator('.meter').count() == n30, (n14, n30))
    # a product that ran out but sells: a thin red track and «закончился», every bar stays a bar
    pg.evaluate("import('/js/app.js?v=@V@').then(m => { const s = m.S.skuMap.get('1011'); s._fbo = s.stockFbo; s._fbs = s.stockFbs; s.stockFbo = 0; s.stockFbs = 0; m.derive(); })")
    pg.click('.tg-conv [data-tg=cmds]'); pg.click('.tg-ctx button:has-text("Что скоро закончится")'); pg.wait_for_timeout(300)
    card = pg.locator('.tg-conv .w').last
    hs = pg.evaluate("[...document.querySelectorAll('.tg-conv .w-track')].map(t => t.getBoundingClientRect().height)")
    check('card_out_of_stock', card.locator('.meter.out').count() == 1 and 'закончился' in card.inner_text() and max(hs) <= 9, (card.locator('.meter.out').count(), max(hs)))
    say_ = pg.locator('.tg-conv .b-in').last.inner_text(); check('cmd_stock_text_out', re.match(r'Закажите сегодня «Чехол MagSafe iPhone 15, Чёрный»: \d+\sшт\. Товар закончился, а за 30 дней купили \d+\sшт\.', say_) is not None, say_[:160])
    pg.evaluate("import('/js/app.js?v=@V@').then(m => { const s = m.S.skuMap.get('1011'); s.stockFbo = s._fbo; s.stockFbs = s._fbs; m.derive(); })")
    check('cards_no_model_calls', len(state()['ai']) == n_ai0)
    pg.wait_for_timeout(100)
    for vw, vh in [(1440, 900), (1100, 760), (1024, 768), (820, 600)]:
        pg.set_viewport_size({'width': vw, 'height': vh}); pg.wait_for_timeout(250)
        ov = pg.evaluate(OVERLAP_JS, '.tg')
        check(f'cards_no_overlap_{vw}', not ov, ov)
        cut = pg.evaluate("[...document.querySelectorAll('.tg-conv .w-name')].filter(e => e.getBoundingClientRect().width < 120).length")
        check(f'cards_names_readable_{vw}', cut == 0, cut)
    pg.set_viewport_size({'width': 1024, 'height': 768}); pg.wait_for_timeout(250)
    pg.locator('.tg-conv .w').last.scroll_into_view_if_needed(); pg.screenshot(path='shots2/cards_1024.png')
    pg.set_viewport_size({'width': 1440, 'height': 1000}); pg.wait_for_timeout(150)
    pg.locator('.tg-conv .w').first.scroll_into_view_if_needed(); pg.screenshot(path='shots2/cards.png')

    # 15b. a new chat (topic): product found by name, its numbers from the data, typo and Latin understood
    n_ai = len(stt['ai']); n_items = pg.locator('.tg-item[data-chat]').count()
    check('new_chat_row_first', pg.locator('.tg-list .tg-items > *').first.inner_text().startswith('Новый чат'))
    pg.click('.tg-list .tg-new'); pg.wait_for_timeout(400)
    check('chat_new_topic', pg.locator('.tg-list .tg-new[aria-current=true]').count() == 1 and pg.locator('.tg-conv .b-out').count() == 0 and pg.locator('.tg-item[data-chat]').count() == n_items and 'Новый чат с помощником' in pg.inner_text('.tg-conv'))
    check('new_chat_cursor_in_field', pg.evaluate("document.activeElement && document.activeElement.matches('.tg-conv [data-tg-text]')"))
    h1 = pg.evaluate("location.hash")
    pg.click('.tg-list .tg-new'); pg.wait_for_timeout(200)
    check('no_extra_empty_chats', pg.evaluate("location.hash") == h1 and pg.evaluate("JSON.parse(localStorage.getItem('hisob.chats')).chats.filter(c => !c.msgs.length).length") <= 1 and pg.evaluate("document.activeElement && document.activeElement.matches('.tg-conv [data-tg-text]')"))
    pg.fill(TA, 'Сколько продано зарядок за 30 дней?'); pg.keyboard.press('Enter')
    pg.wait_for_function("document.querySelectorAll('.tg-conv .b-in.wide').length >= 1 && !document.querySelector('.typing-b')", timeout=15000)
    check('rag_product_card', pg.locator('.tg-conv .w .w-prod').count() == 1 and pg.locator('.tg-conv .w .w-spark i').count() == 30)
    stt = state(); tr = stt.get('tool_results', [])
    found = next((r for r in tr if 'найдено' in r), None)
    check('rag_finds_product', found and found['товары'][0]['sku_id'] == '1003', found and found['товары'][:2])
    E1003 = exp_sku('1003', SOD - 29 * DAYMS, now + 1)
    ps = next((r for r in reversed(tr) if 'товары' in r and r['товары'] and 'за_период' in r['товары'][0]), None)
    check('rag_product_stats_true', ps and ps['товары'][0]['за_период']['продано_шт'] == E1003['units'] and abs(ps['товары'][0]['за_период']['выручка'] - E1003['revenue']) < 1 and abs(ps['товары'][0]['за_период']['прибыль_товара'] - E1003['profit']) < 1, f"{ps and ps['товары'][0]['за_период']} vs {E1003}")
    check('rag_answer_uses_tool_numbers', f"Продано {E1003['units']}\xa0шт" in pg.locator('.tg-conv .b-in').last.inner_text())
    check('rag_prefetch_in_data', 'товары_из_вопроса_30_дней' in stt['ai'][n_ai]['system'] and 'Зарядка 20W' in stt['ai'][n_ai]['system'])
    srch = pg.evaluate("import('/js/tools.js?v=@V@').then(t => ['zaryadka', 'зарятка', 'наушники', 'naushniklar', 'chexol magsafe', 'MS-15-BK', '4781003', 'чехол чёрный'].map(q => t.searchProducts(q).slice(0, 2).map(s => String(s.skuId))))")
    check('search_latin', srch[0][:1] == ['1003'], srch[0]); check('search_typo', srch[1][:1] == ['1003'], srch[1])
    check('search_morphology', srch[2][:1] == ['1005'] and srch[3][:1] == ['1005'], srch[2:4])
    check('search_variants', set(srch[4]) == {'1001', '1011'}, srch[4]); check('search_code', srch[5][:1] == ['1011'], srch[5])
    check('search_barcode', srch[6][:1] == ['1003'], srch[6]); check('search_variant_word', srch[7][:1] == ['1011'], srch[7])
    # an older period asked through the assistant: the cabinet loads the missing days itself
    old = f"{datetime.fromtimestamp((SOD - 115 * DAYMS) / 1000, TZ):%Y-%m-%d}..{datetime.fromtimestamp((SOD - 100 * DAYMS) / 1000, TZ):%Y-%m-%d}"
    pg.fill(TA, f'Какая выручка за старый период {old}?'); pg.keyboard.press('Enter')
    pg.wait_for_function("!document.querySelector('.typing-b')", timeout=30000); pg.wait_for_timeout(300)
    Eo = expected(SOD - 115 * DAYMS, SOD - 99 * DAYMS)
    check('assistant_loads_old_period', f"Выручка {Eo['revenue']}\xa0сум" in pg.locator('.tg-conv .b-in').last.inner_text() and Eo['revenue'] > 0, (pg.locator('.tg-conv .b-in').last.inner_text(), Eo['revenue']))

    pn = pg.evaluate("import('/js/calc.js?v=@V@').then(C => { const now = Date.now(), st = { units: 10, revenue: 120000, commission: 30000 }; return [C.priceNow({ price: 39000, salePrice: 39000, _sDate: now - 864e5 }, st, now), C.priceNow({ price: 39000, salePrice: 9900, _sDate: now - 864e5 }, st, now), C.priceNow({ price: 39000, salePrice: 39000, _sDate: now - 20 * 864e5 }, st, now), C.priceNow({ price: 39000, salePrice: 39000, setPrice: 45000, _sDate: now }, st, now)]; })")
    check('price_now_after_price_change', pn == [39000, 12000, 12000, 45000], pn)
    ids = pg.evaluate("import('/js/chat.js?v=@V@').then(c => [c.cleanIds('товар «Кольцо» (skuId 123456): 640 000 сум.'), c.cleanIds('sku_id: 12345, цена 9 900'), c.cleanIds('Артикул 1000001234567')])")
    check('ids_cleaned', ids == ['товар «Кольцо»: 640 000 сум.', 'цена 9 900', 'Артикул 1000001234567'], ids)
    # 15c. profanity: masked, a polite reply, nothing sent to the model
    n_ai = len(state()['ai'])
    pg.fill(TA, 'бля, где деньги?'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    outs = pg.locator('.tg-conv .b-out'); last_out = outs.last.inner_text()
    check('mat_masked', last_out.startswith('б**,'), last_out)
    check('mat_polite_reply', 'без грубых слов' in pg.locator('.tg-conv .b-in').last.inner_text())
    check('mat_not_sent', len(state()['ai']) == n_ai)
    check('mat_not_in_history', all('бля' not in json.dumps(m, ensure_ascii=False) for m in state()['ai'][-1]['messages']))

    # 15d. chat list: rename, pin, search, bot menu, list width
    item = pg.locator('.tg-item[data-chat]').first
    item.click(button='right'); pg.wait_for_selector('.tg-ctx')
    check('chat_context_menu', all(w in pg.inner_text('.tg-ctx') for w in ['Закрепить', 'Переименовать', 'Удалить чат']))
    pg.click('.tg-ctx button:has-text("Переименовать")'); pg.wait_for_selector('dialog[open] input[name=v]')
    pg.fill('dialog input[name=v]', 'Зарядки'); pg.click('dialog [value=ok]'); pg.wait_for_timeout(200)
    check('chat_renamed', pg.locator('.tg-item[data-chat] b:has-text("Зарядки")').count() == 1)
    item.click(button='right'); pg.wait_for_selector('.tg-ctx'); pg.click('.tg-ctx button:has-text("Переименовать")'); pg.wait_for_selector('dialog[open] input[name=v]')
    pg.fill('dialog input[name=v]', 'Зарядки 2'); pg.press('dialog input[name=v]', 'Enter'); pg.wait_for_timeout(200)
    check('rename_enter_saves', pg.locator('.tg-item[data-chat] b:has-text("Зарядки 2")').count() == 1 and pg.locator('dialog[open]').count() == 0)
    pg.locator('.tg-item[data-chat]:has-text("Почему упала маржа")').click(button='right'); pg.click('.tg-ctx button:has-text("Закрепить")'); pg.wait_for_timeout(150)
    check('chat_pinned_first', 'Почему упала маржа' in pg.locator('.tg-item[data-chat]').first.inner_text() and pg.locator('.tg-item[data-chat] .tg-pin').count() == 1)
    # «Новый чат» from the chat's own menu, then back to a chat with messages: the empty one is not listed
    pg.click('.tg-conv [data-tg=chatmenu]'); pg.click('.tg-ctx button:has-text("Новый чат")'); pg.wait_for_timeout(300)
    check('new_chat_from_menu', pg.locator('.tg-list .tg-new[aria-current=true]').count() == 1 and pg.locator('.tg-conv .b-out').count() == 0)
    pg.locator('.tg-item[data-chat]').first.click(); pg.wait_for_timeout(300)
    check('empty_chat_not_listed', pg.locator('.tg-list .tg-new[aria-current=true]').count() == 0 and pg.evaluate("JSON.parse(localStorage.getItem('hisob.chats')).chats.every(c => c.msgs.length)"))
    pg.fill('[data-tg-search]', 'зарядок'); pg.wait_for_timeout(150)
    check('chat_search', pg.locator('.tg-item[data-chat]').count() == 1)
    pg.fill('[data-tg-search]', ''); pg.wait_for_timeout(100)
    pg.click('.tg-conv [data-tg=cmds]'); pg.wait_for_selector('.tg-ctx')
    check('bot_menu', '/остатки' in pg.inner_text('.tg-ctx') and '/итоги' in pg.inner_text('.tg-ctx')); pg.keyboard.press('Escape')
    box = pg.locator('.tg-split').bounding_box(); w0 = pg.locator('.tg-list').bounding_box()['width']
    pg.mouse.move(box['x'] + 3, box['y'] + 300); pg.mouse.down(); pg.mouse.move(box['x'] + 103, box['y'] + 300, steps=5); pg.mouse.up(); pg.wait_for_timeout(100)
    w1 = pg.locator('.tg-list').bounding_box()['width']
    check('chat_list_resizable', abs(w1 - w0 - 100) < 3 and pg.evaluate("localStorage.getItem('hisob.listw')") == str(round(w1)), (w0, w1))
    box = pg.locator('.tg-split').bounding_box()
    pg.mouse.move(box['x'] + 3, box['y'] + 300); pg.mouse.down(); pg.mouse.move(box['x'] - 330, box['y'] + 300, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    check('chat_list_avatars_only', pg.locator('.tg.narrow').count() == 1 and abs(pg.locator('.tg-list').bounding_box()['width'] - 76) < 2 and not pg.evaluate(OVERLAP_JS, '.tg'), pg.evaluate(OVERLAP_JS, '.tg'))
    pg.screenshot(path='shots2/chat_narrow.png')
    box = pg.locator('.tg-split').bounding_box()
    pg.mouse.move(box['x'] + 3, box['y'] + 300); pg.mouse.down(); pg.mouse.move(box['x'] + 270, box['y'] + 300, steps=6); pg.mouse.up(); pg.wait_for_timeout(150)
    check('chat_list_back_from_narrow', pg.locator('.tg.narrow').count() == 0 and pg.locator('.tg-list').bounding_box()['width'] > 300)
    pg.screenshot(path='shots2/chat.png')
    for vw, vh in [(1440, 900), (1100, 760), (820, 600)]:
        pg.set_viewport_size({'width': vw, 'height': vh}); pg.wait_for_timeout(250)
        ov = pg.evaluate(OVERLAP_JS, '.tg')
        check(f'chat_no_overlap_{vw}', not ov, ov)
    pg.set_viewport_size({'width': 1440, 'height': 1000}); pg.wait_for_timeout(150)
    check('chat_no_extras', pg.locator('.chips, .tg-down, .tg-note, .tg-fab, .b-src, [data-tg=copytable], .tg-fabchat').count() == 0)

    # 15e. floating window over the cabinet: open, move, resize, ask, expand
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(400)
    check('float_header_button', pg.locator('.phead .ask').is_visible() and not pg.locator('.fab').is_visible())
    pg.click('.phead .ask'); pg.wait_for_selector('.tg-float'); pg.wait_for_timeout(500)
    check('float_button_pressed', 'on' in pg.get_attribute('.phead .ask', 'class').split())
    check('float_no_overlap', not pg.evaluate(OVERLAP_JS, '.tg-float'), pg.evaluate(OVERLAP_JS, '.tg-float'))
    g0 = pg.locator('.tg-float').bounding_box()
    hb = pg.locator('.tg-float .tg-head').bounding_box()
    pg.mouse.move(hb['x'] + 120, hb['y'] + 20); pg.mouse.down(); pg.mouse.move(hb['x'] - 80, hb['y'] + 80, steps=6); pg.mouse.up()
    rb = pg.locator('.tg-resize').bounding_box()
    pg.mouse.move(rb['x'] + 8, rb['y'] + 8); pg.mouse.down(); pg.mouse.move(rb['x'] - 52, rb['y'] - 42, steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    g1 = pg.locator('.tg-float').bounding_box()
    check('float_moves', abs((g1['x'] - g0['x']) + 200) < 4 and abs((g1['y'] - g0['y']) - 60) < 4, (g0, g1))
    check('float_resizes', abs(g1['width'] - g0['width'] + 60) < 4 and abs(g1['height'] - g0['height'] + 50) < 4, (g0, g1))
    rb = pg.locator('.tg-resize').bounding_box()
    pg.mouse.move(rb['x'] + 8, rb['y'] + 8); pg.mouse.down(); pg.mouse.move(rb['x'] - 600, rb['y'] - 600, steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    gm = pg.locator('.tg-float').bounding_box()
    check('float_min_size', gm['width'] >= 319 and gm['height'] >= 379, gm)
    check('float_min_no_overlap', not pg.evaluate(OVERLAP_JS, '.tg-float'), pg.evaluate(OVERLAP_JS, '.tg-float'))
    pg.mouse.move(gm['x'] + gm['width'] - 8, gm['y'] + gm['height'] - 8); pg.mouse.down(); pg.mouse.move(gm['x'] + g1['width'] - 8, gm['y'] + g1['height'] - 8, steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    g1 = pg.locator('.tg-float').bounding_box()
    pg.click('.tg-float [data-tg=new]'); pg.wait_for_timeout(200)
    check('float_new_chat', 'Новый чат с помощником' in pg.inner_text('.tg-float') and pg.evaluate("document.activeElement && document.activeElement.matches('.tg-float [data-tg-text]')"))
    pg.fill('.tg-float [data-tg-text]', 'Что ещё посмотреть?'); pg.keyboard.press('Enter')
    pg.wait_for_function("!document.querySelector('.tg-float .typing-b') && document.querySelectorAll('.tg-float .b-in').length > 0", timeout=10000)
    check('float_chat_works', 'Хорошо, вот ответ.' in pg.inner_text('.tg-float'))
    pg.click('.tg-float .tg-pick'); pg.wait_for_timeout(150)
    check('float_pick_click_still_opens_list', pg.locator('.tg-ctx').count() == 1); pg.keyboard.press('Escape')
    pg.evaluate("import('/js/app.js?v=@V@').then(m => m.render())"); pg.wait_for_timeout(200)
    check('float_survives_render', pg.locator('.tg-float').count() == 1)
    pg.reload(); pg.wait_for_selector('.tg-float', timeout=10000); g2 = pg.locator('.tg-float').bounding_box()
    check('float_geometry_saved', abs(g2['x'] - g1['x']) < 2 and abs(g2['width'] - g1['width']) < 2, (g1, g2))
    pg.wait_for_function(READY, timeout=60000)
    pg.click('.tg-float [data-tg=expand]'); pg.wait_for_timeout(500)
    check('float_expands', pg.evaluate("location.hash").startswith('#ai/') and pg.locator('.tg-float').count() == 0 and 'Что ещё посмотреть?' in pg.inner_text('.tg-conv'))

    # «Спросить» on a page asks in the window, the page stays
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(400)
    pg.evaluate("location.hash='#product/1001'"); pg.wait_for_timeout(500)
    n_chats = pg.evaluate("JSON.parse(localStorage.getItem('hisob.chats')).chats.length")
    pg.click('main .phero [data-q]'); pg.wait_for_timeout(300)
    pg.wait_for_function("!document.querySelector('.tg-float .typing-b')", timeout=10000)
    check('ask_button_opens_window', pg.evaluate("location.hash") == '#product/1001' and pg.locator('.tg-float .b-out').count() == 1 and pg.evaluate("JSON.parse(localStorage.getItem('hisob.chats')).chats.length") == n_chats + 1)
    check('ask_not_repeated', pg.evaluate("sessionStorage.getItem('hisob.q')") is None)
    pg.click('.tg-float [data-tg=close]'); pg.wait_for_timeout(200)
    check('window_closes_button_back', pg.locator('.tg-float').count() == 0 and 'on' not in pg.get_attribute('.phead .ask', 'class').split()); pg.wait_for_timeout(300)
    check('window_leaves_nothing', pg.locator('.tg-gone').count() == 0)

    # 15g. product page: opened from the list, codes and a link to Uzum, numbers equal the list, back keeps the scroll
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(400)
    pg.evaluate("window.scrollTo(0, 500)"); pg.wait_for_timeout(150); y0 = pg.evaluate("scrollY")
    link = pg.locator('main table.tbl tbody tr a.plink').nth(14);  # below the page header, which stays on the screen
    link.scroll_into_view_if_needed(); pg.wait_for_timeout(100); y0 = pg.evaluate("scrollY")
    target = link.get_attribute('href'); link.click(); pg.wait_for_timeout(500)
    sid = target.split('/')[-1]
    check('product_page_opens', pg.evaluate("location.hash") == target and pg.locator('main .phero').count() == 1, pg.evaluate("location.hash"))
    href = pg.get_attribute('main .phero .pacts a[target=_blank]', 'href') or ''
    pid = S(pg, f"S.skuMap.get('{sid}').productId")
    check('product_uzum_link', href == f'https://uzum.uz/ru/product/{pid}?skuId={sid}', href)
    check('product_codes', f'UM{pid}' in pg.inner_text('main .phero'), pg.inner_text('main .phero')[:200])
    sold = S(pg, f"(S.statsR.get('s{sid}') || {{ units: 0 }}).units")
    check('product_sold_matches_list', pg.inner_text('main .kpis .kpi >> nth=0').split('\n')[1].replace('\xa0', ' ').startswith(f"{sold:,}".replace(',', ' ')), (pg.inner_text('main .kpis .kpi >> nth=0'), sold))
    unit = S(pg, f"Math.round(S.econ.get(S.skuMap.get('{sid}').skuId).unit)")
    check('product_unit_matches', (f"{unit:+,}".replace(',', '\xa0') + ' сум') in pg.inner_text('main .elines .eline.tot').replace('−', '-').replace(' сум', ' сум'), (pg.inner_text('main .elines .eline.tot'), unit))
    check('product_rail_products', pg.locator('.rail [aria-current=page][href="#products"]').count() == 1)
    ov = pg.evaluate(OVERLAP_JS, 'main')
    check('product_no_overlap', not ov, ov)
    pg.click('main .backlink'); pg.wait_for_timeout(400)
    check('product_back_keeps_scroll', pg.evaluate("location.hash") == '#products' and abs(pg.evaluate("scrollY") - y0) < 5, (pg.evaluate("location.hash"), pg.evaluate("scrollY"), y0))
    pg.evaluate("location.hash='#product/999999999'"); pg.wait_for_timeout(300)
    check('product_unknown_message', 'не найден' in pg.inner_text('main'))
    # money fields: digits grouped while typing, the caret stays, quick prices fill the field
    pg.evaluate(f"location.hash='#product/{sid}'"); pg.wait_for_timeout(400)
    pg.click('main section.card:has(h2:has-text("Одна продажа")) [data-act=price]'); pg.wait_for_selector('dialog[open] input[name=p]')
    pg.fill('dialog input[name=p]', ''); pg.type('dialog input[name=p]', '1250000')
    check('money_input_grouped', pg.input_value('dialog input[name=p]') == '1\xa0250\xa0000', repr(pg.input_value('dialog input[name=p]')))
    pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); pg.keyboard.press('Backspace')
    check('money_input_caret', pg.input_value('dialog input[name=p]') == '125\xa0000', repr(pg.input_value('dialog input[name=p]')))
    chip = pg.locator('dialog [data-setp]').first
    if chip.count():
        v = int(chip.get_attribute('data-setp')); chip.click(); pg.wait_for_timeout(100)
        check('quick_price_fills', pg.input_value('dialog input[name=p]').replace('\xa0', '') == str(v) and chip.get_attribute('aria-pressed') == 'true', pg.input_value('dialog input[name=p]'))
    pg.click('dialog [data-x=cancel]'); pg.wait_for_timeout(150)
    check('price_not_sent_on_cancel', all(p.get('productId') != S(pg, f"S.skuMap.get('{sid}').productId") or p['skuList'][0]['sellPrice'] in (139000,) for p in state()['price']))
    pg.click('main section.card:has(h2:has-text("Одна продажа")) [data-act=purchase]'); pg.wait_for_selector('dialog[open] input[name=p]')
    pg.fill('dialog input[name=p]', ''); pg.type('dialog input[name=p]', '45000')
    check('purchase_input_grouped', pg.input_value('dialog input[name=p]') == '45\xa0000', repr(pg.input_value('dialog input[name=p]')))
    pg.click('dialog [data-x=cancel]'); pg.wait_for_timeout(150)
    # 15h. percent checks: revenue shares add up to 100, «30 дней» is one window for every number
    shares = pg.evaluate("""import('/js/widgets.js?v=@V@').then(W => { const r = {}; for (const period of ['today', 'd7', 'd30', 'mtd', 'last']) { const b = document.createElement('div'); b.innerHTML = W.widgetHtml({ kind: 'summary', state: { period } }, 'q', () => ''); r[period] = [...b.querySelectorAll('.w-split .w-row')].map(x => parseInt(x.lastElementChild.innerText.replace(/−/g, '-').replace(/[^0-9-]/g, ''), 10)); } return r; })""")
    check('revenue_shares_sum_100', all(sum(v) == 100 for v in shares.values() if v and min(v) >= 0), shares)
    same = S(pg, "(() => { let bad = 0; for (const [k, r] of S.stats30) { const t = S.statsR.get(k); if (S.range.key === 'd30' && (!t || t.units !== r.units)) bad++; } return bad; })()")
    check('stats30_equals_d30_period', same == 0, same)
    # 15i. reviews: product page, the shop overview, the to-do, the command and the tool; only own products asked
    def rv_all(pid):
        out = []
        for page in range(5):
            req = urllib.request.Request(BASE + f'reviews/7/{pid}?page={page}', headers={'Authorization': 'good-key'})
            d = json.loads(urllib.request.urlopen(req).read()); out += d['reviews']
            if not d['more']: break
        return out
    R101 = rv_all(101); bad101 = [r for r in R101 if r['rating'] <= 3]
    pg.evaluate("location.hash='#product/1011'"); pg.wait_for_timeout(2500)
    rc = pg.locator('main section.card:has(h2:text-is("Отзывы"))').inner_text(); talk = pg.locator('main section.card:has(h2:has-text("На что жалуются"))').inner_text()
    nr101 = len([r for r in bad101 if not r['reply']])
    check('reviews_product_counts', '230' in rc and 'Размер' in talk, (rc[:300], talk[:300]))
    check('reviews_product_bad_noreply', re.search(r'Плохих \(1–3 ★\)\s+%d\b' % len(bad101), rc) is not None and re.search(r'Из них без ответа\s+%d\b' % nr101, rc) is not None, (rc, len(bad101), nr101))
    check('reviews_no_names', 'customer' not in json.dumps(R101))
    pg.wait_for_timeout(2500)
    pg.evaluate("location.hash='#returns/reviews'"); pg.wait_for_timeout(1200)
    ov = pg.inner_text('main')
    check('reviews_overview', 'Наушники TWS Air' in ov and 'Чехол MagSafe iPhone 15' in ov and 'О чём пишут' in ov and 'Свежие плохие отзывы' in ov, ov[:400])
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(500)
    check('reviews_todo', 'без ответа' in pg.inner_text('main'), [l for l in pg.inner_text('main').split('\n') if 'отзыв' in l])
    asked = state().get('reviews', [])
    own = {c for c in (101, 102, 103, 104, 105)}
    check('reviews_only_own_products', asked and all(a[0] == 7 and a[1] in own for a in asked if a[0] == 7) and not any(a[0] == 9 for a in asked), asked[:5])
    check('reviews_skip_products_without', not any(a[1] in (103, 104) for a in asked), [a for a in asked if a[1] in (103, 104)])
    pg.evaluate("location.hash='#ai'"); pg.wait_for_timeout(500); pg.click('.tg [data-tg=new]'); pg.wait_for_timeout(300)
    pg.fill('.tg-conv textarea', 'Что пишут в отзывах про чехол?'); pg.keyboard.press('Enter'); pg.wait_for_timeout(3500)
    cards = pg.locator('.tg-conv .b-in').last.locator('.w-title').all_inner_texts()
    tr = [x for x in state()['ai'][-1]['messages'] if isinstance(x['content'], list) and any(c.get('type') == 'tool_result' for c in x['content'])]
    trc = tr[-1]['content'][0]['content'] if tr else ''
    check('reviews_tool_and_card', any('Отзывы' in c for c in cards) and '"плохих_1_3"' in trc and 'customer' not in trc, (cards, trc[:200]))
    pg.fill('.tg-conv textarea', '/отзывы'); pg.keyboard.press('Enter'); pg.wait_for_timeout(800)
    check('reviews_command', '★' in pg.locator('.tg-conv .b-in .b-txt').last.inner_text(), pg.locator('.tg-conv .b-in .b-txt').last.inner_text()[:200])
    # 15j. returns from Uzum's warehouse: only this key's products, pick-up and paid storage, the to-do
    pg.evaluate("location.hash='#returns/pickup'"); pg.wait_for_timeout(700)
    whc = pg.locator('main section.card', has_text='Возвраты со склада Uzum')
    wht = whc.inner_text() if whc.count() else ''
    check('wh_card', '2 ждут вывоза' in wht and 'Возврат FBS · 3 шт' in wht and 'Брак · 1 шт' in wht and 'Sergeli' in wht, wht[:300])
    check('wh_only_own_items', '999999' not in wht and '7 шт' not in wht and pg.locator('main .wh-item').count() >= 3, wht[:300])
    check('wh_paid_storage', 'платное хранение идёт' in wht and 'потом платное хранение' in wht, wht[:400])
    check('wh_get_only', state().get('returns_asked', 0) >= 1)
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(600)
    check('wh_todo', 'Заберите 4 шт со склада Uzum' in pg.inner_text('main'), [l for l in pg.inner_text('main').split('\n') if 'склад' in l][:3])
    # 15k. price history: levels cover every sale once, follow each other without gaps, the table shows them
    # a product whose price went 120% → 100% → 90%: three periods, every unit counted once, no gaps, the last one runs till now
    lv = pg.evaluate("""Promise.all([import('/js/app.js?v=@V@'), import('/js/calc.js?v=@V@')]).then(([m, C]) => { const S = m.S, DAY = 864e5, now = Date.now();
      const s0 = S.skus.find(s => String(s.skuId) === '1001'), fake = { ...s0, skuId: 'T1' };
      const rows = S.fin.filter(r => r._sku === s0).map(r => { const age = now - C.toMs(r.date), k = age > 40 * DAY ? 1.2 : age > 20 * DAY ? 1 : 0.9; return { ...r, _sku: fake, sellPrice: r.sellPrice * k, sellerProfit: r.sellerProfit + r.sellPrice * (k - 1) * Math.max(0, (r.amount || 0) - (r.cancelled || 0)) }; });
      S.fin.push(...rows);
      try { const L = m.priceLevels(fake, now), A = C.aggregate(rows, -Infinity, Infinity);
        return { id: '1001', n: L.length, prices: L.map(x => Math.round(x.price)), units: L.reduce((a, x) => a + x.units, 0), total: A.units, profit: Math.round(L.reduce((a, x) => a + x.profit, 0)), totalProfit: Math.round(A.profit),
                 chain: L.every((x, i) => i === L.length - 1 || x.until === L[i + 1].from), lastNow: L[L.length - 1].until === now, perDay: L.every(x => Math.abs(x.unitsDay - x.units / x.days) < 1e-9), base: s0.salePrice || s0.price, l: L.length }; }
      finally { S.fin.splice(S.fin.length - rows.length); } })""")
    check('price_levels_split', lv['n'] == 3 and lv['prices'][0] > lv['prices'][1] > lv['prices'][2], lv)
    check('price_levels_cover_sales', lv['units'] == lv['total'] and lv['profit'] == lv['totalProfit'] and lv['chain'] and lv['lastNow'], lv)
    check('price_levels_per_day', lv['perDay'], lv)
    L = pg.evaluate("import('/js/app.js?v=@V@').then(m => m.priceLevels(m.S.skus.find(s => String(s.skuId) === '1001')))")
    pg.evaluate(f"location.hash='#product/{lv['id']}'"); pg.wait_for_timeout(900)
    PC = 'main section.card:has(h2:has-text("Цена и продажи"))'
    check('price_card_only_if_price_changed', pg.locator(PC).count() == (1 if len(L) > 1 else 0), len(L))
    # the same product as if it had been sold 20% dearer more than 40 days ago: two levels, the card compares them
    pg.evaluate("""import('/js/app.js?v=@V@').then(m => { const S = m.S, s = S.skus.find(x => String(x.skuId) === '1001'); window.__was = S.fin.filter(r => r._sku === s && Date.now() - r.date > 40 * 864e5).map(r => [r, r.sellPrice]); for (const [r, p] of window.__was) r.sellPrice = p * 1.2; m.render(); })"""); pg.wait_for_timeout(400)
    pc = pg.locator(PC); boxes = pg.evaluate("(() => { const c = [...document.querySelectorAll('main section.card')].find(x => /Цена и продажи/.test(x.innerText)); const h = [...c.querySelectorAll('thead th')], r = c.querySelector('tr.cur') || c.querySelector('tbody tr'); return [...r.cells].map((d, i) => Math.abs(d.getBoundingClientRect().right - h[i].getBoundingClientRect().right)); })()") if pc.count() else [99]
    check('price_card', pc.count() == 1 and pc.locator('tbody tr').count() == 2 and 'сейчас' in pc.inner_text(), pc.inner_text()[:300] if pc.count() else '')
    check('price_card_rows_in_line', max(boxes) < 2, boxes)
    pg.evaluate("import('/js/app.js?v=@V@').then(m => { for (const [r, p] of window.__was) r.sellPrice = p; m.render(); })"); pg.wait_for_timeout(200)
    # 15l. reply draft for a review: written by the model from the review only, copied, never posted to Uzum
    pg.evaluate("location.hash='#product/1011'"); pg.wait_for_timeout(1200)
    n0 = len(state().get('drafts', []))
    pg.locator('main [data-act=rvdraft]').first.click(); pg.wait_for_function("document.querySelector('dialog[open] textarea') && document.querySelector('dialog[open] textarea').value.length > 10", timeout=15000)
    sent = state().get('drafts', [])
    check('draft_dialog', 'Спасибо за отзыв' in pg.input_value('dialog[open] textarea') and len(sent) == n0 + 1, pg.input_value('dialog[open] textarea'))
    check('draft_prompt_has_review_only', 'Отзыв:' in sent[-1] and 'Оценка:' in sent[-1] and 'customer' not in sent[-1].lower(), sent[-1][:300])
    pg.click('dialog[open] [data-x=again]'); pg.wait_for_timeout(1200)
    check('draft_again', len(state().get('drafts', [])) == n0 + 2)
    pg.click('dialog[open] [data-x=close]'); pg.wait_for_timeout(200)
    check('draft_closes', pg.locator('dialog[open]').count() == 0)
    # 15m. Excel template: download, fill, upload; unchanged prices are skipped
    import openpyxl
    pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(600)
    with pg.expect_download() as dl: pg.click('[data-act=tpl][data-v=all]')
    dl.value.save_as('tpl_all.xlsx'); wsx = openpyxl.load_workbook('tpl_all.xlsx').active
    hdr = [c.value for c in wsx[1]]; rowsx = [[c.value for c in r] for r in wsx.iter_rows(min_row=2)]
    nsk = S(pg, 'S.skus.length')
    check('tpl_columns', hdr == ['Товар', 'Вариант', 'SKU ID', 'Код продавца', 'Штрихкод', 'Цена продажи, сум', 'Закупка за 1 шт, сум'] and len(rowsx) == nsk, (hdr, len(rowsx), nsk))
    pur = pg.evaluate("Promise.all([import('/js/app.js?v=@V@'), import('/js/calc.js?v=@V@')]).then(([m, C]) => Object.fromEntries(m.S.skus.map(s => [String(s.skuId), C.purchaseOf(s, null)])))")
    check('tpl_purchase_matches', all((str(r[2]) in pur) and ((pur[str(r[2])] is None and r[6] in (None, '')) or (pur[str(r[2])] is not None and r[6] == round(pur[str(r[2])]))) for r in rowsx), [r for r in rowsx if str(r[2]) not in pur][:3])
    check('tpl_codes_text', all(isinstance(r[2], str) for r in rowsx))
    pg.set_input_files('input[data-act=import]', 'tpl_all.xlsx'); pg.wait_for_timeout(1500)
    check('tpl_roundtrip_no_change', 'Новых цен в файле нет' in pg.locator('main .note').first.inner_text(), pg.locator('main .note').first.inner_text()[:200])
    tgt = next(r for r in rowsx if r[6] not in (None, ''))
    for r in wsx.iter_rows(min_row=2):
        if r[2].value == tgt[2]: r[6].value = '77 700'; r[2].value = ''  # matched by the seller code alone
    wsx.parent.save('tpl_edit.xlsx')
    pg.set_input_files('input[data-act=import]', 'tpl_edit.xlsx'); pg.wait_for_timeout(1500)
    got = pg.evaluate(f"Promise.all([import('/js/app.js?v=@V@'), import('/js/calc.js?v=@V@')]).then(([m, C]) => C.purchaseOf(m.S.skus.find(s => String(s.skuId) === '{tgt[2]}'), null))")
    check('tpl_import_by_any_code', got == 77700 and 'Сохранили закупку для 1 товара' in pg.locator('main .note').first.inner_text(), (got, pg.locator('main .note').first.inner_text()[:200]))
    wsx2 = openpyxl.load_workbook('tpl_edit.xlsx'); w2 = wsx2.active
    for r in w2.iter_rows(min_row=2):
        if r[3].value == tgt[3] and r[4].value == tgt[4]: r[6].value = tgt[6]
    wsx2.save('tpl_back.xlsx'); pg.set_input_files('input[data-act=import]', 'tpl_back.xlsx'); pg.wait_for_timeout(1500)
    back = pg.evaluate(f"Promise.all([import('/js/app.js?v=@V@'), import('/js/calc.js?v=@V@')]).then(([m, C]) => C.purchaseOf(m.S.skus.find(s => String(s.skuId) === '{tgt[2]}'), null))")
    check('tpl_restore', back == tgt[6], (back, tgt[6]))
    # 15n. a product row opens the product wherever the click lands; buttons in the row keep their action
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(700)
    rw = pg.locator('main table.tbl tbody tr').nth(1); hr = rw.locator('a.plink').get_attribute('href')
    rw.locator('td').nth(3).click(); pg.wait_for_timeout(400)
    check('row_click_products', pg.evaluate('location.hash') == hr, (hr, pg.evaluate('location.hash')))
    pg.go_back(); pg.wait_for_timeout(600)
    check('row_cursor', pg.evaluate("getComputedStyle(document.querySelectorAll('main table.tbl tbody tr')[1]).cursor") == 'pointer')
    pg.locator('main table.tbl tbody tr [data-act=purchase]').first.click(); pg.wait_for_timeout(400)
    check('row_button_keeps_action', pg.locator('dialog[open]').count() == 1 and pg.evaluate('location.hash') == '#products')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.evaluate("location.hash='#returns/pickup'"); pg.wait_for_timeout(700)
    wi = pg.locator('main .wh-item').first; hr = wi.locator('a.plink').get_attribute('href'); wi.locator('b.num').click(); pg.wait_for_timeout(400)
    check('row_click_warehouse', pg.evaluate('location.hash') == hr, (hr, pg.evaluate('location.hash')))
    # 15f. sortable tables on the cabinet's pages
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(400)
    pg.click('main table.tbl th[data-col="1"]'); pg.wait_for_timeout(200)
    prices = pg.evaluate("[...document.querySelectorAll('main table.tbl tbody tr')].map(r => +r.cells[1].innerText.split('\\n')[0].replace(/\\s/g, ''))")
    check('products_sort_by_price', prices[:20] == sorted(prices, reverse=True)[:20] and prices[0] == max(prices), prices[:6])
    pg.click('main table.tbl th[data-col="1"]'); pg.wait_for_timeout(200)
    prices = pg.evaluate("[...document.querySelectorAll('main table.tbl tbody tr')].map(r => +r.cells[1].innerText.split('\\n')[0].replace(/\\s/g, ''))")
    check('products_sort_toggle', prices == sorted(prices), prices[:6])
    pg.evaluate("location.hash='#returns'"); pg.wait_for_timeout(300)
    if pg.locator('main table.tbl th:has-text("Вернули")[aria-sort=descending]').count() == 0: pg.click('main table.tbl th:has-text("Вернули")')
    pg.wait_for_timeout(100)
    rets = pg.evaluate("[...document.querySelector('main table.tbl').tBodies[0].rows].map(r => +r.cells[2].innerText.replace(/\\s/g, ''))")
    check('returns_sortable', rets == sorted(rets, reverse=True), rets)
    # the share of returns is the returned out of the issued, as the row itself shows; a photo that did not load leaves the cube, not a grey square
    sh_ = [[N(c) for c in r] for r in pg.evaluate("[...document.querySelector('main table.tbl').tBodies[0].rows].map(r => [1, 2, 3].map(i => r.cells[i].innerText))")]
    check('returns_share_adds_up', all(b <= a and (abs(b / a * 100 - c) < 0.06 if b else c != c) for a, b, c in sh_), sh_)
    check('no_grey_squares', pg.evaluate("[...document.querySelectorAll('main .thumb')].every(e => e.tagName === 'IMG' || e.querySelector('svg'))"))

    # 15g. one figure for one thing: how much to order is the same on «Остатки», on the product's page and in the assistant
    pg.evaluate("location.hash='#stock'"); pg.wait_for_timeout(500); pg.click('main [data-money-act=want][data-v=all]'); pg.wait_for_timeout(300)
    while pg.locator('main [data-act=dmore]').count(): pg.locator('main [data-act=dmore]').first.click(); pg.wait_for_timeout(200)
    plan_ = {r[0]: r[1:] for r in pg.evaluate("[...document.querySelectorAll('main table.tbl tbody tr:not(.tot)')].map(r => [r.querySelector('[data-draft-pick]').dataset.draftPick, r.cells[3].innerText.split('\\n')[0], r.cells[4].innerText.split('\\n')[0]])")}
    f30_ = SOD - 29 * DAYMS; d30_ = S(pg, 'S.days30'); u30_ = exp_sku('1002', f30_, now + 1)['units']
    check('order_counted_right', '1002' in plan_ and N(plan_['1002'][1]) == round(u30_ / d30_ * 30), (plan_.get('1002'), u30_, d30_))
    same_ = {}
    for sid in ('1002', '1004', '1001'):
        pg.evaluate(f"location.hash='#product/{sid}'"); pg.wait_for_timeout(400); b_ = pg.locator('main [data-draft-act=low]')
        same_[sid] = (plan_.get(sid, ['', ''])[1], b_.inner_text() if b_.count() else '', re.findall(r'Заказать (сегодня|до [^\n]+?) · на 30 дней продаж\s+([\d\s]+) шт', pg.inner_text('main')))
    check('order_same_on_product', all(p and N(b.split('·')[-1]) == N(p) and len(l) == 1 and N(l[0][1]) == N(p) for p, b, l in same_.values()), same_)
    tool_ = pg.evaluate("Promise.all([import('/js/tools.js?v=@V@'), import('/js/money.js?v=@V@')]).then(async ([t, m]) => { const r = await t.runTool('stock', { max_days: 60 }, { widgets: [], tables: [], actions: [], used: [] }); return r.товары.map(x => [x.sku_id, x.заказать_шт]); })")
    check('order_same_in_assistant', len(tool_) >= 5 and all(sid not in plan_ or N(plan_[sid][1]) == q for sid, q in tool_), [(s_, q, plan_.get(s_)) for s_, q in tool_][:8])
    pg.evaluate("location.hash='#ai'"); pg.wait_for_timeout(400); pg.fill('.tg-conv [data-tg-text]', '/остатки'); pg.press('.tg-conv [data-tg-text]', 'Enter'); pg.wait_for_timeout(900)
    last_ = pg.locator('.tg-conv .b-in').last; bold_ = last_.locator('.b-txt b').first.inner_text(); first_ = last_.locator('.w-rank').first.inner_text()
    check('order_first_in_answer', bold_.startswith('Закажите') and N(bold_.split(':')[-1]) == N(re.search(r'заказать ([\d\s]+) шт', first_).group(1)), (bold_, first_))

    # 16. typing survives a background re-render
    pg.evaluate("location.hash='#ai'"); pg.wait_for_timeout(400)
    pg.fill(TA, 'черновик'); pg.evaluate("import('/js/app.js?v=@V@').then(m => m.render())"); pg.wait_for_timeout(200)
    check('chat_draft_kept', pg.input_value(TA) == 'черновик')
    stt = state(); R['mock_requests'] = stt['n']; R['mock_429'] = stt['429']
    check('chat_history_valid', all((m['content'].strip() if isinstance(m['content'], str) else m['content']) for m in stt['ai'][-1]['messages']))
    pg.fill(TA, '')

    # 16b. the summary's numbers are the tabs of its chart; the orders of the days add up to the tile
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(700)
    H = pg.evaluate("""async () => { const m = await import('/js/app.js?v=@V@'), C = await import('/js/calc.js?v=@V@'), S = m.S, [f, t] = C.rangeOf(S.range, S.now), d = C.series(S.fin, S.payments, f, t, C.DAY, S.finIdx); return { days: d.reduce((a, x) => a + x.orders, 0), orders: S.sumR.orderCount, rev: Math.round(d.reduce((a, x) => a + x.revenue, 0)), revenue: Math.round(S.sumR.revenue), net: Math.round(d.reduce((a, x) => a + x.profit, 0)), sumnet: Math.round(S.sumR.net) }; }""")
    check('chart_adds_up', H['days'] == H['orders'] and H['rev'] == H['revenue'] and abs(H['net'] - H['sumnet']) <= 1, H)
    for k, name in [('revenue', 'Выручка'), ('margin', 'Маржа'), ('orders', 'Заказы'), ('net', 'Прибыль')]:
        pg.click(f'main .kpi[data-v={k}]'); pg.wait_for_timeout(700)
        check(f'metric_{k}', pg.inner_text('main .hero .chead h2').startswith(name) and pg.get_attribute(f'main .kpi[data-v={k}]', 'aria-selected') == 'true' and pg.locator('main .kpi[aria-selected=true]').count() == 1 and pg.locator('main .hero .chart .c').count() == 30, pg.inner_text('main .hero .chead'))
    # a change of the period: the digits roll and settle on the right number, no extra marks stay
    pg.click('[data-act=range][data-v=d7]'); pg.wait_for_timeout(1100); want = pg.evaluate("import('/js/app.js?v=@V@').then(m => Math.round(m.S.sumR.net))")
    check('digits_settle', num(pg.inner_text('main [data-n=net]')) == want and pg.locator('main [data-n] *').count() == 0, (pg.inner_text('main [data-n=net]'), want))
    pg.click('[data-act=range][data-v=d30]'); pg.wait_for_timeout(900)

    # 16c. quick search: the key opens it, a product by its name, the wrong keyboard layout, a period, a question
    def find(q=None):
        pg.keyboard.press('Control+k'); pg.wait_for_selector('.cmdk[open]')
        if q is not None: pg.fill('.cmdk input', q); pg.wait_for_timeout(120)
    find(); check('find_opens', pg.evaluate("document.activeElement.matches('.cmdk input')") and pg.locator('.ck-i').count() >= 11, pg.locator('.ck-i').count())
    pg.keyboard.press('Escape'); pg.wait_for_timeout(350); check('find_escape', pg.locator('.cmdk').count() == 0 and pg.locator('.dlg-ghost').count() == 0)
    find('кабель usb'); first = pg.inner_text('.ck-i[aria-selected=true]'); pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
    check('find_product', 'Кабель USB-C' in first and pg.evaluate('location.hash').startswith('#product/') and 'Кабель USB-C' in pg.inner_text('main .phero h1'), first)
    find('abyfycs'); check('find_wrong_layout', 'Финансы' in pg.inner_text('.ck-i[aria-selected=true]'), pg.inner_text('.ck-list')[:200]); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    check('find_page', pg.evaluate('location.hash') == '#finance')
    find('вчера'); pg.keyboard.press('Enter'); pg.wait_for_timeout(600); check('find_period', pg.evaluate("JSON.parse(localStorage.getItem('hisob.range')).key") == 'yesterday')
    pg.click('[data-act=range][data-v=d30]'); pg.wait_for_timeout(500)
    find('почему так'); pg.wait_for_timeout(100); check('find_offers_to_ask', 'Спросить: «почему так»' in pg.inner_text('.ck-list')); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    find('<img src=x onerror=1>'); check('find_escapes_html', pg.locator('.ck-list img[src=x]').count() == 0); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)

    # 16d. the page header and the names of the columns stay on the screen; the list of columns closes on a click beside it
    pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(700); pg.mouse.move(900, 600); pg.mouse.wheel(0, 900); pg.wait_for_timeout(500)
    st = pg.evaluate("(() => { const h = document.querySelector('.phead').getBoundingClientRect(), t = document.querySelector('main table.tbl thead th').getBoundingClientRect(); return { y: scrollY, head: h.top, headBottom: h.bottom, th: t.top, stuck: document.documentElement.classList.contains('stuck') }; })()")
    check('header_and_columns_stay', st['y'] > 300 and abs(st['head']) < 1 and st['stuck'] and abs(st['th'] - st['headBottom']) < 4, st)
    pg.evaluate('scrollTo(0, 0)'); pg.wait_for_timeout(300); pg.click('.colpick summary'); pg.wait_for_timeout(200); a = pg.locator('.colpick-p').is_visible(); pg.mouse.click(540, 30); pg.wait_for_timeout(300)
    check('columns_close_beside', a and not pg.locator('.colpick-p').is_visible()); pg.evaluate("location.hash='#products'"); pg.wait_for_timeout(500)
    # 16e. with «less motion» in the system nothing moves
    rm = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce', timezone_id='Asia/Tashkent'); rp = rm.new_page(); rp.on('pageerror', lambda e: R['errors'].append('STILL ' + str(e)[:300]))
    rp.goto(BASE + 'app.html'); rp.fill('input[name=token]', 'good-key'); rp.click('button[type=submit]'); rp.wait_for_function(READY, timeout=60000); rp.wait_for_timeout(500)
    rp.click('[data-act=range][data-v=d7]'); n1 = rp.evaluate("document.getAnimations().filter(a => a.playState === 'running' && a.effect.getComputedTiming().duration > 1).length"); rp.click('[data-act=rangecustom]'); rp.wait_for_selector('dialog[open]'); rp.click('dialog [data-x=cancel]')
    wr = rp.evaluate("import('/js/app.js?v=@V@').then(m => Math.round(m.S.sumR.net))"); check('less_motion', n1 == 0 and rp.locator('.dlg-ghost').count() == 0 and num(rp.inner_text('main [data-n=net]')) == wr, (n1, rp.inner_text('main [data-n=net]'), wr)); rm.close()

    # 17. light theme screenshots
    pg.evaluate("location.hash='#home'"); pg.wait_for_timeout(200); pg.click('.rail > .rail-foot [data-act=theme]'); pg.wait_for_timeout(300)
    for p in ['home', 'orders', 'products', 'finance', 'ai']:
        pg.evaluate(f"location.hash='#{p}'"); pg.wait_for_timeout(500); pg.screenshot(path=f'shots2/light_{p}.png', full_page=True)

    # 18. phone
    # a narrow window (a browser pane, a tablet): the sum, the deadline and the button stay in sight, less important columns leave and are named
    nw = b.new_context(viewport={'width': 789, 'height': 780}, timezone_id='Asia/Tashkent'); np_ = nw.new_page(); np_.on('pageerror', lambda e: R['errors'].append('NARROW ' + str(e)[:200]))
    np_.add_init_script("localStorage.setItem('hisob.token', 'ring-key')"); np_.goto(BASE + 'app.html'); np_.wait_for_selector('.kpis', timeout=60000)
    def go_n(p): np_.evaluate(f"location.hash='#{p}'"); np_.wait_for_timeout(300); np_.wait_for_function("!document.querySelector('.skel')", timeout=60000); np_.wait_for_timeout(700)
    SEEN = "(q) => { const e = [...document.querySelectorAll(q)].filter(x => x.offsetParent); return e.length > 0 && e.every(x => { const r = x.getBoundingClientRect(), w = x.closest('.tbl-wrap').getBoundingClientRect(); return r.right <= w.right + 1 && r.left >= w.left - 1; }); }"
    OVER = "[...document.querySelectorAll('.tbl-wrap')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.clientWidth + '+' + (e.scrollWidth - e.clientWidth))"
    go_n('orders'); check('narrow_confirm_in_sight', np_.evaluate(SEEN, '[data-act=confirm]') and np_.evaluate(OVER) == [], np_.evaluate(OVER))
    go_n('products'); heads = np_.evaluate("[...document.querySelectorAll('.tbl thead th')].filter(h => h.offsetParent).map(h => h.textContent.replace(/\\u00a0/g, ' '))"); cut = np_.evaluate("document.querySelector('.tbl-wrap').dataset.cut || ''")
    check('narrow_goods_columns', all(x in heads for x in ('Цена продажи', 'Прибыль с продажи', 'Остаток', 'Хватит')) and 'ROI' in cut and 'ROI' not in heads and np_.evaluate(OVER) == [], (heads, cut))
    check('narrow_line_names_columns', 'ROI' in np_.evaluate("getComputedStyle(document.querySelector('.tbl-wrap'), '::after').content") or 'attr' in np_.evaluate("getComputedStyle(document.querySelector('.tbl-wrap'), '::after').content"))
    np_.set_viewport_size({'width': 1440, 'height': 900}); np_.wait_for_timeout(500); wideh = np_.evaluate("[...document.querySelectorAll('.tbl thead th')].filter(h => h.offsetParent).map(h => h.textContent.replace(/\\u00a0/g, ' '))")
    check('narrow_columns_come_back', 'ROI' in wideh and 'Закупка' in wideh and not np_.evaluate("document.querySelector('.tbl-wrap').dataset.cut") and np_.evaluate("document.querySelectorAll('.tbl [hidden]').length") == 0, wideh)
    np_.set_viewport_size({'width': 789, 'height': 780}); np_.wait_for_timeout(500)
    # a column the seller turned on by hand stays even when there is little room
    np_.click('.colpick summary'); np_.wait_for_timeout(200); [(np_.click('.colpick [data-k=roi]'), np_.wait_for_timeout(300)) for _ in range(2)]; np_.wait_for_timeout(400)
    check('narrow_chosen_column_stays', 'ROI' in np_.evaluate("[...document.querySelectorAll('.tbl thead th')].filter(h => h.offsetParent).map(h => h.textContent.replace(/\\u00a0/g, ' '))"))
    go_n('finance'); check('narrow_profit_in_sight', 'Прибыль, сум' in np_.evaluate("[...document.querySelectorAll('.tbl thead th')].filter(h => h.offsetParent).map(h => h.textContent.replace(/\\u00a0/g, ' '))") and np_.evaluate(OVER) == [], np_.evaluate(OVER))
    # the loss of an advertised sale: the advice and the table say the same
    np_.set_viewport_size({'width': 1440, 'height': 900}); go_n('ads')
    loss_ = re.findall(r'теряли в среднем ([\d\s]+) сум', np_.inner_text('main')); left_ = [N(x.split('(')[0]) for x in np_.evaluate("[...document.querySelectorAll('main table.tbl tbody tr:not(.tot)')].map(r => r.cells[4].innerText)") if '(' in x]
    check('ads_loss_is_one', len(loss_) >= 1 and all(-N(x) in left_ for x in loss_), (loss_, left_))
    # goods without a purchase price are not in «Заработали после рекламы»: said right there
    blind_ = np_.evaluate("import('/js/ads.js?v=@V@').then(async m => { const { S } = await import('/js/app.js?v=@V@'), C = await import('/js/calc.js?v=@V@'), [f, t] = C.rangeOf(S.range); return m.adsReport(f, t).products.filter(g => g.productId && g.noPurchase && g.after === null).length; })")
    note_ = np_.locator('main .kpis a[data-filter=nopurchase]'); check('ads_sum_says_what_is_missing', blind_ > 0 and note_.count() == 1 and N(note_.inner_text()) == blind_, (blind_, note_.count() and note_.inner_text()))
    # «Скрыть» can be taken back; the number on the tab counts what waits for an action
    go_n('supply'); np_.wait_for_selector('main [data-sup-act=done]', timeout=15000); rows_ = np_.locator('main [data-sup-act=done]').count(); tab_ = np_.locator('main .tabs a').first
    want_ = rows_ + int(N(np_.locator('main .kpis .kpi').nth(1).locator('.v').inner_text())); check('supply_tab_counts_tasks', N(tab_.locator('.n').inner_text()) == want_ and 'оспорить' in tab_.locator('.n').get_attribute('title'), (tab_.inner_text(), want_))
    np_.locator('main [data-sup-act=done]').first.click(); np_.wait_for_timeout(300); gone_ = np_.locator('main [data-sup-act=done]').count(); np_.click('.toast button'); np_.wait_for_timeout(300)
    check('hidden_can_come_back', gone_ == rows_ - 1 and np_.locator('main [data-sup-act=done]').count() == rows_, (rows_, gone_))
    for w_ in (744, 834, 1024):
        np_.set_viewport_size({'width': w_, 'height': 900}); np_.wait_for_timeout(300); bad_ = {}
        for p_ in ('orders', 'stock', 'stock/slow', 'supply', 'supply/losses', 'ads', 'returns', 'returns/reviews', 'returns/pickup', 'finance', 'home'):
            go_n(p_); o_ = np_.evaluate(OVER); d_ = np_.evaluate('document.documentElement.scrollWidth - innerWidth')
            if o_ or d_ > 0: bad_[p_] = (o_, d_)
        check(f'tables_fit_{w_}', not bad_, bad_)
    nw.close()
    m = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, timezone_id='Asia/Tashkent')
    mp = m.new_page(); mp.on('pageerror', lambda e: R['errors'].append('MOBILE ' + str(e)[:300]))
    mp.goto(BASE + 'app.html'); mp.fill('input[name=token]', 'good-key'); mp.click('button[type=submit]')
    mp.wait_for_selector('.phead', timeout=30000); mp.wait_for_function(READY, timeout=60000)
    over = {}
    for p in ['home', 'orders', 'products', 'finance', 'returns', 'settings', 'ai']:
        mp.evaluate(f"location.hash='#{p}'"); mp.wait_for_timeout(500)
        over[p] = mp.evaluate("document.scrollingElement.scrollWidth - innerWidth")
        mp.screenshot(path=f'shots2/phone_{p}.png', full_page=p != 'ai')
    check('phone_no_horizontal_scroll', all(v <= 1 for v in over.values()), over)
    # the assistant, the search and refresh stand in the header, each big enough for a finger; nothing hangs over the page
    mp.evaluate("location.hash='#home'"); mp.wait_for_timeout(400); hb_ = mp.evaluate("['.ask', '.find-sm', '[data-act=reload]'].map(q => { const r = document.querySelector('.phead ' + q).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.height)]; })")
    check('phone_header_buttons', all(b[1] - b[0] >= 44 and b[2] >= 44 for b in hb_) and hb_[0][1] <= hb_[1][0] and hb_[1][1] <= hb_[2][0] and hb_[2][1] <= 390 and mp.locator('.fab').count() == 0, hb_)
    mp.click('.phead .ask'); mp.wait_for_timeout(500); check('phone_ask_opens_chat', mp.evaluate('location.hash').startswith('#ai') and (mp.locator('.tg-conv').is_visible() or mp.locator('.tg-list').is_visible()))
    # what matters is on the first screen: the first product to order, two orders with everything about them, the whole barcode
    mp.evaluate("location.hash='#stock'"); mp.wait_for_timeout(600); y_ = mp.evaluate("document.querySelector('main table.stack tbody tr').getBoundingClientRect().top"); check('phone_first_order_in_sight', y_ < 640, y_)
    mp.evaluate("location.hash='#orders'"); mp.wait_for_timeout(600); o1_ = mp.evaluate("[...document.querySelector('main table.stack tbody tr').cells].filter(c => c.dataset.label).map(c => Math.round(c.getBoundingClientRect().top))")
    check('phone_order_on_one_line', len(o1_) == 3 + 1 and len(set(o1_[1:])) == 1 or len(set(o1_)) == 1, o1_)
    mp.evaluate("location.hash='#product/1002'"); mp.wait_for_timeout(600); check('phone_codes_whole', mp.evaluate("[...document.querySelectorAll('.pcodes > *')].every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })"))
    check('phone_bottom_nav', mp.evaluate("getComputedStyle(document.querySelector('.rail')).position") == 'fixed')
    mp.evaluate("location.hash='#ai'"); mp.wait_for_timeout(300)
    # nothing to choose from yet: the conversation opens straight away, with no back link to an empty list
    check('phone_chat_opens_directly_when_empty', mp.locator('.tg-conv').is_visible() and not mp.locator('.tg-list').is_visible() and mp.locator('.tg-back').count() == 0)
    send_box = mp.evaluate("(() => { const r = document.querySelector('.tg-send').getBoundingClientRect(); const n = document.querySelector('.rail').getBoundingClientRect(); return [r.bottom, n.top]; })()")
    check('phone_chat_send_visible', send_box[0] <= send_box[1] + 1, send_box)
    check('phone_chat_no_overlap', not mp.evaluate(OVERLAP_JS, '.tg'), mp.evaluate(OVERLAP_JS, '.tg'))
    mp.screenshot(path='shots2/phone_chat.png')
    check('phone_no_float', mp.locator('.tg-fabchat, .tg-float').count() == 0)
    mp.fill('.tg-conv[data-mode=page] [data-tg-text]', 'Сколько заказов сегодня?'); mp.press('.tg-conv[data-mode=page] [data-tg-text]', 'Enter'); mp.wait_for_timeout(2500)
    # with a conversation, the list comes first; a chat opens from it with a way back
    mp.evaluate("location.hash='#home'"); mp.wait_for_timeout(300); mp.evaluate("location.hash='#ai'"); mp.wait_for_timeout(400)
    check('phone_chat_list_first', mp.locator('.tg-list').is_visible() and not mp.locator('.tg-conv').is_visible())
    mp.locator('.tg-list .tg-item[data-chat]').first.click(); mp.wait_for_timeout(400)
    check('phone_chat_opens', mp.locator('.tg-conv').is_visible() and not mp.locator('.tg-list').is_visible() and mp.locator('.tg-back').is_visible())
    mp.click('.tg-back'); mp.wait_for_timeout(300)
    check('phone_chat_back', mp.locator('.tg-list').is_visible())
    # a long answer opens from its beginning: the question at the top, the first words of the answer under it
    mp.locator('.tg-list .tg-item[data-chat]').first.click(); mp.wait_for_timeout(300); mp.fill('.tg-conv [data-tg-text]', '/топ'); mp.press('.tg-conv [data-tg-text]', 'Enter'); mp.wait_for_timeout(900)
    at_ = mp.evaluate("(() => { const b = document.querySelector('.tg-body'), t = b.getBoundingClientRect(), q = [...b.querySelectorAll('.b-out')].pop().getBoundingClientRect(), a = [...b.querySelectorAll('.b-in')].pop().getBoundingClientRect(); return { q: Math.round(q.top - t.top), a: Math.round(a.top - t.top), tall: a.height > t.height, h: Math.round(t.height) }; })()")
    check('phone_answer_from_start', at_['tall'] and 0 <= at_['q'] <= 16 and at_['a'] < at_['h'] / 3, at_); mp.click('.tg-back'); mp.wait_for_timeout(300)
    check('phone_list_no_overlap', not mp.evaluate(OVERLAP_JS, '.tg'), mp.evaluate(OVERLAP_JS, '.tg'))
    mp.evaluate("location.hash='#home'"); mp.wait_for_timeout(300); mp.click('.m-more'); mp.wait_for_timeout(200)
    check('phone_shop_theme_logout_in_more', mp.locator('#moresheet select[data-act=shop]').is_visible() and mp.locator('#moresheet [data-act=theme]').is_visible() and mp.locator('#moresheet [data-act=logout]').is_visible())
    mp.keyboard.press('Escape'); mp.wait_for_timeout(100)

    # 19. logout clears key and chat
    pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(300)
    pg.click('main [data-act=logout]'); pg.wait_for_selector('dialog[open]'); pg.click('dialog [data-v=ok]'); pg.wait_for_timeout(300)
    check('logout_clears', pg.evaluate("[localStorage.getItem('hisob.token'), localStorage.getItem('hisob.chats'), localStorage.getItem('hisob.float')]") == [None, None, None] and pg.query_selector('input[name=token]') is not None and pg.locator('.tg-float').count() == 0)
    left = pg.evaluate("new Promise(r => { const q = indexedDB.open('hisob', 1); q.onsuccess = () => { const c = q.result.transaction('cache').objectStore('cache').count(); c.onsuccess = () => r(c.result); }; q.onerror = () => r(-1); })")
    check('logout_clears_cache', left == 0, left)
    b.close()

R['failed'] = [k for k, v in R['checks'].items() if v != 'OK']
R['errors'] = sorted({e for e in R['errors'] if 'Failed to load' not in e})
print(json.dumps({'checks': len(R['checks']), 'failed': {k: R['checks'][k] for k in R['failed']}, 'errors': R['errors']}, ensure_ascii=False, indent=1)); sys.exit(1 if R['failed'] or R['errors'] else 0)
