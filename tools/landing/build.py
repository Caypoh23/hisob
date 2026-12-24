"""Builds the Hisob landing (index.html, Russian) and its Uzbek copy (uz/index.html) from the design.

Sources: Landing3L.dc.html (light) and Landing3.dc.html (dark) — the «Итог v3» design. theme.py merges them into one
page that follows the theme. EDITS below make the copy true to what Hisob does today: what works has no mark, what is
planned carries «скоро». uz.json translates every text of the page. Run: python3 tools/landing/build.py
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import theme  # noqa: E402

SOON = '<span class="soon">скоро</span>'


def body_of(dc):
    s = re.sub(r'<script type="text/x-dc".*?</script>', '', dc, flags=re.S)
    helmet = re.search(r'<helmet>(.*?)</helmet>', s, flags=re.S).group(1)
    style = re.search(r'<style>(.*?)</style>', helmet, flags=re.S).group(1)
    body = re.search(r'<x-dc>(.*?)</x-dc>', s, flags=re.S).group(1)
    body = re.sub(r'<helmet>.*?</helmet>', '', body, flags=re.S)
    return body.strip(), style


def pat(old):
    # spaces in the design are sometimes no-break spaces
    return re.compile(''.join('[  ]' if ch in '  ' else re.escape(ch) for ch in old))


def rep(s, old, new, n=1):
    p = pat(old)
    found = len(p.findall(s))
    if (n is None and found == 0) or (n is not None and found != n):
        raise SystemExit(f'edit expected {n} × {old[:90]!r}, found {found}')
    return p.sub(lambda m: new, s)


def section_with(s, key):
    i = s.index(key)
    j = s.rfind('<section', 0, i)
    depth, k = 0, j
    for m in re.finditer(r'<section\b|</section>', s[j:]):
        depth += 1 if m.group(0) != '</section>' else -1
        if depth == 0:
            k = j + m.end()
            break
    return j, k


# ---- pieces in the design's own style (themed variables) ----
CARD = '<section style="flex: 1 1 520px; min-width: 0; background: var(--k12); border: 1px solid var(--k14); border-radius: 32px; padding: 32px; display: flex; flex-direction: column; gap: 14px">'
KICK = '<span style="font-family: Unbounded, \'SF Pro Display\', Inter, sans-serif; text-transform: uppercase; letter-spacing: -0.02em; font-size: 13px; font-weight: 800; color: var(--k11)">{}</span>'
H3 = '<h3 style="margin: 0; font-size: clamp(22px, 2.2vw, 28px); line-height: 1.2; font-weight: 800; letter-spacing: -0.02em">{}</h3>'
P = '<p style="margin: 0; font-size: 16px; line-height: 1.5; color: var(--k5)">{}</p>'


def ads_card(s):
    """Card 04: «Буст заказов» — taken from card 02's product rows (photos, grid), with ad numbers."""
    i, k = section_with(s, '02 · Товары')
    c = s[i:k]
    vis = c[c.index('<div style="margin-top: auto; padding-top: 14px">'):c.rindex('</section>')]
    for a, b in (('p9', 'p9a'), ('c10', 'c10a'), ('t11', 't11a')):  # gradient ids must stay unique
        vis = vis.replace(f'id="{a}"', f'id="{b}"').replace(f'url(#{a})', f'url(#{b})')
    vis = rep(vis, '>С продажи, сум<', '>После рекламы, сум<')
    vis = rep(vis, '>Маржа<', '>Ставка<')
    for old, new in (('31 200', '+18 400'), ('26 800', '+9 300'), ('−22 250', '−1 180'), ('16%', '12%'), ('21%', '15%'), ('−9%', '16%')):
        vis = rep(vis, f'>{old}<', f'>{new}<')
    note = ('<span style="display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 14px; font-weight: 700; color: var(--k21)">'
            'Наушники TWS: снизьте ставку до 8% — продажа выйдет в плюс</span>')
    vis = vis[:vis.rindex('</div></div>')] + '</div>' + note + '</div>'
    return (CARD + KICK.format('04 · Реклама') + H3.format('Окупается ли Буст')
            + P.format('Hisob находит каждое списание «Буст заказов» в расходах Uzum и считает прибыль с рекламной продажи. Подскажет ставку, при которой вы не уходите в минус.')
            + vis + '</section>')


def reviews_card():
    """Card 08: what buyers complain about, next to return causes — bars in the style of card 03."""
    row = ('<div style="display: grid; grid-template-columns: 150px minmax(0, 1fr) 44px; gap: 12px; align-items: center; font-size: 14px">'
           '<span style="font-weight: 600; color: var(--k5)">{}</span><span style="height: 10px; border-radius: 5px; background: var(--k22)">'
           '<span style="display: block; height: 10px; width: max(4px, {}%); border-radius: 5px; background: {}"></span></span>'
           '<span style="text-align: right; font-weight: 800; color: var(--k1)">{}%</span></div>')
    rows = [('Не подошёл размер', 41, 'var(--k21)'), ('Цвет и покрытие', 18, 'var(--k24)'), ('Не как на фото', 12, 'var(--k24)'), ('Качество', 9, 'var(--k24)')]
    bars = ''.join(row.format(t, v, c, v) for t, v, c in rows)
    quote = ('<span style="margin-top: 4px; padding: 12px 14px; border-radius: 16px; background: var(--k15); font-size: 14px; line-height: 1.45; color: var(--k5)">'
             '«17 размер маломерит, пришлось вернуть» · <b style="color: var(--k1)">размер 17: 29% возвратов против 8%</b></span>')
    vis = ('<div style="margin-top: auto; padding-top: 14px"><div style="display: flex; flex-direction: column; gap: 10px">'
           + bars + quote + '<span style="font-size: 12px; color: var(--k11)">жалобы в отзывах 1–3★, пример</span></div></div>')
    return (CARD + KICK.format('08 · Отзывы') + H3.format('Почему возвращают')
            + P.format('Hisob читает отзывы ваших товаров и сводит жалобы с причинами возвратов: видно, какой размер маломерит и где цвет не как на фото.')
            + vis + '</section>')


