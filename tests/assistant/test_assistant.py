# The assistant's numbers: every list a tool gives has a total counted by code, a product means all its variants, a wrong
# number in an answer is caught and rewritten, «точно?» gets the tools' results again. The model is scripted here.
# Needs the cabinet with a mock of Uzum:  PORT=8787 python3 mock2.py &   then   python3 tests/assistant/test_assistant.py
import json, os
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:8787/')
SHOTS = os.environ.get('SHOTS')
ok = bad = 0
def check(name, cond, info=''):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', name, str(info)[:600])

calls = []      # every request to the model
script = []     # functions(body) -> content blocks
def model(route):
    b = json.loads(route.request.post_data); calls.append(b)
    blocks = script.pop(0)(b)
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'content': blocks, 'stop_reason': 'tool_use' if blocks[0]['type'] == 'tool_use' else 'end_turn'}))
use = lambda name, inp: (lambda b: [{'type': 'tool_use', 'id': f'tu{len(calls)}', 'name': name, 'input': inp(b) if callable(inp) else inp}])
say = lambda t: (lambda b: [{'type': 'text', 'text': t(b) if callable(t) else t}])
def result(b):  # the last tool result in the conversation
    return json.loads([c for m in b['messages'] if isinstance(m['content'], list) for c in m['content'] if c['type'] == 'tool_result'][-1]['content'])

