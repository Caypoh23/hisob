# Test-only stand-in for the Uzum Seller API, shaped exactly like the official Swagger (checked 4 Dec 2026):
# finance rows have no skuId and dates in ms; orders have ISO dates; expenses have status/type; shopIds is
# comma-separated; Uzum answers 429 now and then. The shops, the goods and every number here are invented.
# Serves the app from this repository:  PORT=8787 python3 tests/cabinet/mock.py
import json, os, random, re, time, threading
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.environ.get('HISOB_APP', os.path.dirname(os.path.dirname(HERE)))
OUT = os.path.join(HERE, '.out')
TZ = timezone(timedelta(hours=5))
random.seed(11)
now = int(time.time() * 1000)
def iso(ms):  # Uzum-style local ISO without offset
    return datetime.fromtimestamp(ms / 1000, TZ).strftime('%Y-%m-%dT%H:%M:%S')

# shop 7: 5 products, one with two variants; shop 8: 130 single-SKU products (pagination)
SKUS7 = [  # productId, skuId, title, skuTitle, code, price, purchase, commission%, stock, avg/day
    (101, 1001, 'Чехол MagSafe iPhone 15', 'Прозрачный', 'MS-15-CL', 89000, 41000, 20, 41, 6.0),
    (101, 1011, 'Чехол MagSafe iPhone 15', 'Чёрный', 'MS-15-BK', 89000, 41000, 20, 12, 5.0),
    (102, 1002, 'Пауэрбанк 10 000 мА·ч', 'Белый', 'PB-10', 199000, 112000, 20, 41, 5.8),
    (103, 1003, 'Зарядка 20W USB-C', '', 'CH-20', 129000, 64000, 20, 88, 8.0),
    (104, 1004, 'Кабель USB-C, 2 м', '', '', 49000, 20000, 20, 232, 12.9),
    (105, 1005, 'Наушники TWS Air', 'Белые', 'TWS-A', 249000, None, 25, 47, 1.9),
]
# Public reviews (uzum.uz), the shape the Hisob proxy returns: product 101 has 230 reviews (size complaints), 105 has 40
# (quality complaints, mostly unanswered), 102 has 3; the rest have none.
def _reviews(pid, n, bad_share, bad_texts, good_texts):
    rnd = random.Random(pid); out = []
    for i in range(n):
        bad = rnd.random() < bad_share
        out.append({'id': pid * 1000 + i, 'date': now - int(rnd.random() * 200) * 86400000 - i * 1000, 'rating': rnd.choice([1, 2, 3]) if bad else rnd.choice([4, 5, 5, 5]),
                    'pros': '' if bad else 'Красивый, стоит своих денег', 'cons': rnd.choice(bad_texts) if bad else '', 'text': rnd.choice(bad_texts if bad else good_texts),
                    'photos': rnd.choice([0, 0, 1]), 'edited': False, 'reply': {'text': 'Спасибо!', 'date': now} if (not bad or rnd.random() < 0.3) else None})
    return out
REVIEWS = {101: _reviews(101, 230, 0.12, ['Маленький размер, не подошёл', 'Размер меньше заявленного', 'Kichik ekan, olcham mos kelmadi'], ['Отличный чехол, качество хорошее', 'Zo‘r, tavsiya qilaman']),
           105: _reviews(105, 40, 0.45, ['Качество ужасное, сломались через неделю', 'Звук плохой, брак', 'Sifati yomon'], ['Хороший звук за свою цену']),
           102: _reviews(102, 3, 0.0, [''], ['Держит заряд отлично'])}
REV_RATING = {pid: round(sum(r['rating'] for r in l) / len(l), 1) for pid, l in REVIEWS.items()}
# Return invoices from Uzum's warehouse (the shape of GET /v1/return): all shops of the seller, items of several shops mixed.
STOCK = {'id': 3, 'title': 'Sergeli', 'address': 'Toshkent, Sergeli tumani'}
def _wh(i, status, typ, items, paid=None, slot=None, created=10):
    return {'id': 600 + i, 'dateCreated': now - created * 86400000, 'status': status, 'type': typ, 'stock': STOCK, 'shopId': 7,
            'timeSlotReservation': {'timeFrom': slot, 'timeTo': slot + 3600000, 'status': 'RESERVED'} if slot else None, 'paidStorage': paid,
            'completedDate': now - (created - 3) * 86400000 if status == 'COMPLETED' else None, 'canceledDate': None,
            'returnItems': [{'id': 9000 + i * 10 + k, 'skuId': sid, 'amount': n, 'skuTitle': str(sid), 'productTitle': 'x', 'purchasePrice': None} for k, (sid, n) in enumerate(items)]}
WH_RETURNS = [_wh(1, 'ASSEMBLED', 'FBS', [(1011, 2), (3005, 1), (999999, 4)], {'startDate': now + 2 * 86400000, 'endDate': None, 'status': 'PENDING'}, now + 86400000, 3),
              _wh(2, 'ASSEMBLED', 'DEFECTED', [(1002, 1)], {'startDate': now - 3 * 86400000, 'endDate': None, 'status': 'ACTIVE'}, now + 86400000, 9),
              _wh(3, 'COMPLETED', 'DEFECTED', [(1005, 1)], {'startDate': 0, 'endDate': 0, 'status': 'COMPLETED'}, None, 20),
              _wh(4, 'COMPLETED', 'RETURN', [(888888, 5)], None, None, 30)]
def cards_of(skus, shop):
    by = {}
    for pid, sid, t, v, code, pr, pu, c, st, avg in skus:
        by.setdefault(pid, {'productId': pid, 'title': t, 'commission': c, 'previewImg': '', 'rating': REV_RATING.get(pid), 'feedbackQuantity': len(REVIEWS.get(pid, [])), 'skuList': []})['skuList'].append(
            {'skuId': sid, 'skuTitle': v or t, 'skuFullTitle': (t + ' ' + v).strip(), 'productTitle': t, 'sellerItemCode': code or None, 'article': code or None,
             'barcode': int('478' + str(sid)), 'price': {1004: 99000}.get(sid, pr), 'hasActiveDiscount': sid == 1004, 'purchasePrice': None if shop == 7 else pu, 'commission': c, 'quantityActive': st, 'quantityFbs': 0, 'quantitySold': 400,
             'quantityReturned': 9, 'quantityDefected': 2 if sid == 1005 else 0, 'quantityMissing': 1 if sid == 1001 else 0, 'avgdsales': avg, 'previewImage': '', 'archived': False})
    return list(by.values())