def footer_nav(label, links):
    a = '<a href="{}" style="font-size: 15px; font-weight: 600; color: var(--k1); text-decoration: none">{}</a>'
    t = '<span style="font-size: 15px; font-weight: 600; color: var(--k11)">{}</span>'
    items = ''.join(a.format(h, x) if h else t.format(x) for x, h in links)
    return (f'<nav aria-label="{label}" style="display: flex; flex-direction: column; gap: 12px; min-width: 0">'
            + KICK.format(label) + items + '</nav>')


def edits(s):
    # header: real links; the language switch goes to the Uzbek copy
    s = rep(s, '<a href="#" style="color: var(--k5); text-decoration: none">O‘zbekcha</a>', '<a href="{UZ}" hreflang="uz" lang="uz" style="color: var(--k5); text-decoration: none">O‘zbekcha</a>')
    s = rep(s, '<a href="#start" style=" min-height: 46px;', '<a href="{APP}" data-cta style=" min-height: 46px;')
    s = rep(s, '<a href="#start" style=" min-height: 64px;', '<a href="{APP}" data-cta style=" min-height: 64px;')
    s = rep(s, '<nav aria-label="Главное"', '<nav aria-label="Главное" class="topnav"')
    # hero trust line: nothing that isn't there yet
    s = rep(s, 'Уведомления в Telegram</span>', 'Пока бесплатно</span>')
    # marquee: no slot bot yet
    s = rep(s, 'слот занят в 9:00<', 'Буст окупается?<', None)
    # how it works, step 3
    s = rep(s, 'Данные обновляются каждые 5 минут. Сигналы приходят в приложение и Telegram.',
            'Данные приходят из Uzum при каждом открытии. Нажмите на любую цифру — Hisob покажет, из чего она сложилась.')
    # the big number is an example, not a client's story
    s = rep(s, '<p style="margin: -16px 0 0; max-width: 780px; font-size: clamp(20px, 2vw, 28px); line-height: 1.35; font-weight: 600">сум потерял продавец за ноябрь на одних наушниках: каждая продажа в минус −22 250. <span style="color: var(--k11)">Hisob нашёл это за 5 минут.</span></p>',
            '<p style="margin: -16px 0 0; max-width: 780px; font-size: clamp(20px, 2vw, 28px); line-height: 1.35; font-weight: 600">сум за месяц можно потерять на одном товаре, если каждая продажа уходит в минус на 22 250. <span style="color: var(--k11)">Hisob показывает такие товары в первую же минуту.</span></p>')
    s = rep(s, 'white-space: nowrap">−1 246 000</span>', 'white-space: nowrap"><span class="eg">пример</span>−1 246 000</span>')
    # features
    s = rep(s, 'Пуш о новом заказе FBS через 1–2 минуты. Подтвердить можно одной кнопкой — даже все сразу.',
            'Новые заказы FBS с таймером до отмены. Подтвердить можно одной кнопкой — даже все сразу.')
    s = rep(s, 'Куда уходит выручка — по статьям, неделям и месяцам. С сравнением к прошлому периоду.',
            'Куда уходит выручка — по статьям и дням, со сравнением с прошлым периодом. Каждая строка раскрывается до товаров.')
    i, k = section_with(s, '04 · Поставки')
    s = s[:i] + ads_card(s) + s[k:]
    s = rep(s, '>Сигналы в Telegram<', '>Сигналы в Telegram' + SOON + '<')
    s = rep(s, 'Помощник отвечает только по данным вашего магазина и показывает источник. Меняет что-то только после «да».',
            'Помощник отвечает только по данным вашего магазина — по-русски и по-узбекски. Меняет что-то только после «да».')
    i, k = section_with(s, '08 · Под вас')
    s = s[:i] + reviews_card() + s[k:]
    # what Hisob reads and does
    s = rep(s, '>Обновляет остатки FBS<', '>Обновляет остатки FBS' + SOON + '<')
    s = rep(s, '>Создаёт накладную и берёт слот FBS<', '>Создаёт накладную и слот FBS' + SOON + '<')
    s = rep(s, '>Печатает этикетки и акты<', '>Печатает этикетки и акты' + SOON + '<')
    s = rep(s, '>Отзывы и вопросы<', '>Ответы на отзывы — в кабинете Uzum<')
    s = rep(s, '>Рекламу и продвижение<', '>Запуск рекламы — в кабинете Uzum<')
    s = rep(s, '>Слоты FBO — только через расширение<', '>Бронь слотов FBO<')
    s = rep(s, '>МойСклад — себестоимость и остатки<', '>МойСклад — себестоимость и остатки' + SOON + '<')
    s = rep(s, '</svg></span>Telegram</span></div></section>', '</svg></span>Telegram' + SOON + '</span></div></section>')
    # what Hisob reads: Uzum's own expenses (Буст) and reviews, said honestly
    m = re.search(r'<span style="display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var\(--k14\); font-size: 16px; font-weight: 600">(?:(?!</span>).)*?</svg>Брак и недостачу на складе</span>', s, flags=re.S)
    if not m:
        raise SystemExit('data list item not found')
    item = m.group(0)
    s = s.replace(item, item + item.replace('Брак и недостачу на складе', 'Расходы Uzum: Буст, хранение, штрафы')
                  + item.replace('Брак и недостачу на складе', 'Отзывы — с публичной страницы товара'), 1)
    # pricing table: the new things, and what is not built yet
    m = re.search(r'<div style="display: grid; grid-template-columns: minmax\(220px, 2fr\)[^"]*"><span style="font-weight: 600">Возвраты, брак и недостача</span>.*?</div>', s, flags=re.S)
    if not m:
        raise SystemExit('pricing row not found')
    row = m.group(0)
    s = s.replace(row, row + row.replace('>Возвраты, брак и недостача<', '>Реклама: окупается ли Буст<')
                  + row.replace('>Возвраты, брак и недостача<', '>Отзывы и жалобы покупателей<'), 1)
    s = rep(s, '>Своя сводка из виджетов<', '>Своя сводка из виджетов' + SOON + '<')
    # the turnkey steps sit two in a row on a phone
    i = s.index('>Сдача в Uzum<'); j = s.rfind('<ol style="', 0, i)
    s = s[:j] + '<ol class="steps5" style="' + s[j + len('<ol style="'):]
    # mock-ups are pictures: their buttons are not tab stops
    s = s.replace('<button ', '<button tabindex="-1" aria-hidden="true" ').replace('<input ', '<input tabindex="-1" readonly aria-hidden="true" ')
    # assistant
    s = rep(s, 'Тот же Telegram, к которому вы привыкли. Пишите «почему упала маржа?» — бот ответит графиком, цифрами и кнопкой действия. Каждое утро в 9:00 — сводка за вчера.',
            'Чат как в Telegram — прямо в кабинете. Спросите «почему упала маржа?» — помощник ответит цифрами вашего магазина и предложит действие. Понимает и по-узбекски.')
    s = rep(s, '>Утренняя сводка приходит в 9:00<', '>Отвечает только по данным вашего магазина<')
    s = rep(s, '>Слоты на пятницу<', '>Окупается ли Буст?<')
    s = rep(s, 'href="Cabinet3.dc.html"', 'href="{APP}"')
    s = rep(s, '>Таблицы, отчёты, команда и роли.<', '>Отчёты, реклама, отзывы и помощник.<')
    s = rep(s, '>Приложение iOS и Android<', '>Приложение iOS и Android' + SOON + '<')
    s = rep(s, '>Telegram-бот<', '>Telegram-бот' + SOON + '<', None)
    # security
    s = rep(s, '>Никаких парсеров и чужих логинов.<', '>Данные магазина — только по ключу Uzum.<')
    s = rep(s, '>Ключ «только чтение»<', '>Ничего без вашего «да»<')
    s = rep(s, '>Для отчётов больше прав не нужно.<', '>Цены и заказы меняются только по вашей кнопке.<')
    s = rep(s, 'Работаем только через официальный API Uzum. Пароль от кабинета не нужен. Для отчётов хватит ключа «только чтение». Отключить доступ — одной кнопкой.',
            'Работаем только через официальный API Uzum. Пароль от кабинета не нужен, ключ хранится в вашем браузере. Цены и заказы Hisob меняет только после вашего «да». Отключить доступ — одной кнопкой.')
    s = rep(s, '>Пароль не храним<', '>Пароль не нужен<')
    s = rep(s, '>Слоты FBO — в вашем браузере.<', '>Ни от кабинета Uzum, ни от Hisob.<')
    # turnkey: a plan, no form yet
    s = rep(s, '>Под ключ</span><h2', '>Под ключ' + SOON + '</span><h2')
    s = re.sub(r'<a href="#start" style=" min-height: 54px;[^>]*>Оставить заявку</a>', '', s)
    # pricing: free while in beta
    s = rep(s, '>14 дней бесплатно<', '>Подключить бесплатно<')
    s = rep(s, '<a href="#start" style="width: 100%;', '<a href="{APP}" style="width: 100%;', None)
    s = rep(s, '>Пуши о заказах<', '>Новые заказы<')
    s = rep(s, '>Бот слотов<', '>Бот слотов' + SOON + '<')
    s = rep(s, '>Команда до 5<', '>Команда до 5' + SOON + '<')
    s = rep(s, '>Доступ по API<', '>Доступ по API' + SOON + '<', None)
    s = rep(s, '>Пуш о новом заказе<', '>Новые заказы и подтверждение<')
    s = rep(s, '>Бот слотов FBS и FBO<', '>Бот слотов FBS и FBO' + SOON + '<')
    s = rep(s, '>Сотрудники<', '>Сотрудники' + SOON + '<')
    s = rep(s, '>Экспорт в Excel<', '>Экспорт в Excel' + SOON + '<')
    s = rep(s, '>Интеграция с МоимСкладом<', '>Интеграция с МоимСкладом' + SOON + '<')
    s = rep(s, '<span style="font-size: 15px; color: var(--k11)">Оплата: Uzum Bank, Click, Payme · за год −20% · 14 дней «Про» бесплатно, без карты</span>',
            '<span class="beta">Пока Hisob в бета-версии, все возможности бесплатны. Оплата появится позже: Uzum Bank, Click, Payme · за год −20%.</span>')
    # FAQ
    s = rep(s, 'Если вы указали закупку в Uzum — подтянем сами. Если нет — введите один раз или загрузите файл Excel.',
            'Если вы указали закупку в Uzum — подтянем сами. Если нет — введите один раз или загрузите Excel по нашему шаблону.')
    s = rep(s, 'Да, со всеми тремя. Слоты FBS бот бронирует через API, слоты FBO — через расширение в вашем браузере.',
            'Да. Заказы FBS и DBS — с подтверждением в одну кнопку, продажи FBO — в отчётах и остатках. Бронь слотов поставки — скоро.')
    s = rep(s, 'Uzum показывает выручку и выплаты. Hisob считает чистую прибыль с каждого товара, напоминает про заказы и сам ловит слоты.',
            'Uzum показывает выручку и выплаты. Hisob считает чистую прибыль с каждого товара, показывает, окупается ли Буст, и за что ругают в отзывах.')
    s = rep(s, 'Да. Себестоимость и остатки подтянем через API МоегоСклада — вводить закупку руками не придётся.',
            'Пока нет — закупку загрузите из Excel по шаблону, это пара минут. Подключение МоегоСклада — скоро.')
    s = rep(s, 'Да. Приложение, кабинет и помощник — на узбекском и русском.',
            'Сайт и помощник — на узбекском и русском. Кабинет на узбекском — скоро.')
    # final call
    s = rep(s, 'Подключите магазин — через минуту увидите чистую прибыль за ноябрь.', 'Подключите магазин — через минуту увидите чистую прибыль за прошлый месяц.')
    s = rep(s, '<a href="#" style=" min-height: 68px;', '<a href="{APP}" data-cta style=" min-height: 68px;')
    # footer: only links that lead somewhere
    s = re.sub(r'<div style="display: flex"><a href="#" style=" min-height: 44px;[^>]*>.*?Канал в Telegram</a></div>', '', s, flags=re.S)
    navs = re.findall(r'<nav aria-label="(?:Продукт|Продавцам|Помощь|Документы)".*?</nav>', s, flags=re.S)
    if len(navs) != 4:
        raise SystemExit('footer navs changed')
    new_navs = (footer_nav('Продукт', [('Кабинет', '{APP}'), ('Калькулятор прибыли', '{CALC}'), ('Возможности', '#features'), ('Цены', '#pricing'), ('Приложение · скоро', ''), ('Telegram-бот · скоро', '')])
                + footer_nav('Продавцам', [('Как это работает', '#how'), ('Как получить API-ключ', '#faq'), ('Под ключ · скоро', '')])
                + footer_nav('Помощь', [('Частые вопросы', '#faq'), ('Безопасность', '#security'), ('Какие данные мы читаем', '#data')]))
    s = s.replace(''.join(navs), new_navs) if ''.join(navs) in s else re.sub(r'<nav aria-label="Продукт".*?<nav aria-label="Документы".*?</nav>', lambda m: new_navs, s, flags=re.S)
    s = rep(s, '<span>© 2026 Hisob · [Юр. лицо, ИНН]</span>', '<span>© 2026 Hisob</span>')
    s = rep(s, '<a href="#" style="padding: 6px 12px; border-radius: 15px;', '<a href="{RU}" hreflang="ru" lang="ru" data-lang="ru" style="padding: 6px 12px; border-radius: 15px;')
    s = rep(s, '<a href="#" style="padding: 6px 12px; color', '<a href="{UZ}" hreflang="uz" lang="uz" data-lang="uz" style="padding: 6px 12px; color')
    # the security block needs an anchor for the footer link
    s = rep(s, '>Безопасность</span>', ' id="security">Безопасность</span>') if s.count('>Безопасность</span>') == 1 else s
    if re.search(r'href="#"', s):
        raise SystemExit('a dead link is left: ' + re.search(r'.{80}href="#".{80}', s).group(0))
    return s