with sync_playwright() as p:
    br = p.chromium.launch(); pg = br.new_page(viewport={'width': 1280, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/ai', model)
    pg.goto(BASE + 'app.html'); pg.fill('input[name=token], #token, input[type=password]', 'ring-key'); pg.keyboard.press('Enter')
    pg.wait_for_function("document.querySelector('.kpis') && !document.querySelector('.skel')", timeout=60000); pg.wait_for_timeout(1500)
    v = pg.evaluate("new URL([...document.scripts].find(s => /app\\.js/.test(s.src)).src).search")
    T = lambda name, inp: pg.evaluate(f"([n, i]) => import('/js/tools.js{v}').then(t => {{ const c = {{ tables: [], widgets: [], actions: [], used: [] }}; return t.runTool(n, i, c).then(r => ({{ ...r, __w: c.widgets, __t: c.tables }})); }})", [name, inp])
    truth = lambda key: pg.evaluate(f"""async key => {{ const A = await import('/js/app.js{v}'), C = await import('/js/calc.js{v}'), [f, t] = C.rangeOf({{ key }}), m = C.perSku(A.S.fin, f, t);
      const by = {{}}, all = {{ units: 0, revenue: 0, profit: 0, returns: 0 }}; for (const r of m.values()) {{ const id = r.sku ? String(r.sku.productId) : 'x'; const o = by[id] = by[id] || {{ units: 0, revenue: 0, profit: 0, returns: 0, skus: {{}} }}; for (const k of Object.keys(all)) {{ o[k] += r[k]; all[k] += r[k]; }} if (r.sku) o.skus[r.sku.variant] = r.units; }}
      // what the buyers got, straight from Uzum's rows: sold and kept, or taken and given back
      all.issued = 0; for (const o of Object.values(by)) o.issued = 0;
      for (const x of A.S.fin) {{ const d = C.toMs(x.date ?? x.dateIssued); if (d === null || d < f || d >= t) continue; const n = x.status === 'CANCELED' ? (x.dateIssued ? x.amountReturns || 0 : 0) : (x.amount || 0) - (x.cancelled || 0), o = by[x._sku ? String(x._sku.productId) : 'x']; all.issued += n; if (o) o.issued += n; }}
      return {{ by, all }}; }}""", key)
    near = lambda a, b: abs(a - b) <= 1

    # 1. totals of the tools
    all5_ = ['1061', '1062', '1063', '1064', '1065']
    for key in ('d7', 'd30', 'last', 'd90'):
        E = truth(key); ring = E['by'].get('106', {'units': 0, 'issued': 0, 'returns': 0, 'revenue': 0, 'profit': 0})
        r = T('product_stats', {'sku_ids': ['1061', '1062'], 'period': key}); w = r['итоги_по_товарам_все_варианты'][0]
        check(f'whole_product_{key}', w['продано_шт'] == ring['units'] and near(w['выручка'], ring['revenue']) and near(w['прибыль_товара'], ring['profit']) and w['возвраты_шт'] == ring['returns'] and w['всего_вариантов'] == 5, (w, ring))
        check(f'other_variants_{key}', sum(x['за_период']['продано_шт'] for x in r['товары']) + sum(x['продано_шт'] for x in w.get('другие_варианты_товара', [])) == ring['units'], w)
        G = {}
        for name, n in ring['skus'].items():
            for part in name.split(', '): G[part] = G.get(part, 0) + n
        F = {x['признак']: x['продано_шт'] for g in w.get('по_цвету_и_размеру', []) for x in g['строки']}
        lead = [(g['больше_всего_продано'], [x['продано_шт'] for x in g['строки']]) for g in w['по_цвету_и_размеру']]
        check(f'leaders_{key}', len(lead) == 2 and all(n == 'поровну' and l[0] == l[1] or F[n] == max(l) and l[0] > l[1] for n, l in lead), lead)
        check(f'colour_and_size_{key}', all(F[k] == G[k] for k in F) and {'Matt Black', 'Gold', '17', '18'} <= set(F), (F, G))
        o = [(x.split('. ', 1)[1].rsplit(' — ', 1)) for x in w['варианты_по_продажам_от_большего']]
        check(f'order_{key}', [int(n) for _, n in o] == sorted([n for n in ring['skus'].values() if n], reverse=True) and all(ring['skus'][v1] == int(n) for v1, n in o), o)
        check(f'average_price_{key}', near(w['средняя_цена_продажи'], ring['revenue'] / ring['units']) and w['вариантов_в_плюсе'] + w['вариантов_в_минусе'] <= w['вариантов_с_продажами'] and w['средняя_цена_продажи'] == round(w['выручка'] / w['продано_шт']), w)
        check(f'issued_{key}', w['выдано_шт'] == ring['issued'], w)
        t = T('top_products', {'period': key, 'limit': 3})
        check(f'top_shop_total_{key}', t['итого_по_магазину']['продано_шт'] == E['all']['units'] and near(t['итого_по_магазину']['выручка'], E['all']['revenue']) and t['итого_по_показанным']['продано_шт'] == sum(x['продано_шт'] for x in t['товары']), t)
        g = T('top_products', {'period': key, 'group': 'product', 'sort_by': 'units', 'show': True}); gr = next(x for x in g['товары'] if 'Matt' in x['товар'])
        check(f'top_by_product_{key}', gr['продано_шт'] == ring['units'] and g['итого_по_магазину']['продано_шт'] == E['all']['units'] and len(g['__t']) == 1 and not g['__w'], gr)
        d = T('sales_by_day', {'period': key, 'sku_id': '1061', 'whole_product': True, 'show': True})
        check(f'by_day_whole_{key}', d['итого']['продано_шт'] == ring['units'] and near(d['итого']['прибыль_товара'], ring['profit']) and d['__w'][0]['state'].get('whole'), d['итого'])
        d1 = T('sales_by_day', {'period': key, 'sku_id': '1061'})
        check(f'by_day_variant_{key}', d1['итого']['продано_шт'] == ring['skus'].get('Matt Black, 16', 0) and 'один вариант из 5' in d1['примечание'], d1['итого'])
    # what the first comparison of two models showed: «0 возвратов» in the summary, no answer to «а если цена…», advice on a past month
    for key in ('d30', 'last'):
        E = truth(key); q = T('sales_summary', {'period': key})['итоги']
        check(f'summary_returns_{key}', q['возвраты_шт'] == E['all']['returns'] and q['выдано_шт'] == E['all']['issued'] and q['продано_шт'] == E['all']['units'], q)
    w = T('product_stats', {'sku_ids': ['1061', '1062'], 'period': 'd30', 'at_price': 70000})
    for x in w['товары']:
        c, one = x['при_цене'], x['одна_продажа_по_30_дням']
        check(f"what_if_{x['sku_id']}", near(c['прибыль_с_продажи'], 70000 - one['комиссия'] / one['цена'] * 70000 - one['закупка'] - one['логистика']) and c['разница_с_продажи'] in range(c['прибыль_с_продажи'] - one['прибыль'] - 1, c['прибыль_с_продажи'] - one['прибыль'] + 2), (c, one))
    check('what_if_no_button', w['при_цене_все_варианты']['прибыль_с_продажи_от'] <= w['при_цене_все_варианты']['прибыль_с_продажи_до'] and not w['__w'], w['при_цене_все_варианты'])
    d = T('product_stats', {'sku_ids': all5_, 'period': 'd30', 'discount_pct': 20}); dd = d['при_цене_все_варианты']['если_продать_столько_же_как_за_30_дней']; R30 = truth('d30')['by']['106']
    check('discount_each_from_its_price', all(x['при_цене']['цена'] == round(x['при_цене']['сейчас_цена'] * 0.8) for x in d['товары']) and dd['продано_шт'] == R30['units'], d['при_цене_все_варианты'])
    check('discount_same_sales', abs(dd['разница'] - sum(x['при_цене']['разница_с_продажи'] * x['продано_за_30_дней_шт'] for x in d['товары'])) <= 200 and dd['разница'] < 0, dd)
    so = d['итоги_по_товарам_все_варианты'][0]['если_продать_весь_остаток']
    check('sell_out_adds_up', so['остаток_шт'] == sum(x['остаток_шт'] for x in d['товары']) and abs(so['прибыль'] - sum(x['остаток_шт'] * x['одна_продажа_по_30_дням']['прибыль'] for x in d['товары'])) <= 100 and so['прибыль'] < so['выплата_uzum'] < so['выручка'], so)
    ad = T('product_stats', {'sku_ids': ['1002'], 'period': 'd30', 'at_price': 250000})['товары'][0]['при_цене']; bst = ad['если_продажа_с_бустом']
    check('what_if_with_ads', near(bst['прибыль_с_продажи'], ad['прибыль_с_продажи'] - bst['списание']) and abs(bst['списание'] - 250000 * bst['средняя_ставка_проц'] / 100) <= 150, ad)
    check('past_period_marked', 'период_уже_закончился' in T('ads_report', {'period': 'last'}) and 'период_уже_закончился' not in T('ads_report', {'period': 'd30'}) and 'период_уже_закончился' not in T('sales_summary', {'period': 'yesterday'}), '')
    for tool, inp, rows in (('period_change', {'period': 'last'}, 'товары_больше_всего_повлияли'), ('ads_report', {'period': 'last'}, 'товары'), ('product_stats', {'sku_ids': all5_, 'period': 'last'}, 'итоги_по_товарам_все_варианты')):
        o = T(tool, inp); n = [x.get('сейчас_за_30_дней') for x in o[rows]]
        check(f'past_with_now_{tool}', any(n) and all(x is None or x['вывод'] for x in n), n)
        check(f'present_without_now_{tool}', not any('сейчас_за_30_дней' in x for x in T(tool, {**inp, 'period': 'd30'})[rows]), '')
    nw = T('product_stats', {'sku_ids': all5_, 'period': 'last'})['итоги_по_товарам_все_варианты'][0]['сейчас_за_30_дней']; r3 = truth('d30')['by']['106']
    check('now_is_true', nw['продано_шт'] == r3['units'] and near(nw['средняя_цена_продажи'], r3['revenue'] / r3['units']) and near(nw['прибыль_с_одной_продажи'], r3['profit'] / r3['units']), (nw, r3))
    pl = T('stock', {'max_days': 30})['запас_и_заказ']; check('frozen_counted', pl['неликвид_позиций'] >= len([x for x in pl['неликвид'] if isinstance(x, dict)]) and pl['неликвид_совсем_без_продаж_30_дней']['позиций'] <= pl['неликвид_позиций'], pl)
    f = T('find_products', {'query': 'кольцо matt', 'limit': 2})
    check('find_says_how_many', f['найдено'] == 5 and f['показано'] == 2 and len(f['товары']) == 2, f)
    check('find_whole_product', f['товары_целиком_за_30_дней'][0]['продано_шт'] == truth('d30')['by']['106']['units'] and len(f['товары_целиком_за_30_дней'][0]['sku_ids']) == 5, f)
    ids = pg.evaluate(f"import('/js/app.js{v}').then(A => A.S.skus.map(s => String(s.skuId)))")
    many = T('product_stats', {'sku_ids': ids[:40], 'period': 'd30'})
    check('many_variants_kept', len(many['товары']) == min(40, len(ids)) and many['итого_по_запрошенным_sku']['продано_шт'] == sum(x['за_период']['продано_шт'] for x in many['товары']), len(many['товары']))
    rr = T('returns_report', {'period': 'd30', 'sku_id': '1062'})
    check('returns_issued', all(x['выдано_шт'] == x['продано_шт'] + x['возвраты_шт'] for x in rr['варианты']) and rr['итого_по_товару']['возвраты_шт'] == sum(x['возвраты_шт'] for x in rr['варианты']), rr['итого_по_товару'])
    ex = T('expenses', {'period': 'd30'}); check('expenses_sources_add_up', near(sum(x['сумма'] for x in ex['по_источникам']), ex['всего_расходов']) or abs(sum(x['сумма'] for x in ex['по_источникам']) - ex['всего_расходов']) <= len(ex['по_источникам']), ex)
    st = T('stock', {'max_days': 120}); check('stock_totals', st['итого']['вариантов_заканчивается'] >= len(st['товары']) and (st['итого'].get('показано') or st['итого']['заказать_шт'] == sum(x['заказать_шт'] for x in st['товары'])), st['итого'])
    long = pg.evaluate(f"import('/js/tools.js{v}').then(t => t.fit({{ итого: 5000, строки: Array.from({{ length: 400 }}, (_, i) => ({{ n: i, t: 'x'.repeat(80) }})) }}, 6000))")
    L = json.loads(long); check('long_result_stays_json', len(long) <= 6000 and L['итого'] == 5000 and L['строки'][0]['n'] == 0 and L['строки'][-1].endswith('итоги посчитаны по всем') and int(L['строки'][-1].split(': ')[1].split(';')[0]) == 400 - (len(L['строки']) - 1), L['строки'][-1])

    # 2. the answer is checked: one variant lost from the sum
    pg.goto(BASE + 'app.html#ai'); pg.wait_for_selector('.tg-conv [data-tg-text]')
    def ask(q, steps):
        script[:] = steps; n = len(calls); pg.fill('.tg-conv [data-tg-text]', q); pg.keyboard.press('Enter')
        pg.wait_for_function("() => { const c = JSON.parse(localStorage.getItem('hisob.chats')); const m = c.chats.find(x => x.id === c.cur).msgs; return m.length && m[m.length - 1].role === 'bot' && !document.querySelector('.typing-b'); }", timeout=20000)
        pg.wait_for_timeout(200)
        m = pg.evaluate("(() => { const c = JSON.parse(localStorage.getItem('hisob.chats')); return c.chats.find(x => x.id === c.cur).msgs.at(-1); })()")
        return m, calls[n:]
    ring = truth('d90')['by']['106']; total, lost = ring['units'], ring['units'] - ring['skus']['Gold, 18']
    all5 = ['1061', '1062', '1063', '1064', '1065']
    known = {total, ring['returns']} | set(ring['skus'].values())
    m, c = ask('Сколько колец Matt продано за 90 дней?', [use('product_stats', {'sku_ids': all5, 'period': 'd90', 'show': True}), say(f'За 90 дней продано {lost} шт.'),
        say(lambda b: f"За 90 дней продано {result(b)['итоги_по_товарам_все_варианты'][0]['продано_шт']} шт по 5 вариантам.")])
    check('wrong_sum_sent_back', len(c) == 3 and 'Автоматическая проверка' in c[2]['messages'][-1]['content'] and f'{lost} шт' in c[2]['messages'][-1]['content'], (lost, total, known, len(c)))
    check('answer_is_right', f'{total} шт' in m['text'] and str(lost) not in m['text'] and m['check']['ok'], m)
    check('question_not_replaced', pg.locator('.tg-conv .b-out').count() == 1 and 'Автоматическая' not in pg.inner_text('.tg-conv'), '')
    check('checked_line', 'Числа есть в данных Uzum' in pg.locator('.tg-conv .b-in').last.inner_text())
    check('card_has_all_variants', pg.locator('.tg-conv .w .w-rank').count() == 5 and f'{total} шт' in pg.locator('.tg-conv .w .w-tiles').inner_text().replace('\xa0', ' '), pg.locator('.tg-conv .w').inner_text())
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=SHOTS + '/checked.png')

    # 3. «точно?» — the results of the last answer are in the conversation, counted again
    m, c = ask('точно? пересчитай', [say(lambda b: f"Проверил по данным Uzum: {result(b)['итоги_по_товарам_все_варианты'][0]['продано_шт']} шт.")])
    b = c[0]['messages']; kinds = [(x['role'], x['content'] if isinstance(x['content'], str) else x['content'][0]['type']) for x in b]
    check('history_has_results', kinds[1] == ('assistant', 'tool_use') and kinds[2] == ('user', 'tool_result') and result(c[0])['итоги_по_товарам_все_варианты'][0]['продано_шт'] == total, kinds)
    check('doubt_keeps_number', f'{total} шт' in m['text'] and m['check']['ok'] and len(c) == 1, m)
    check('roles_alternate', all(b[i]['role'] != b[i + 1]['role'] for i in range(len(b) - 1)) and b[-1] == {'role': 'user', 'content': 'точно? пересчитай'}, kinds)
    # 4. the model insists: the seller sees which number is not in the data
    m, c = ask('А всего с отменами?', [say('Всего 77 713 шт.'), say('Всего 77 713 шт, точно.')])
    check('sums_do_not_break', '77\xa0713\xa0шт' in pg.locator('.tg-conv .b-in').last.inner_text() or '77\u202f713' in pg.locator('.tg-conv .b-in').last.inner_text(), pg.locator('.tg-conv .b-in').last.inner_text())
    check('insisting_is_flagged', not m['check']['ok'] and m['check']['bad'] == ['77 713 шт'] and 'Нет в данных Uzum: 77 713 шт' in pg.locator('.tg-conv .b-in').last.inner_text(), m)
    if SHOTS: pg.screenshot(path=SHOTS + '/flagged.png')
    # the menu of the chat opens at its button and stays whole on the screen
    pg.click('.tg-head [data-tg=chatmenu]'); pg.wait_for_timeout(400)
    r = pg.evaluate("(() => { const m = document.querySelector('.tg-ctx').getBoundingClientRect(), b = document.querySelector('.tg-head [data-tg=chatmenu]').getBoundingClientRect(); return [m.left, m.top, m.right, m.bottom, b.right, innerWidth, innerHeight]; })()")
    check('menu_on_the_screen', r[0] >= 8 and r[1] >= 8 and r[2] <= r[5] - 8 + 0.5 and r[3] <= r[6] - 8 and abs(r[2] - min(r[4], r[5] - 8)) < 1.5, r)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(250); check('menu_closes', pg.locator('.tg-ctx').count() == 0)
    # 5. after a ready card the follow-up has its numbers too
    pg.click('.tg-list .tg-new'); pg.wait_for_timeout(300)
    m, _ = ask('/топ', []); m, c = ask('а сколько всего продано?', [say(lambda b: f"За 30 дней продано {result(b)['итого_по_магазину']['продано_шт']} шт.")])
    check('card_followup', f"{truth('d30')['all']['units']} шт" in m['text'] and m['check']['ok'] and len(c) == 1, m)
    # 6. an answer that ran out of room is written again, whole; an inner number of a variant is not shown
    def cut_off(route):
        calls.append(json.loads(route.request.post_data)); n = len([1 for x in calls if 'оборвался' in str(x['messages'][-1]['content'])])
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'content': [{'type': 'text', 'text': 'Коротко: кольцо (1061) продаётся (56 шт).\n\n[контекст ответа: товар «Кольцо», все варианты; период d90]' if n else 'Главная причина в том, что'}], 'stop_reason': 'end_turn' if n else 'max_tokens'}))
    pg.unroute('**/ai'); pg.route('**/ai', cut_off)
    m, c = ask('почему так?', [])
    check('cut_answer_rewritten', len(c) >= 2 and 'Коротко' in m['text'] and '…' not in m['text'] and '1061' not in m['text'] and '[' not in m['text'], m)
    sz = len(json.dumps(calls[-1]['tools'], ensure_ascii=False)); check('tools_fit_proxy', sz < 20000 and all(len(t['description']) <= 1200 for t in calls[-1]['tools']), sz)
    check('no_model_asked_by_page', all('tier' not in x and 'model' not in x and x.get('effort') in ('low', 'medium', 'high') for x in calls), [list(x) for x in calls][:2])
    check('system_fits_proxy', all(len(x['system']) <= 40000 for x in calls), [len(x['system']) for x in calls])
    check('no_page_errors', not errs, errs)
    br.close()
print(f'{ok} OK, {bad} FAIL'); raise SystemExit(1 if bad else 0)