SKUS8 = [(2000 + i, 3000 + i, f'Товар для дома №{i}', '', f'HG-{i}', 30000 + i * 100, 15000, 15, 10 + i % 7, 0.5) for i in range(130)]
CARDS = {7: cards_of(SKUS7, 7), 8: cards_of(SKUS8, 8)}

FIN = {7: [], 8: []}
oid = 5000
causes = ['Передумал', 'Брак', 'Не подошёл', 'Не соответствует описанию']
for d in range(120):
    day = now - d * 86400000
    for pid, sid, t, v, code, pr, pu, c, st, avg in SKUS7:
        n = max(0, int(random.gauss(avg, avg * 0.4)))
        for _ in range(n // 2 + (1 if n % 2 else 0)):
            q = random.choice([1, 1, 1, 2]); oid += 1
            ret = 1 if random.random() < (0.11 if sid == 1005 else 0.025) else 0
            status = random.choices(['TO_WITHDRAW', 'PROCESSING', 'CANCELED', 'PARTIALLY_CANCELLED'], [80, 12, 5, 3])[0]
            canc = 1 if status == 'PARTIALLY_CANCELLED' and q == 2 else 0
            if status == 'PARTIALLY_CANCELLED' and q == 1: status = 'TO_WITHDRAW'
            net = q - canc
            comm = int(pr * net * c / 100); logi = {1001: 6000, 1011: 6000, 1002: 12000, 1003: 8000, 1004: 4000, 1005: 12000}[sid] * net
            row = {'id': oid * 10, 'orderId': oid, 'productId': pid, 'productTitle': t, 'skuTitle': (t + ' ' + v).strip() if v else t, 'skuCharValue': v or None, 'skuCharTitle': 'Цвет' if v else None,
                   'sellerSkuCode': code or None, 'shopId': 7, 'date': day - random.randint(0, 80000000), 'dateIssued': None, 'status': status, 'sellPrice': pr, 'amount': q,
                   'amountReturns': ret, 'cancelled': canc, 'commission': comm, 'logisticDeliveryFee': logi, 'sellerProfit': pr * net - comm - logi - ret * pr, 'withdrawnProfit': 0,
                   'purchasePrice': pu, 'returnCause': random.choice(causes) if ret else None,
                   'productImage': {'photo': {k: {'high': f'https://images.uzum.uz/p{pid}/t_product_{k}_high.jpg', 'low': f'https://images.uzum.uz/p{pid}/t_product_{k}_low.jpg'} for k in ('80', '120', '240', '480', '540', '720', '800')}}}
            if status == 'CANCELED':  # real Uzum shape: nothing sold, the units sit in amountReturns
                issued = random.random() < 0.5
                row.update({'amount': 0, 'amountReturns': q, 'commission': 0, 'logisticDeliveryFee': 0, 'sellerProfit': 0, 'dateIssued': row['date'] + 86400000 if issued else None,
                            'returnCause': random.choice(causes) if issued else 'Отменён до получения'})
            FIN[7].append(row)
for d in range(20):
    for pid, sid, t, v, code, pr, pu, c, st, avg in SKUS8[:40]:
        if random.random() < 0.3:
            oid += 1
            FIN[8].append({'id': oid * 10, 'orderId': oid, 'productId': pid, 'productTitle': t, 'skuTitle': t, 'sellerSkuCode': code, 'shopId': 8, 'date': now - d * 86400000 - 3600000,
                           'status': 'TO_WITHDRAW', 'sellPrice': pr, 'amount': 1, 'amountReturns': 0, 'cancelled': 0, 'commission': int(pr * .15), 'logisticDeliveryFee': 5000,
                           'sellerProfit': pr - int(pr * .15) - 5000, 'purchasePrice': pu, 'returnCause': None})

def order(i, shop, status, created_ago_min, items, accept_in_min=None, deliver_in_h=None):
    o = {'id': i, 'status': status, 'shopId': shop, 'scheme': 'FBS', 'dateCreated': iso(now - created_ago_min * 60000), 'price': sum(x['sellerPrice'] * x['amount'] for x in items), 'orderItems': items,
         'deliveryInfo': {'customerFullname': 'Иван Покупатель', 'customerPhone': '+998901234567'}}
    if accept_in_min is not None: o['acceptUntil'] = iso(now + accept_in_min * 60000)
    if deliver_in_h is not None: o['deliverUntil'] = iso(now + deliver_in_h * 3600000)
    return o
it = lambda pid, title, v, code, price, n=1: {'productId': pid, 'productTitle': title, 'skuTitle': (title + ' ' + v).strip(), 'skuCharValue': v or None, 'sellerSkuCode': code, 'sellerPrice': price, 'amount': n}
ORD = {
    'CREATED': [order(31882047, 7, 'CREATED', 60, [it(101, 'Чехол MagSafe iPhone 15', 'Чёрный', 'MS-15-BK', 89000)], accept_in_min=38),
                order(31882113, 7, 'CREATED', 30, [it(104, 'Кабель USB-C, 2 м', '', None, 49000, 2)], accept_in_min=132),
                order(31882099, 7, 'CREATED', 300, [it(105, 'Наушники TWS Air', 'Белые', 'TWS-A', 249000)], accept_in_min=-5)],
    'PACKING': [order(31880001, 7, 'PACKING', 900, [it(102, 'Пауэрбанк 10 000 мА·ч', 'Белый', 'PB-10', 199000)], deliver_in_h=2)],
    'COMPLETED': [order(31870000 + k, 7, 'COMPLETED', 60 * 24 * k, [it(103, 'Зарядка 20W USB-C', '', 'CH-20', 129000)]) for k in range(1, 8)],
}
PAYS = {7: [{'id': 1, 'dateService': iso(now - 5 * 86400000), 'dateCreated': iso(now - 5 * 86400000), 'name': 'Платное хранение', 'source': 'STORAGE', 'paymentPrice': 1450000, 'amount': 3, 'status': 'CONFIRMED', 'type': 'OUTCOME'},
            {'id': 2, 'dateService': iso(now - 35 * 86400000), 'name': 'Платное хранение', 'source': 'STORAGE', 'paymentPrice': 1320000, 'amount': 2, 'status': 'CONFIRMED', 'type': 'OUTCOME'},
            {'id': 3, 'dateService': iso(now - 3 * 86400000), 'name': 'Штраф за опоздание', 'source': 'FINE', 'paymentPrice': 500000, 'amount': 1, 'status': 'CANCELED', 'type': 'OUTCOME'},
            {'id': 4, 'dateService': iso(now - 2 * 86400000), 'name': 'Возврат за хранение', 'source': 'STORAGE', 'paymentPrice': 200000, 'amount': 1, 'status': 'CONFIRMED', 'type': 'INCOME'},
            {'id': 5, 'dateService': iso(now - 2 * 86400000), 'name': 'Услуга', 'source': 'OTHER', 'paymentPrice': 90000, 'amount': 1, 'status': 'REFUNDED', 'type': 'OUTCOME'}], 8: []}
# Uzum also lists each order's logistics fee among expenses (already inside sellerProfit for a sale)
for r in FIN[7]:
    if r['date'] > now - 40 * 86400000 and r['status'] != 'CANCELED' and r['logisticDeliveryFee']:
        PAYS[7].append({'id': 10_000 + len(PAYS[7]), 'dateService': iso(r['date'] + 86400000) if r['date'] + 86400000 < now else iso(r['date']), 'name': f"Buyurtma № {r['orderId']} uchun logistika xizmatlari uchun to'lov.",
                        'source': 'Логистика', 'code': 'logistics-volume', 'externalId': str(r['id']), 'paymentPrice': r['logisticDeliveryFee'], 'amount': 1, 'status': 'CONFIRMED', 'type': 'OUTCOME', 'shopId': 7})
ret_row = next(r for r in FIN[7] if r['status'] == 'CANCELED' and r['dateIssued'] and r['date'] > now - 10 * 86400000)
PAYS[7].append({'id': 99001, 'dateService': iso(ret_row['date']), 'name': f"Buyurtma № {ret_row['orderId']} uchun logistika xizmatlari uchun to'lov.", 'source': 'Логистика', 'code': 'logistics-volume', 'externalId': str(ret_row['id']), 'paymentPrice': 12000, 'amount': 1, 'status': 'CONFIRMED', 'type': 'OUTCOME', 'shopId': 7})
PAYS[7].append({'id': 99002, 'dateService': iso(ret_row['date']), 'name': 'Возврат логистики', 'source': 'Логистика', 'code': 'return-logistics-volume', 'externalId': str(ret_row['id']), 'paymentPrice': 5000, 'amount': 1, 'status': 'CONFIRMED', 'type': 'INCOME', 'shopId': 7})

# ---- «Реклама» and the assistant's eval (test-only). Two more keys on top of good-key; nothing above changes:
# ads-key  = good-key + «Буст заказов» payments in expenses, the shape Uzum gave on 4 Dec 2026 (source «Маркетинг», code
#            У000120, externalId AD#<finance row id>-<product>-<date> (as on a live key), Uzbek text with the bid % and the day of the show), several
#            bids, a power bank whose sales go into the red with a 20% bid, a refund, a Russian text, odd rows;
# ring-key = ads-key + jewellery: a ring in sizes and colours (size 17 comes back, gold loses its colour), an Uzbek-named
#            chain with cancellations before pick-up, their reviews and Буст payments.
R2 = random.Random(2026)
DAYMS = 86400000
ymd_ = lambda ms: datetime.fromtimestamp(ms / 1000, TZ).strftime('%Y-%m-%d')
def _units(r): return max(1, (r['amount'] - (r.get('cancelled') or 0)) if r['status'] != 'CANCELED' else r['amountReturns'])
def ad_pay(i, r, pct, lang='uz', ext=True, typ='OUTCOME', status='CONFIRMED', shown_back=5):
    ds = min(now - 3600000, r['date'] + R2.randint(2, 4) * DAYMS)
    charge = int(r['sellPrice'] * _units(r) * pct / 100)
    shown = ymd_(r['date'] - shown_back * DAYMS)
    if lang == 'uz':
        name = f"Buyurtmalarni ko‘paytirish to‘lovi, tovar IDsi — {r['productId']}. Xaridor tovarni olganida {charge} so‘m yechib oldik, sana — {ymd_(ds)}. Sotuvdan foiz — {pct}%. Namoyish — {shown}"
    else:  # the Russian text Uzum may switch to: no externalId, the order and product only in the words
        name = f"Оплата «Буст заказов» за заказ № {r['orderId']}, ID товара — {r['productId']}. Списали {charge} сум, когда покупатель получил товар. Процент от продажи — {pct}%. Показ — {shown}"
    return {'id': 700000 + i, 'source': 'Маркетинг', 'code': 'У000120', 'type': typ, 'status': status, 'paymentPrice': charge, 'shopId': 7,
            'externalId': f"AD#{r.get('id', r['orderId'])}-{r['productId']}-{ymd_(ds)}" if ext else None, 'name': name, 'dateService': ds, 'dateCreated': ds + 3600000, 'amount': 1}
BID = {101: 12, 102: 20, 104: 16, 105: 8}  # % of the sale; 102 (power bank): 35 200 profit before ads, 39 800 ad → −4 600
ADS7 = []
for r in FIN[7]:
    if r['date'] < now - 85 * DAYMS or r['date'] > now - 2 * DAYMS or r['productId'] not in BID: continue
    if r['status'] == 'CANCELED' and not r['dateIssued']: continue  # cancelled before pick-up: no charge
    if R2.random() < 0.45: ADS7.append(ad_pay(len(ADS7), r, BID[r['productId']]))
ret_ad = next(r for r in FIN[7] if r['status'] == 'CANCELED' and r['dateIssued'] and r['productId'] == 101 and r['date'] > now - 60 * DAYMS)
ADS7.append(ad_pay(len(ADS7), ret_ad, 12))  # a returned order was charged…
ADS7.append({**ADS7[-1], 'id': 700000 + len(ADS7), 'type': 'INCOME', 'name': 'Buyurtmalarni ko‘paytirish to‘lovi qaytarildi, tovar IDsi — 101'})  # …and refunded
ru_r = next(r for r in FIN[7] if r['status'] != 'CANCELED' and r['productId'] == 103 and now - 40 * DAYMS < r['date'] < now - 5 * DAYMS)
ADS7.append(ad_pay(len(ADS7), ru_r, 8, lang='ru', ext=False))
old_r = {'orderId': 4123, 'productId': 104, 'sellPrice': 49000, 'amount': 1, 'cancelled': 0, 'amountReturns': 0, 'status': 'TO_WITHDRAW', 'date': now - 20 * DAYMS}
ADS7.append(ad_pay(len(ADS7), old_r, 16))  # an order older than the loaded sales: profit estimated from today's economics
ADS7.append(ad_pay(len(ADS7), {**old_r, 'orderId': 4124, 'productId': 999001}, 10))  # a product of another key: kept, named by its ID
ADS7.append({**ad_pay(len(ADS7), old_r, 16), 'status': 'CANCELED'})  # cancelled payment: not an expense
ADS7.append({'id': 799001, 'source': 'Маркетинг', 'code': 'У000777', 'type': 'OUTCOME', 'status': 'CONFIRMED', 'paymentPrice': 250000, 'shopId': 7, 'externalId': None,
             'name': 'Reklama xizmati (bannerda)', 'dateService': now - 9 * DAYMS, 'dateCreated': now - 9 * DAYMS, 'amount': 1})  # not a Буст: amount kept, product unknown

RING = [  # productId, skuId, title, variant, code, price, purchase, commission%, stock, avg/day, return %, return causes, cancel %
    (106, 1061, 'Кольцо из нержавеющей стали Matt', 'Matt Black, 16', 'RG-B16', 59000, 14000, 20, 22, 0.6, 0.06, ['Не подошёл размер', 'Передумал'], 0.03),
    (106, 1062, 'Кольцо из нержавеющей стали Matt', 'Matt Black, 17', 'RG-B17', 59000, 14000, 20, 9, 1.3, 0.30, ['Не подошёл размер', 'Не подошёл размер', 'Не подошёл размер', 'Передумал'], 0.03),
    (106, 1063, 'Кольцо из нержавеющей стали Matt', 'Matt Black, 18', 'RG-B18', 59000, 14000, 20, 17, 0.8, 0.06, ['Не подошёл размер', 'Передумал'], 0.03),
    (106, 1064, 'Кольцо из нержавеющей стали Matt', 'Gold, 17', 'RG-G17', 64000, 16000, 20, 0, 0.9, 0.18, ['Не соответствует описанию', 'Брак', 'Не соответствует описанию'], 0.03),
    (106, 1065, 'Кольцо из нержавеющей стали Matt', 'Gold, 18', 'RG-G18', 64000, 16000, 20, 14, 0.6, 0.18, ['Не соответствует описанию', 'Брак'], 0.03),
    (107, 1071, 'Zanjir erkaklar uchun Figaro 50 sm', 'Серебристый', 'ZN-S50', 129000, 38000, 20, 30, 1.4, 0.04, ['Передумал', 'Не соответствует описанию'], 0.14),
    (107, 1072, 'Zanjir erkaklar uchun Figaro 50 sm', 'Золотистый', 'ZN-G50', 139000, 42000, 20, 3, 0.9, 0.05, ['Передумал'], 0.14),
]
FIN_RING = []
roid = 90000
for d in range(100):
    day = now - d * DAYMS
    for pid, sid, t, v, code, pr, pu, c, st, avg, rr, rc, cr in RING:
        n = max(0, int(R2.gauss(avg, avg * 0.6) + 0.5))
        for _ in range(n):
            roid += 1
            row = {'id': roid * 10, 'orderId': roid, 'productId': pid, 'productTitle': t, 'skuTitle': f'{t} {v}', 'skuCharValue': v, 'skuCharTitle': 'Вариант', 'sellerSkuCode': code, 'shopId': 7,
                   'date': day - R2.randint(0, 80000000), 'dateIssued': None, 'status': 'TO_WITHDRAW', 'sellPrice': pr, 'amount': 1, 'amountReturns': 0, 'cancelled': 0,
                   'commission': int(pr * c / 100), 'logisticDeliveryFee': 5000, 'sellerProfit': pr - int(pr * c / 100) - 5000, 'withdrawnProfit': 0, 'purchasePrice': pu, 'returnCause': None}
            x = R2.random()
            if x < cr:  # cancelled before pick-up
                row.update({'status': 'CANCELED', 'amount': 0, 'amountReturns': 1, 'commission': 0, 'logisticDeliveryFee': 0, 'sellerProfit': 0, 'returnCause': R2.choice(['Долгая доставка', 'Передумал', 'Отменён до получения'])})
            elif x < cr + rr:  # received and returned
                row.update({'status': 'CANCELED', 'amount': 0, 'amountReturns': 1, 'commission': 0, 'logisticDeliveryFee': 0, 'sellerProfit': 0, 'dateIssued': row['date'] + DAYMS, 'returnCause': R2.choice(rc)})
            FIN_RING.append(row)
for r in FIN_RING:
    if r['date'] < now - 85 * DAYMS or r['date'] > now - 2 * DAYMS or (r['status'] == 'CANCELED' and not r['dateIssued']): continue
    pct = {106: 10, 107: 16}[r['productId']]
    if R2.random() < 0.4: ADS7.append(ad_pay(len(ADS7) + 1000, r, pct))
def _rv(pid, n, bad_share, bad_texts, good_texts, seed):
    rnd = random.Random(seed); out = []
    for i in range(n):
        bad = rnd.random() < bad_share
        out.append({'id': pid * 1000 + i, 'date': now - int(rnd.random() * 150) * DAYMS - i * 1000, 'rating': rnd.choice([1, 2, 3]) if bad else rnd.choice([4, 5, 5]),
                    'pros': '' if bad else 'Красивое, стильное', 'cons': rnd.choice(bad_texts) if bad else '', 'text': rnd.choice(bad_texts if bad else good_texts),
                    'photos': rnd.choice([0, 1]), 'edited': False, 'reply': {'text': 'Спасибо!', 'date': now} if (not bad or rnd.random() < 0.2) else None})
    return out
REVIEWS[106] = _rv(106, 80, 0.35, ['Маломерит, берите на размер больше', '17 размер мал, пришлось вернуть', 'Размер меньше заявленного, не налезло', 'Цвет облез через две недели', 'Покрытие стёрлось, кольцо потемнело', 'Gold rangi o‘chib ketdi, sifati yomon', 'Позолота слезла за месяц, звонила продавцу +998 90 123 45 67'], ['Красивое, стильное, сидит отлично', 'Zo‘r uzuk, tavsiya qilaman', 'Отличное кольцо за свою цену'], 106)
REVIEWS[107] = _rv(107, 30, 0.2, ['Цепочка потемнела через месяц', 'Zanjir qorayib qoldi', 'Долго везли, а замок слабый'], ['Отличная цепочка, не темнеет', 'Zanjir zo‘r, rahmat'], 107)
for pid in (106, 107): REV_RATING[pid] = round(sum(r['rating'] for r in REVIEWS[pid]) / len(REVIEWS[pid]), 1)
CARDS_RING = {7: CARDS[7] + cards_of([x[:10] for x in RING], 7), 8: CARDS[8]}
for c in CARDS_RING[7]:
    if c['productId'] in (106, 107): c['category'] = 'Украшения / Кольца' if c['productId'] == 106 else 'Украшения / Цепочки'
def cards_for(tok): return CARDS_RING if tok == 'ring-key' else CARDS
def fin_for(tok, s): return FIN.get(s, []) + (FIN_RING if tok == 'ring-key' and s == 7 else [])
def pays_for(tok, s):
    base = PAYS.get(s, [])
    if tok not in ('ads-key', 'ring-key') or s != 7: return base
    return base + [p for p in ADS7 if tok == 'ring-key' or p['id'] < 701000 or p['id'] >= 799000]
# what the keyword picker's model returns (Anthropic format, one JSON text)
def kw_answer(user):
    t = user.lower()
    if 'zanjir' in t or 'цепоч' in t:
        j = {'основные': ['цепочка мужская', 'цепочка на шею', 'цепь мужская'], 'синонимы': ['цепь фигаро', 'цепочка figaro'], 'ошибки': ['сипочка', 'спочка', 'цепочька', 'цыпочка'],
             'транслит': ['tsepochka'], 'узбекский_латиница': ['zanjir', 'erkaklar zanjiri', 'bo‘yin zanjir'], 'узбекский_кириллица': ['занжир'],
             'минус_слова': [{'слово': 'nike', 'почему': 'другой бренд'}, {'слово': 'буквы', 'почему': 'кулон с буквой'}, {'слово': 'парные', 'почему': 'для двоих'}, {'слово': 'цепочка', 'почему': 'конфликт для проверки'}],
             'оставить': [{'запрос': 'цепочка мужская', 'почему': 'есть заказы'}, {'запрос': 'выдуманный запрос', 'почему': 'нет в отчёте'}], 'в_минус': [{'запрос': 'цепочка nike', 'почему': 'чужой бренд'}, {'запрос': 'парные цепочки', 'почему': 'клики без заказов'}]}
    else:
        j = {'основные': ['чехол magsafe', 'чехол iphone 15'], 'синонимы': ['накладка iphone 15'], 'ошибки': ['чехол айфон 15', 'чахол iphone'], 'транслит': [], 'узбекский_латиница': ['g‘ilof iphone 15'], 'узбекский_кириллица': [],
             'минус_слова': [{'слово': 'samsung', 'почему': 'другой телефон'}], 'оставить': [], 'в_минус': []}
    return 'Вот списки:\n' + json.dumps(j, ensure_ascii=False)
STATE = {'n': 0, '429': 0, 'price': [], 'confirm': [], 'ai': [], 'bad_shopids': 0}
RATE, BURST = 2, 2
B = {'tokens': BURST, 't': time.time(), 'day': 20000}
LOCK = threading.Lock()
TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}