# Unbounded, self-hosted: static weights made from the variable font with overlapping contours removed, so the outline
# headings (-webkit-text-stroke) show clean letters. See tools/landing/fonts.py.
UNICODE = {'cyrillic': 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
           'latin': 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'}
FONT_FACES = ''.join(
    f"@font-face{{font-family:Unbounded;font-style:normal;font-weight:{w};font-display:swap;src:url({{FONTS}}unbounded-{sub}-{w}.woff2) format('woff2');unicode-range:{rng}}}\n"
    for sub, rng in UNICODE.items() for w in (600, 700, 800, 900))


def motion(s):
    """Hooks for motion and polish (all CSS/JS below): a fixed header, hero entrance, the mock-up that straightens as
    you scroll, reveal on scroll, bars that fill, numbers that count up, the chat that types itself."""
    s = rep(s, '<div style="overflow: hidden; position: relative">', '<div style="overflow-x: clip; position: relative">')  # the mock-up is no longer cut at the bottom
    s = rep(s, '<header style="position: relative; max-width: 1280px', '<header class="site-head" style="position: relative; max-width: 1280px')
    s = rep(s, '<section style="position: relative; max-width: 1280px; margin: 0 auto; padding: 0 24px; box-sizing: border-box; padding-top: 40px; display: flex; flex-direction: column; gap: 30px">',
            '<section data-anim="hero" style="position: relative; max-width: 1280px; margin: 0 auto; padding: 0 24px; box-sizing: border-box; padding-top: 40px; display: flex; flex-direction: column; gap: 30px">')
    s = rep(s, '<section style="position: relative; max-width: 1280px; margin: 0 auto; padding: 0 24px; box-sizing: border-box; padding-top: 64px; perspective: 2200px">',
            '<section id="mock" style="position: relative; max-width: 1280px; margin: 0 auto; padding: 0 24px 56px; box-sizing: border-box; padding-top: 64px; perspective: 2200px">')
    s = rep(s, 'transform: rotateX(8deg); transform-origin: 50% 0%', 'transform: rotateX(var(--tilt, 8deg)); transform-origin: 50% 0%; will-change: transform')
    s = rep(s, '<div aria-hidden="true" style="display: flex; gap: 3px; align-items: flex-end; height: 110px">', '<div aria-hidden="true" data-bars style="display: flex; gap: 3px; align-items: flex-end; height: 110px">')
    s = rep(s, 'height: 110px; border-radius: 3px; background: #0B0B0D', 'height: 110px; border-radius: 3px; background: var(--bar-hi)')  # the peak bar stays visible in dark
    s = rep(s, 'white-space: nowrap">58,1 млн</span>', 'white-space: nowrap" data-count>58,1 млн</span>')
    s = rep(s, '<span class="eg">пример</span>−1 246 000', '<span class="eg">пример</span><span data-count>−1 246 000</span>')
    i = s.index('Нужно сделать'); j = s.index('<span style="width: 36px; height: 36px; flex: none; border-radius: 12px; background: var(--k20)', i)
    s = s[:j] + '<span data-pulse style="width: 36px; height: 36px; flex: none; border-radius: 12px; background: var(--k20)' + s[j + len('<span style="width: 36px; height: 36px; flex: none; border-radius: 12px; background: var(--k20)'):]
    s = rep(s, 'aria-label="Что видит продавец в Hisob" style="', 'aria-label="Что видит продавец в Hisob" class="band" style="')
    s = rep(s, '<span style="background: #C8F53C; color: #0B0B0D; padding: 0 0.18em', '<span class="mark" style="background: #C8F53C; color: #0B0B0D; padding: 0 0.18em', None)
    # the word at the very bottom: its whole box fits (line height ≥ the font's own ascent+descent) and its width never exceeds the column
    s = rep(s, 'font-size: clamp(72px, 21vw, 300px); line-height: 1; letter-spacing: -0.04em; white-space: nowrap; overflow: hidden"><span style="',
            'font-size: clamp(64px, 20vw, 280px); line-height: 1.26; letter-spacing: -0.04em; white-space: nowrap; overflow: visible"><span style="display: block; ')
    # what rises into view: section headings, their lead paragraphs, cards; stagger comes from the order among siblings
    s = rep(s, '<div style="display: flex; flex-direction: column; gap: 18px">', '<div data-reveal style="display: flex; flex-direction: column; gap: 18px">', None)
    s = rep(s, '<p style="margin: 0; font-size: clamp(18px, 1.6vw, 21px)', '<p data-reveal style="margin: 0; font-size: clamp(18px, 1.6vw, 21px)', None)
    s = re.sub(r'<(section|li|div)( style="[^"]*border-radius: (?:28|30|32)px[^"]*")', lambda m: f'<{m.group(1)} data-reveal{"=" + chr(34) + "fade" + chr(34) if "transform:" in m.group(2) else ""}{m.group(2)}', s)
    s = rep(s, '<section style="max-width: 1280px; margin: 0 auto; padding: 0 24px; box-sizing: border-box; padding-top: 130px; display: flex; flex-direction: column; gap: 40px">',
            '<section data-reveal style="max-width: 1280px; margin: 0 auto; padding: 0 24px; box-sizing: border-box; padding-top: 130px; display: flex; flex-direction: column; gap: 40px">')
    s = rep(s, '<section id="start"', '<section id="start" data-reveal')
    s = s.replace('<span style="display: block; height: 10px; width: ', '<span data-bar style="display: block; height: 10px; width: ')
    s = re.sub(r'<span style="(display: block; height: 10px; width: \d+%; border-radius: 5px)', r'<span data-bar style="\1', s)
    s = rep(s, '<div style="position: relative; display: flex; flex-direction: column; gap: 10px; padding: 16px 16px 14px">', '<div data-seq style="position: relative; display: flex; flex-direction: column; gap: 10px; padding: 16px 16px 14px">')
    return s

EXTRA_CSS = """
html{scroll-behavior:smooth;scroll-padding-top:16px}
html,body{overflow-x:clip}
body{background:var(--k0)}
a:focus-visible{outline:2px solid var(--k7);outline-offset:3px;border-radius:12px}
.soon{display:inline-flex;align-items:center;height:20px;margin-left:8px;padding:0 8px;border-radius:999px;background:var(--k8);color:var(--k7);font:700 11px/1 Inter,system-ui,sans-serif;letter-spacing:.02em;text-transform:uppercase;vertical-align:middle;white-space:nowrap;-webkit-text-stroke:0}
.eg{display:block;width:max-content;margin-bottom:10px;padding:5px 12px;border-radius:999px;background:var(--k15);color:var(--k11);font:800 13px/1 Inter,system-ui,sans-serif;letter-spacing:.06em}
[style*="-webkit-text-stroke"]{letter-spacing:0.02em}
.beta{display:block;padding:16px 20px;border-radius:20px;background:var(--k18);color:var(--k1);font-size:15px;font-weight:600;line-height:1.45}
@media (max-width: 760px){
  body > div > div > header{flex-wrap:nowrap !important}
  .topnav{flex-wrap:nowrap !important;gap:14px !important}
  .topnav > a:not([data-cta]):not([hreflang]){display:none}
  /* the logo, the language and the button fit into 360 px: the language by its code, its name stays for a screen reader */
  .site-head{padding-left:16px !important;padding-right:16px !important}
  .topnav > a[hreflang]{font-size:0;padding:8px 2px}
  .topnav > a[hreflang]::after{content:attr(hreflang);font-size:14px;text-transform:uppercase}
  .topnav > a[data-cta]{padding:0 16px !important}
  /* the plans table scrolls sideways: the row names stay in place */
  #pricing .noscroll{scrollbar-width:thin}
  #pricing .noscroll > div > div > span:first-child{position:sticky;left:0;z-index:1;align-self:stretch;display:flex;align-items:center;flex-wrap:wrap;background:var(--k12);margin:-15px 0 -15px -28px;padding:15px 0 15px 28px;box-shadow:8px 0 12px -10px var(--k13)}
  #pricing .noscroll > div > div:first-child > span:first-child{margin:0 0 -14px -28px;padding:0 0 14px 28px}
  #pricing .noscroll > div > div{grid-template-columns:minmax(170px,1.6fr) repeat(4,minmax(100px,1fr)) !important}
  .steps5{grid-template-columns:repeat(2,minmax(0,1fr)) !important}
  .steps5 > li:last-child{grid-column:1 / -1}
}

/* ---- motion and polish ---- */
[role=img] > svg{display:block}
:root{--e:cubic-bezier(.2,.7,.2,1);--bar-hi:#0B0B0D;--headh:90px}
:root[data-theme=dark]{--bar-hi:#C8F53C}
@media (prefers-color-scheme: dark){:root:not([data-theme=light]){--bar-hi:#C8F53C}}
html{scroll-padding-top:calc(var(--headh) + 12px)}
/* header: fixed, glass once the page scrolls */
.site-head{position:fixed !important;top:0;left:0;right:0;z-index:50;isolation:isolate;transition:padding .3s var(--e)}
.site-head::before{content:"";position:absolute;z-index:-1;top:0;bottom:0;left:calc(50% - 50vw);right:calc(50% - 50vw);background:color-mix(in srgb,var(--k0) 78%,transparent);-webkit-backdrop-filter:saturate(1.6) blur(16px);backdrop-filter:saturate(1.6) blur(16px);box-shadow:0 1px 0 var(--k14);opacity:0;transition:opacity .3s var(--e)}
.scrolled .site-head{padding-top:12px !important;padding-bottom:12px !important}
.scrolled .site-head::before{opacity:1}
[data-anim=hero]{padding-top:calc(40px + var(--headh)) !important}
/* links that act as buttons */
a[data-cta],a[href="#how"][style*="min-height"],#pricing a[style*="min-height"]{transition:transform .18s var(--e),box-shadow .18s var(--e),filter .18s}
a[data-cta]:hover,a[href="#how"][style*="min-height"]:hover,#pricing a[style*="min-height"]:hover{transform:translateY(-2px);box-shadow:0 10px 24px -12px var(--k13)}
a[data-cta]:active,#pricing a[style*="min-height"]:active{transform:translateY(0) scale(.98)}
a[data-cta] svg{transition:transform .2s var(--e)}
a[data-cta]:hover svg{transform:translateX(3px)}
.topnav > a:not([data-cta]){transition:color .15s}
.topnav > a:not([data-cta]):hover{color:var(--k1) !important}
/* dark: the band stays visible */
:root[data-theme=dark] .band{background:#C8F53C !important;color:#0B0B0D !important}
@media (prefers-color-scheme: dark){:root:not([data-theme=light]) .band{background:#C8F53C !important;color:#0B0B0D !important}}
.band svg{fill:currentColor}
.band:hover > div{animation-play-state:paused}
/* the to-do item that burns */
[data-pulse]{position:relative}
[data-pulse]::after{content:"";position:absolute;inset:0;border-radius:inherit;animation:hring 2.2s var(--e) infinite}
@keyframes hring{0%{box-shadow:0 0 0 0 rgba(249,115,22,.45)}80%,100%{box-shadow:0 0 0 12px rgba(249,115,22,0)}}
/* the Pro plan hovers */
section[style*="rotate(-1.5deg)"]{animation:hfloatr 6s ease-in-out infinite}
@keyframes hfloatr{0%,100%{transform:rotate(-1.5deg) translateY(0)}50%{transform:rotate(-1.5deg) translateY(-8px)}}
@media (prefers-reduced-motion: no-preference){
  /* hero: in order, once */
  .js [data-anim=hero] > *{opacity:0;animation:hup .9s var(--e) forwards}
  .js [data-anim=hero] > :nth-child(1){animation-delay:.05s}
  .js [data-anim=hero] > :nth-child(2){animation-delay:.15s}
  .js [data-anim=hero] > :nth-child(3){animation-delay:.35s}
  .js [data-anim=hero] > :nth-child(4){animation-delay:.5s}
  .js .mark{background-color:transparent !important;background-image:linear-gradient(#C8F53C,#C8F53C) !important;background-repeat:no-repeat !important;background-position:0 0 !important}
  .js [data-anim=hero] .mark{animation:hwipe .9s var(--e) .55s both}
  .js #mock{opacity:0;transform:translateY(48px);animation:hmock 1.1s var(--e) .45s forwards}
  .js [data-bars] > span{transform:scaleY(0);transform-origin:50% 100%;animation:hbar .8s var(--e) forwards;animation-delay:calc(1s + var(--i, 0) * 28ms)}
  /* the rest: rises into view; marks wipe in, bars fill, the chat writes */
  .js [data-reveal]{opacity:0;transform:translateY(28px);transition:opacity .7s var(--e) var(--d,0ms),transform .8s var(--e) var(--d,0ms)}
  .js [data-reveal="fade"]{transform:none}
  .js [data-reveal].in{opacity:1;transform:none}
  .js [data-reveal="fade"].in{transform:revert-layer}
  .js [data-reveal] .mark{background-size:0% 100% !important;transition:background-size .9s var(--e) calc(var(--d,0ms) + .25s)}
  .js [data-reveal].in .mark{background-size:100% 100% !important}
  .js [data-bar]{transform:scaleX(0);transform-origin:0 50%;transition:transform 1.1s var(--e) calc(var(--d,0ms) + .2s + var(--i, 0) * 90ms)}
  .js .in [data-bar]{transform:none}
  .js [data-seq] > *{opacity:0;transform:translateY(10px) scale(.98);transform-origin:0 100%}
  .js .in [data-seq] > *{animation:hmsg .5s var(--e) forwards;animation-delay:calc(.3s + var(--i, 0) * .45s)}
}
@keyframes hup{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}
@keyframes hwipe{from{background-size:0% 100%}to{background-size:100% 100%}}
@keyframes hmock{to{opacity:1;transform:none}}
@keyframes hbar{to{transform:none}}
@keyframes hmsg{to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){*,*::after{animation:none !important;transition:none !important;scroll-behavior:auto !important}}
"""

HEAD = """<!DOCTYPE html>
<html lang="{LANG}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{TITLE}</title>
<meta name="description" content="{DESC}">
<meta property="og:type" content="website">
<meta property="og:title" content="{TITLE}">
<meta property="og:description" content="{DESC}">
<meta property="og:image" content="https://caypoh23.github.io/hisob/icons/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F4F4F6" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0B0B0D" media="(prefers-color-scheme: dark)">
<link rel="alternate" hreflang="ru" href="https://caypoh23.github.io/hisob/">
<link rel="alternate" hreflang="uz" href="https://caypoh23.github.io/hisob/uz/">
{ICONS}
<script>
// Old cabinet links (/hisob/#home, #finance…) open the cabinet. The landing itself always shows; for someone already
// connected its buttons say «Открыть кабинет».
(function () {{
  try {{
    document.documentElement.classList.add('js');
    var tok = localStorage.getItem('hisob.token'), h = location.hash;
    if (/^#(home|orders|products|product\\/|stock|finance|drill\\/|ads|returns|settings|ai)/.test(h)) {{ location.replace('{APP}' + h); return; }}
    var t = localStorage.getItem('hisob.theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    if (tok) document.documentElement.dataset.in = '1';
  }} catch (e) {{}}
}})();
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap">
<link rel="preload" href="{FONTS}unbounded-{HERO}-900.woff2" as="font" type="font/woff2" crossorigin>
<style>
{CSS}
</style>
</head>
<body>
"""

TAIL = r"""
<script>
// A visitor who is already connected gets a button to the cabinet instead of «connect».
if (document.documentElement.dataset.in) document.querySelectorAll('[data-cta]').forEach(function (a) {{ a.lastChild.textContent = '{OPEN}'; }});
(function () {{
  var d = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mock = document.getElementById('mock'), tiltEl = mock && mock.querySelector('[style*="--tilt"]');
  // header glass and the mock-up straightening as it comes up the screen
  var ticking = false, pending = [], io = null;
  function frame() {{
    ticking = false;
    // anything the page has already scrolled past (a fast fling, a jump to an anchor) is shown, not left waiting
    if (pending.length) pending.slice().forEach(function (el) {{ if (el.getBoundingClientRect().top < innerHeight * 0.9) reveal(el); }});
    d.classList.toggle('scrolled', scrollY > 24);
    if (tiltEl && !still) {{
      var r = mock.getBoundingClientRect(), p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight * 0.85)));
      tiltEl.style.setProperty('--tilt', (8 * (1 - p)).toFixed(2) + 'deg');
    }}
  }}
  addEventListener('scroll', function () {{ if (!ticking) {{ ticking = true; requestAnimationFrame(frame); }} }}, {{ passive: true }});
  addEventListener('resize', frame); frame();
  // numbers count up once, in the page's own format (no-break spaces, comma, minus sign)
  function count(el) {{
    var t = el.textContent, m = t.match(/^([\u2212-]?)([\d\s\u00a0]+)(?:,(\d+))?(.*)$/);
    if (!m || still) return;
    var sep = (m[2].match(/[\s\u00a0]/) || ['\u00a0'])[0], dec = m[3] ? m[3].length : 0;
    var target = parseFloat(m[2].replace(/[\s\u00a0]/g, '') + (dec ? '.' + m[3] : '')), t0 = performance.now(), dur = 1400;
    function fmt(v) {{ var s = v.toFixed(dec).split('.'); return m[1] + s[0].replace(/\B(?=(\d{{3}})+(?!\d))/g, sep) + (dec ? ',' + s[1] : '') + m[4]; }}
    (function step(now) {{ var k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(target * e); if (k < 1) requestAnimationFrame(step); else el.textContent = t; }})(t0);
  }}
  // the order of things inside a group
  document.querySelectorAll('[data-bars] > span, [data-seq] > *').forEach(function (el) {{ el.style.setProperty('--i', [].indexOf.call(el.parentNode.children, el)); }});
  document.querySelectorAll('[data-bar]').forEach(function (el) {{ var row = el.closest('div[style*="grid"]') || el.parentNode; var list = row.parentNode ? [].filter.call(row.parentNode.children, function (c) {{ return c.querySelector && c.querySelector('[data-bar]'); }}) : []; el.style.setProperty('--i', Math.max(0, list.indexOf(row))); }});
  var heroCount = document.querySelector('#mock [data-count]');
  if (heroCount) setTimeout(function () {{ count(heroCount); }}, 1000);
  var items = document.querySelectorAll('[data-reveal]');
  if (still || !('IntersectionObserver' in window)) {{ [].forEach.call(items, function (el) {{ el.classList.add('in'); }}); return; }}
  [].forEach.call(items, function (el) {{
    var sibs = [].filter.call(el.parentNode.children, function (c) {{ return c.hasAttribute('data-reveal'); }});
    el.style.setProperty('--d', Math.min(sibs.indexOf(el), 5) * 90 + 'ms');
  }});
  function reveal(el) {{
    var i = pending.indexOf(el); if (i < 0) return;
    pending.splice(i, 1); el.classList.add('in'); io.unobserve(el);
    [].forEach.call(el.querySelectorAll('[data-count]'), function (c) {{ if (c !== heroCount) setTimeout(function () {{ count(c); }}, 200); }});
  }}
  io = new IntersectionObserver(function (es) {{ es.forEach(function (e) {{ if (e.isIntersecting) reveal(e.target); }}); }}, {{ rootMargin: '0px 0px -10% 0px', threshold: 0 }});
  pending = [].slice.call(items);
  pending.forEach(function (el) {{ io.observe(el); }});
}})();
</script>
</body>
</html>
"""

META = {
    'ru': dict(TITLE='Hisob — чистая прибыль для продавцов Uzum', OPEN='Открыть кабинет',
               DESC='Hisob считает, сколько вы реально заработали на Uzum: после комиссии, логистики, хранения, возвратов, рекламы и закупки. По каждому товару. Подключение за минуту по API-ключу.'),
    'uz': dict(TITLE='Hisob — Uzum sotuvchilari uchun sof foyda', OPEN='Kabinetni ochish',
               DESC='Hisob Uzumda haqiqatda qancha ishlaganingizni hisoblaydi: komissiya, logistika, saqlash, qaytarishlar, reklama va xariddan keyin. Har bir tovar boʻyicha. API kalit bilan bir daqiqada ulanadi.'),
}


def translate(html, table):
    """Replaces every text node (and aria-label/alt/title) by its Uzbek version; stops on anything untranslated."""
    missing = []

    def tr(text):
        key = ' '.join(text.split())
        if not key or not re.search(r'[А-Яа-яЁё]', key):
            return text
        if key not in table:
            missing.append(key)
            return text
        lead = text[:len(text) - len(text.lstrip())]
        tail = text[len(text.rstrip()):]
        return lead + table[key] + tail

    out, pos = [], 0
    for m in re.finditer(r'<(style|script)\b.*?</\1>|<[^>]+>', html, flags=re.S):
        out.append(tr(html[pos:m.start()]))
        tag = m.group(0)
        if not tag.startswith(('<style', '<script')):
            tag = re.sub(r'\b(aria-label|alt|title|placeholder)="([^"]*)"', lambda a: f'{a.group(1)}="{tr(a.group(2))}"', tag)
        out.append(tag)
        pos = m.end()
    out.append(tr(html[pos:]))
    return ''.join(out), sorted(set(missing))


def brand(page, up):
    """The logo of tools/brand/build.py in place of the design's «hi» tile: the mark without a tile and the drawn word."""
    word = open(os.path.join(ROOT, 'tools/brand/word.path')).read().strip()
    free = lambda h: (f'<svg aria-hidden="true" height="{h}" width="{h * .9:.1f}" viewBox="7 6 18 20" style="flex: none; display: block; fill: var(--k1)"><rect x="7" y="6" width="5" height="20" rx=".9"></rect>'
                      '<rect x="20" y="14" width="5" height="12" rx=".9"></rect><circle cx="16" cy="17.25" r="3.25" style="fill: var(--bead)"></circle></svg>')
    name = lambda h: (f'<svg role="img" aria-label="Hisob" height="{h}" width="{h * 3.962:.1f}" viewBox="0 -846 3350 860" style="flex: none; display: block; fill: var(--k1); overflow: visible"><path d="{word}"></path>'
                      '<circle cx="917.5" cy="-726" r="119.5"></circle></svg>')
    tile = (r'<span style="width: (?:37|34)px; height: (?:37|34)px; flex: none; border-radius: 1[01]px; background: var\(--k3\); display: flex; align-items: center; justify-content: center">'
            r'<svg width="2[24]" height="2[24]" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2\.5".*?</svg></span>')
    both = r'<span style="display: flex; align-items: center; gap: 10px">' + tile + r'<span style="font-size: 2([24])px; font-weight: 800; letter-spacing: -0\.03em; color: var\(--k1\)">hisob</span></span>'
    page, n = re.subn(both, lambda m: (lambda h: f'<span style="display: flex; align-items: flex-end; gap: 9px">{free(h)}{name(h)}</span>')(27 if m[1] == '4' else 24), page)
    page, k = re.subn(tile, free(24), page)
    if (n, k) != (2, 1):
        raise SystemExit(f'the logo was found {n} + {k} times, not 2 + 1: the design has changed')
    # the assistant and the ribbon: Hisob's own sign and bead instead of the star that every AI product has
    star = r'<svg width="%s" height="%s" viewBox="0 0 24 24" fill="#C8F53C" aria-hidden="true" style="flex: none"><path d="M12 2l2\.2 6\.6L21 11l-6\.8 2\.4L12 20l-2\.2-6\.6L3 11l6\.8-2\.4z"></path></svg>'
    orb = r'<span style="width: (28|42)px; height: \1px; flex: none; border-radius: 50%; background: #2563EB; box-shadow: 0 0 0 3px rgba\(96,150,255,0\.18\); display: flex; align-items: center; justify-content: center">\s*' + star % ('(?:16|24)', '(?:16|24)') + r'\s*</span>'
    plate = lambda px: (f'<span style="width: {px}px; height: {px}px; flex: none; border-radius: 50%; background: #0B0B0D; display: flex; align-items: center; justify-content: center"><svg aria-hidden="true" height="{px // 2}" width="{px * .45:.1f}" viewBox="7 6 18 20" fill="#fff">'
                        '<rect x="7" y="6" width="5" height="20" rx=".9"></rect><rect x="20" y="14" width="5" height="12" rx=".9"></rect><circle cx="16" cy="17.25" r="3.25" fill="#C8F53C"></circle></svg></span>')
    badge = r'color: var\(--k7\); background: var\(--k8\); border-radius: 999px; padding: 6px 16px 6px 6px">' + orb
    page, b = re.subn(badge, 'color: var(--k1); background: var(--k12); box-shadow: inset 0 0 0 1px var(--k14); border-radius: 999px; padding: 9px 16px 9px 14px"><span style="width: 10px; height: 10px; flex: none; border-radius: 50%; background: var(--bead)"></span>', page)
    page, o = re.subn(orb, lambda m: plate(int(m[1])), page)
    page, r = re.subn(star % (26, 26), '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="flex: none"><circle cx="6" cy="6" r="6" fill="currentColor"></circle></svg>', page)
    # the dots of «Ё» stay inside the highlight
    page = re.sub(r'(<span class="mark" style="[^"]*?)padding: 0 0\.18em;([^"]*">[^<]*ё)', r'\1padding: 0.12em 0.18em 0;\2', page)
    if (b, o, r) != (1, 2, 12):
        raise SystemExit(f'star signs replaced: {b} + {o} + {r}, not 1 + 2 + 12: the design has changed')
    page = page.replace('width: 40px; height: 40px; border-radius: 20px; display: flex; align-items: center; justify-content: center; background: #C8F53C', 'width: 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; background: #C8F53C')
    page = page.replace(':root{--k0:#F4F4F6;', ':root{--bead:#A3DA00;--k0:#F4F4F6;').replace('{--k0:#0B0B0D;', '{--bead:#C8F53C;--k0:#0B0B0D;')
    return page.replace('{ICONS}', f'<link rel="icon" href="{up}icons/32.png" sizes="32x32" type="image/png">\n<link rel="icon" href="{up}icons/favicon.svg" type="image/svg+xml">\n'
                        f'<link rel="apple-touch-icon" href="{up}icons/180.png">\n<link rel="manifest" href="{up}manifest.webmanifest">')


def main():
    light = open(os.path.join(HERE, 'Landing3L.dc.html')).read()
    dark = open(os.path.join(HERE, 'Landing3.dc.html')).read()
    merged, vars_css, _ = theme.merge(light, dark)
    body, design_css = body_of(merged)
    body = motion(edits(body))
    css = FONT_FACES + vars_css + design_css + EXTRA_CSS
    paths = {'ru': dict(APP='app.html', RU='./', UZ='uz/', FONTS='fonts/', HERO='cyrillic'), 'uz': dict(APP='../app.html', RU='../', UZ='./', FONTS='../fonts/', HERO='latin')}
    uz_table = json.load(open(os.path.join(HERE, 'uz.json')))
    for lang in ('ru', 'uz'):
        p = paths[lang]
        page = HEAD.format(ICONS='{ICONS}', LANG=lang, CSS=css, APP=p['APP'], FONTS=p['FONTS'], HERO=p['HERO'], **{k: v for k, v in META[lang].items() if k != 'OPEN'}) + body + TAIL.format(OPEN=META[lang]['OPEN'])
        for k, v in p.items():
            page = page.replace('{' + k + '}', v)
        page = page.replace('{CALC}', p['APP'].replace('app.html', 'calc.html'))
        if lang == 'uz':
            page = page.replace('<span class="soon">скоро</span>', '<span class="soon">tez kunda</span>')
            page = page.replace('<span class="eg">пример</span>', '<span class="eg">misol</span>')
            page, missing = translate(page, uz_table)
            if missing:
                json.dump(missing, open('/tmp/uz_missing.json', 'w'), ensure_ascii=False, indent=1)
                raise SystemExit(f'{len(missing)} texts have no Uzbek translation (list in /tmp/uz_missing.json)')
            # the language switch: Uzbek is current
            page = page.replace('data-lang="ru" style="padding: 6px 12px; border-radius: 15px; background: var(--k37); color: var(--k1);', 'data-lang="ru" style="padding: 6px 12px; color: var(--k5);', 1)
            page = page.replace('data-lang="uz" style="padding: 6px 12px; color: var(--k5);', 'data-lang="uz" style="padding: 6px 12px; border-radius: 15px; background: var(--k37); color: var(--k1);', 1)
            page = page.replace('>O‘zbekcha</a>', '>Русский</a>').replace('href="./" hreflang="uz" lang="uz" style="color', 'href="../" hreflang="ru" lang="ru" style="color', 1)
        page = brand(page, '' if lang == 'ru' else '../')
        out = os.path.join(ROOT, 'index.html' if lang == 'ru' else 'uz/index.html')
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w').write(page)
        print(lang, out, len(page))


if __name__ == '__main__':
    main()
