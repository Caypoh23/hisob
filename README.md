# Hisob — кабинет продавца Uzum

Чистая прибыль, заказы, товары, возвраты и помощник на Claude Haiku — по API-ключу Uzum.

## Запуск на своём компьютере

1. В папке проекта создайте файл `.env` (образец — `.env.example`) и впишите ключ Anthropic:
   `ANTHROPIC_API_KEY=...` — без него всё работает, кроме помощника.
2. Дважды щёлкните `start.command` или выполните `python3 server.py`.
3. Откроется http://localhost:8787 — вставьте API-ключ Uzum (кабинет продавца → Настройки → Ключи API).

Зачем сервер: API Uzum не принимает запросы из браузера с чужих сайтов, а ключ Anthropic нельзя
отдавать в браузер. `server.py` отдаёт кабинет и пересылает запросы в Uzum и Anthropic. Нужен только Python 3.

## Онлайн-версия

Работает на https://caypoh23.github.io/hisob/ — посредник: Supabase Edge Function `hisob-proxy` в проекте Statura.

## Выкладка в интернет (GitHub Pages + Supabase)

1. Посредник — Supabase Edge Function из `supabase/functions/hisob-proxy`:
   ```
   supabase functions deploy hisob-proxy --no-verify-jwt
   supabase secrets set HISOB_ANTHROPIC_API_KEY=... HISOB_ALLOWED_ORIGINS=https://<логин>.github.io
   ```
2. Адрес функции (`https://<project-ref>.supabase.co/functions/v1/hisob-proxy`) впишите в `config.js`.
3. `./publish.sh` — создаст репозиторий в вашем GitHub и включит GitHub Pages.

## Что где

- `js/api.js` — запросы к Uzum Seller API (`api-seller.uzum.uz/api/seller-openapi`).
- `js/calc.js` — все расчёты: периоды, юнит-экономика, ABC, возвраты.
- `js/app.js` — страницы и действия: подтверждение заказов, смена цены, закупка из Excel.
- `js/chat.js` — помощник в стиле Telegram.
- Ключ Uzum хранится только в браузере (localStorage). Ключ Anthropic — только в `.env` или в секретах Supabase (`HISOB_ANTHROPIC_API_KEY`). `.env` не попадает в git.

## Лимиты Uzum

Uzum ограничивает число запросов в секунду и в день (заголовки `X-RateLimit-*`). Hisob ставит запросы в одну
очередь, подстраивает паузу под эти заголовки и повторяет запрос после ответа 429. Данные всех магазинов
загружаются один раз; переключение магазина запросов не делает.

## Посредник

`server.py` и `supabase/functions/hisob-proxy` пересылают в Uzum только нужные кабинету запросы: магазины, товары,
смена цены, заказы FBS/DBS и их подтверждение, продажи и расходы. Помощник отвечает только владельцам рабочего
ключа Uzum, не чаще 30 раз за 10 минут на ключ; модель и размер ответа задаёт посредник.

## Проверьте на своих данных

В «Подключения → Данные из Uzum» видны первые записи, которые вернул Uzum (без данных покупателей), и сколько
строк продаж удалось сопоставить с товарами. В строках продаж Uzum нет `skuId`, поэтому Hisob сопоставляет их
по коду продавца, затем по товару и названию SKU. Если цифры не сходятся с кабинетом Uzum — главное допущение
в `itemMoney()` в `js/calc.js`: `sellerPrice` — цена за штуку; `commission`, `logisticDeliveryFee` и
`sellerProfit` — суммы за строку; отменённые единицы (`cancelled`) не считаются проданными.

Дни и месяцы считаются по времени Ташкента (UTC+5), как в кабинете Uzum.