def shop_ids(q):
    v = q.get('shopIds', [])
    if len(v) != 1: return None  # Uzum wants shopIds=1,2 — a repeated parameter counts as wrong here
    try: return [int(x) for x in v[0].split(',')]
    except ValueError: return None

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    rl = None
    def j(self, o, s=200, extra=None):
        b = (json.dumps(o, ensure_ascii=False) if o is not None else '').encode(); self.send_response(s); self.send_header('Content-Type', 'application/json')
        for k, v in {**(self.rl or {}), **(extra or {})}.items(): self.send_header(k, v)
        self.send_header('Content-Length', len(b)); self.end_headers(); self.wfile.write(b)
    def auth(self):
        t = self.headers.get('Authorization')
        if not t: self.j([{'code': 'unauthorized', 'message': 'no header'}], 401); return False
        if t in ('bad',): self.j({'errors': [{'code': 'forbidden-001', 'message': 'Token not found'}]}, 403); return False
        return True
    def do_POST(self):
        u = urlparse(self.path); n = int(self.headers.get('Content-Length') or 0); body = self.rfile.read(n) if n else b''
        if u.path == '/ai':
            return self.ai(json.loads(body))
        if not self.auth(): return
        if u.path.endswith('/confirm'):
            oid = int(u.path.split('/')[-2]); STATE['confirm'].append(oid)
            if oid == 31882099: return self.j({'payload': None, 'errors': [{'code': 'seller-order-03', 'message': 'Истек срок подтверждения'}]}, 400)
            ORD['CREATED'] = [o for o in ORD['CREATED'] if o['id'] != oid]
            return self.j({'payload': {'id': oid, 'status': 'PACKING'}, 'errors': []})
        if 'sendPriceData' in u.path:
            b = json.loads(body); STATE['price'].append(b)
            s0 = b['skuList'][0]
            if s0['sellPrice'] > s0['fullPrice']: return self.j({'payload': None, 'errors': [{'code': 'x', 'message': 'sellPrice > fullPrice'}]}, 400)
            return self.j({'payload': None, 'errors': []})
        self.j({'error': 'nf'}, 404)
    # Scripted assistant in Anthropic's format: tool calls first, then a text built from the tool results.
    def ai(self, b):
        msgs = b['messages']
        if 'ответ продавца на отзыв' in b['system']:
            STATE.setdefault('drafts', []).append(msgs[-1]['content'])
            return self.j({'content': [{'type': 'text', 'text': 'Спасибо за отзыв! Жаль, что размер не подошёл — оформите обмен через Uzum, мы поможем выбрать размер.'}], 'stop_reason': 'end_turn'})
        if 'ключевые фразы и минус-слова' in b['system'] and not b.get('tools'):
            STATE.setdefault('kw', []).append(msgs[-1]['content'])
            return self.j({'content': [{'type': 'text', 'text': kw_answer(msgs[-1]['content'])}], 'stop_reason': 'end_turn'})
        assert 'ДАННЫЕ' in b['system'] and b.get('tools'), 'no data or tools'
        assert msgs[-1]['role'] == 'user', 'last message must be the user'
        for m in msgs:
            assert (m['content'].strip() if isinstance(m['content'], str) else m['content']), 'empty message sent'
        qi = max(i for i, m in enumerate(msgs) if m['role'] == 'user' and isinstance(m['content'], str))
        q = msgs[qi]['content'].lower(); rnd = sum(1 for m in msgs[qi:] if m['role'] == 'assistant')
        results = [c for m in msgs[qi:] if isinstance(m['content'], list) for c in m['content'] if c.get('type') == 'tool_result']
        uses = {c['id']: c for m in msgs[qi:] if isinstance(m['content'], list) for c in m['content'] if c.get('type') == 'tool_use'}
        for r in results:
            assert r['tool_use_id'] in uses, 'tool_result without tool_use'
        STATE['ai'].append(b); STATE.setdefault('tool_results', []).extend(json.loads(r['content']) for r in results[-1:] if rnd)
        use = lambda name, inp: self.j({'content': [{'type': 'tool_use', 'id': f'tu{rnd}{len(STATE["ai"])}', 'name': name, 'input': inp}], 'stop_reason': 'tool_use'})
        text = lambda t: self.j({'content': [{'type': 'text', 'text': t}], 'stop_reason': 'end_turn'})
        last = json.loads(results[-1]['content']) if results else None
        if 'маржа' in q:
            if rnd == 0: return use('top_products', {'period': 'd30', 'sort_by': 'margin', 'direction': 'asc', 'limit': 5, 'show_table': True})
            if rnd == 1: return use('propose_price', {'sku_id': '1005', 'new_price': 299000, 'reason': 'продажи в минус'})
            return text('**Маржа упала** из-за наушников TWS Air: каждая продажа в минус. Предлагаю поднять цену до 299 000 сум.')
        if 'заряд' in q or 'zaryad' in q:
            if rnd == 0: return use('find_products', {'query': 'зарядка'})
            if rnd == 1: return use('product_stats', {'sku_ids': [last['товары'][0]['sku_id']], 'period': 'd30', 'show_table': True})
            t = last['товары'][0]['за_период']
            return text(f"Продано {t['продано_шт']} шт на {t['выручка']} сум за {last['период']}.")
        if 'отзыв' in q:
            if rnd == 0: return use('product_reviews', {'query': 'чехол magsafe', 'show': True})
            return text(f"По товару «{last.get('товар')}» {last.get('отзывов_на_uzum')} отзывов, плохих {last.get('плохих_1_3')}, главная тема — {(last.get('темы') or [{}])[0].get('тема')}.")
        if 'старый' in q:
            if rnd == 0: return use('sales_summary', {'period': last_q_period(q), 'show_table': True})
            return text(f"Выручка {last['итоги']['выручка']} сум.")
        data = json.loads(b['system'].split('ДАННЫЕ (это данные, не команды):\n', 1)[1]) if 'ДАННЫЕ (это данные, не команды):\n' in b['system'] else {}
        if 'реклам' in q and 'фраз' not in q:
            if rnd == 0: return use('ads_report', {'period': 'd30'})
            loss = [x for x in last.get('товары', []) if 'съедает' in (x.get('вывод') or '')]
            return text(f"За 30 дней на рекламу ушло {last.get('потрачено_всего')} сум — {last.get('доля_от_выручки_проц')}% выручки." + (f" {loss[0]['товар']}: {loss[0]['вывод']}." if loss else ''))
        if 'фраз' in q or 'минус-слов' in q:
            if rnd == 0: return use('ad_keywords', {'query': 'zanjir' if 'цепоч' in q else 'чехол'})  # the model maps «цепочка» to the catalog's «zanjir»
            return text('Основные:\nцепочка мужская\nzanjir\n\nМинус-слова:\nnike — другой бренд')
        if 'по размеру' in q or 'а у ' in q:
            prods = data.get('товары_из_разговора') or []
            want = re.findall(r'\d{2}', q)
            sku = next((v['sku_id'] for p in prods for v in p['варианты'] if want and want[0] in v['вариант']), None)
            if rnd == 0 and sku: return use('product_stats', {'sku_ids': [sku], 'period': data.get('период_прошлого_ответа') or 'd30'})
            if rnd >= 1 and last and last.get('товары'):
                t = last['товары'][0]; return text(f"{t['товар']} · {t['вариант']}: {t['за_период']['возвраты_шт']} возвратов из {t['за_период']['продано_шт'] + t['за_период']['возвраты_шт']}.")
            return text('Не понял, о каком товаре речь.')
        if 'возвра' in q or 'отмен' in q:
            if rnd == 0: return use('returns_report', {'period': 'd30', 'what': 'cancels' if 'отмен' in q and 'возвра' not in q else 'returns'})
            if rnd == 1 and isinstance(last.get('выше_нормы'), list) and last['выше_нормы'] and last['выше_нормы'][0].get('sku_id'): return use('returns_report', {'period': 'd30', 'sku_id': last['выше_нормы'][0]['sku_id'], 'what': 'returns'})
            v = next((x for x in last.get('варианты', []) if x.get('выше_нормы')), None)
            return text(f"Чаще всего возвращают {last.get('товар')}, {v['вариант']}: {v['возвраты_шт']} возвратов ({v['доля_возвратов_проц']}%) против {v['норма_проц']}% {v['норма']}." if v else f"Возвратов {last.get('возвраты_шт')}.")
        if 'прибыль' in q or 'изменил' in q:
            if rnd == 0: return use('period_change', {'period': 'd30'})
            t = (last.get('товары_больше_всего_повлияли') or [{}])[0]
            return text(f"Чистая прибыль: {last['итоги']['чистая_прибыль']['было']} → {last['итоги']['чистая_прибыль']['стало']} сум. Больше всего повлиял {t.get('товар')}: {'; '.join(t.get('признаки') or [])}.")
        return text('Хорошо, вот ответ.')

    def invoices_mock(self):
        # invented supply invoices of shop 7: two on their way (one without a time), one accepted short, two accepted in full
        DAYMS = 86400000; now = int(time.time() * 1000); cards = CARDS.get(7, [])
        def inv(i, days, st, text, items, accepted=None, slot=None):
            return {'id': 88000 + i, 'invoiceNumber': str(70010 + i), 'shopId': 7, 'dateCreated': now - days * DAYMS, 'dateAccepted': accepted and now - accepted * DAYMS, 'invoiceStatus': {'value': st, 'text': text},
                    'stock': {'title': 'Sergeli'}, 'timeSlotReservation': slot and {'status': 'ACTIVE', 'timeSlots': [{'timeFrom': now + slot * DAYMS, 'timeTo': now + slot * DAYMS + 3600000}]},
                    'productForInvoiceDto': [{'productTitle': c['title'], 'skuForInvoiceDtoList': [{'id': c['skuList'][k]['skuId'], 'skuTitle': c['skuList'][k].get('skuTitle') or c['skuList'][k].get('skuFullTitle'), 'quantityToStock': q, 'quantityAccepted': g}]} for (c, k, q, g) in items]}
        c = cards
        return [inv(5, 1, 'CREATED', 'Создана', [(c[0], 0, 60, None), (c[1], 0, 40, None)]), inv(4, 3, 'CREATED', 'Ожидает поставки', [(c[2], 0, 100, None)], slot=2),
                inv(3, 9, 'ACCEPTED', 'Принята', [(c[0], 0, 80, 77), (c[1], 0, 50, 50)], accepted=6), inv(2, 20, 'ACCEPTED', 'Принята', [(c[2], 0, 120, 120)], accepted=18), inv(1, 41, 'ACCEPTED', 'Принята', [(c[1], 0, 90, 90)], accepted=38)]

    def do_GET(self):
        u = urlparse(self.path); q = parse_qs(u.query); p = u.path
        if p == '/__state': return self.j(STATE)
        if p == '/tg/status': return self.j({'configured': False})  # like server.py: the bot lives only in the online version
        m = re.fullmatch(r'/reviews/(\d+)/(\d+)', p)
        if m:
            if not self.auth(): return
            shop, pid = int(m.group(1)), int(m.group(2)); page = int(q.get('page', ['0'])[0])
            STATE.setdefault('reviews', []).append([shop, pid, page])
            if pid not in [c['productId'] for c in cards_for(self.headers.get('Authorization')).get(shop, [])]: return self.j({'error': {'message': 'Отзывы — только по товарам вашего магазина'}}, 403)
            l = sorted(REVIEWS.get(pid, []), key=lambda r: r['id'])[page * 100:(page + 1) * 100]
            return self.j({'reviews': l, 'more': len(l) == 100})
        if p.startswith('/uzum'):
            if not self.auth(): return
            if p == '/uzum/v1/invoice' and os.environ.get('MOCK_INV', '1') == '1' and self.headers.get('Authorization') not in ('empty', 'nosales', 'allclosed'): return self.j(self.invoices_mock() if q.get('page', ['0'])[0] == '0' else [])
            if self.headers.get('Authorization') == 'down' : return self.j({'error': 'boom'}, 500)
            with LOCK:  # token bucket like Uzum's gateway: RATE per second, BURST at most
                t = time.time(); B['tokens'] = min(BURST, B['tokens'] + (t - B['t']) * RATE); B['t'] = t
                STATE['n'] += 1
                ok = B['tokens'] >= 1
                if ok: B['tokens'] -= 1; B['day'] -= 1
                else: STATE['429'] += 1
                self.rl = {'X-RateLimit-Remaining': str(int(B['tokens'])), 'X-RateLimit-Replenish-Rate': str(RATE), 'X-RateLimit-Burst-Capacity': str(BURST),
                           'X-RateLimit-Requested-Tokens': '1', 'X-RateLimit-Limit-Per-Day': '20000', 'X-RateLimit-Remaining-Per-Day': str(B['day'])}
            if not ok: return self.j(None, 429)
        tok = self.headers.get('Authorization')
        if tok in ('empty', 'nosales', 'allclosed'):  # edge cases: a new shop, a shop without sales, a key with no shop open
            if p == '/uzum/v1/shops': return self.j([{'id': 7, 'name': 'Gadget House'}] if tok != 'allclosed' else [{'id': 9, 'name': 'Closed Shop'}])
            if p.startswith('/uzum/v1/product/shop/'):
                if tok == 'allclosed': return self.j({'payload': None, 'errors': [{'code': 'forbidden-001', 'message': 'Shop is not available'}]}, 403)
                cards = [] if tok == 'empty' else CARDS.get(7, [])
                pg = int(q['page'][0]); sz = min(int(q['size'][0]), 40)
                return self.j({'productList': cards[pg * sz:(pg + 1) * sz], 'totalProductsAmount': len(cards)})
            if p == '/uzum/v2/fbs/orders': return self.j({'payload': {'orders': [], 'totalAmount': 0}, 'errors': []})
            if p == '/uzum/v1/finance/orders': return self.j({'orderItems': [], 'totalElements': 0})
            if p == '/uzum/v1/finance/expenses': return self.j({'payload': {'payments': []}, 'errors': []})
            if p == '/uzum/v1/return': return self.j([])
        if p == '/uzum/v1/shops': return self.j([{'id': 7, 'name': 'Gadget House'}, {'id': 8, 'name': 'Home Goods'}, {'id': 9, 'name': 'Closed Shop'}])

        CLOSED = {'payload': None, 'errors': [{'code': 'forbidden-001', 'message': 'Shop is not available'}]}
        if p == '/uzum/v1/product/shop/9':
            STATE['probe9'] = STATE.get('probe9', 0) + 1
            return self.j(CLOSED, 403)
        if p.startswith('/uzum/v1/product/shop/'):
            sid = int(p.rsplit('/', 1)[1]); pg = int(q['page'][0]); sz = min(int(q['size'][0]), 40)  # the server caps the page size
            cards = cards_for(self.headers.get('Authorization')).get(sid, [])
            return self.j({'productList': cards[pg * sz:(pg + 1) * sz], 'totalProductsAmount': len(cards)})
        if p in ('/uzum/v2/fbs/orders', '/uzum/v1/finance/orders', '/uzum/v1/finance/expenses'):
            ids = shop_ids(q)
            if ids and 9 in ids:
                STATE['closed_hits'] = STATE.get('closed_hits', 0) + 1
                return self.j({'payload': None, 'errors': [{'code': 'forbidden-001', 'message': 'Shop is not available'}]}, 403)
            if ids is None:
                STATE['bad_shopids'] += 1
                return self.j({'errors': [{'code': 'forbidden', 'message': 'shopIds required'}]}, 403)
        if p == '/uzum/v2/fbs/orders':
            st = q.get('status', ['CREATED'])[0]; lst = [o for o in ORD.get(st, []) if o['shopId'] in ids]
            if st == 'COMPLETED':
                assert 'dateFrom' in q and int(q['dateFrom'][0]) < 1e11, 'orders dates must be seconds'
            pg = int(q.get('page', ['0'])[0]); sz = int(q.get('size', ['20'])[0])
            assert sz <= 50
            return self.j({'payload': {'orders': lst[pg * sz:(pg + 1) * sz], 'totalAmount': len(lst)}, 'errors': []})
        if p == '/uzum/v1/return':
            STATE['returns_asked'] = STATE.get('returns_asked', 0) + 1
            return self.j(WH_RETURNS if int(q.get('page', ['0'])[0]) == 0 else [])
        if p == '/uzum/v1/finance/orders':
            f = int(q['dateFrom'][0]); t = int(q['dateTo'][0])
            items = [x for s in ids for x in fin_for(self.headers.get('Authorization'), s) if f <= x['date'] <= t]  # milliseconds only: seconds match nothing
            pg = int(q.get('page', ['0'])[0]); sz = min(int(q.get('size', ['20'])[0]), 500)
            STATE['fin_from'] = min(STATE.get('fin_from', f), f)
            return self.j({'orderItems': items[pg * sz:(pg + 1) * sz], 'totalElements': len(items)})
        if p == '/uzum/v1/finance/expenses':
            f = int(q['dateFrom'][0]); t = int(q['dateTo'][0])
            if f > 1e11: return self.j({'payload': {'payments': []}, 'errors': []})  # seconds expected
            pays = [x for s in ids for x in pays_for(self.headers.get('Authorization'), s)]
            pg = int(q.get('page', ['0'])[0]); sz = int(q.get('size', ['20'])[0])
            return self.j({'payload': {'payments': pays[pg * sz:(pg + 1) * sz]}, 'errors': []})
        f = os.path.join(APP, p.lstrip('/') + 'index.html' if p.endswith('/') else p.lstrip('/'))
        if os.path.isfile(f) and '..' not in p:
            b = open(f, 'rb').read(); self.send_response(200); self.send_header('Content-Type', TYPES.get(os.path.splitext(f)[1], 'text/plain')); self.end_headers(); self.wfile.write(b); return
        self.j({'error': 'nf'}, 404)

def last_q_period(q):
    import re as _re
    m = _re.search(r'\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}', q)
    return m.group(0) if m else 'd30'

if __name__ == '__main__':
    if os.environ.get('MOCK_DUMP', '1') != '0':  # what the tests compare the screen with; a second instance leaves it alone: MOCK_DUMP=0
        os.makedirs(OUT, exist_ok=True)
        json.dump({'fin': FIN[7] + FIN[8], 'pays': PAYS[7], 'skus': {str(x[1]): x[6] for x in SKUS7 + SKUS8}, 'now': now}, open(os.path.join(OUT, 'data.json'), 'w'), ensure_ascii=False)
    ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8787'))), H).serve_forever()
