# Vape Classic — Telegram Mini App

Мини-приложение магазина вейпов + Telegram-бот для приёма заказов.

## Структура

- `index.html` — сайт мини-приложения (светлая «редакционная» тема, каталог, корзина, избранное)
- `img/` — карточки товаров `p1.svg … p43.svg` и фото `hero.jpg`
- `bot/` — Telegram-бот + HTTP API общего стока (Node.js, без зависимостей)
  - `bot.js` — логика бота и API
  - `catalog.js` — каталог, сгенерированный из `index.html` (`node bot/sync-catalog.js`)
  - `test-bot.js` — проверки логики бота (`node bot/test-bot.js`)
- `.github/workflows/pages.yml` — автодеплой сайта на GitHub Pages
- `.github/workflows/bot.yml` — автозапуск бота через GitHub Actions
- `render.yaml` — альтернатива для 24/7 хостинга бота на Render

## Деплой

1. Репозиторий на GitHub (ветка `main`).
2. Settings → Pages → Source: **GitHub Actions**.
3. Settings → Secrets and variables → Actions:
   - Secret `BOT_TOKEN` — токен от [@BotFather](https://t.me/BotFather)
   - Secret `ADMIN_CHAT_ID` — ваш chat id (узнать: написать боту `/id`)
   - Variable `WEBAPP_URL` — `https://<user>.github.io/<repo>/`
4. У [@BotFather](https://t.me/BotFather): `/newapp` → выбрать бота → указать `WEBAPP_URL`.

## Что умеет бот

- `/start` (или `/menu`) — приветствие и главное меню: кнопка «Открыть магазин» (мини-апп),
  7 категорий каталога, промокод, доставка, оплата, о магазине.
- Каталог в чате: список позиций категории с ценами (проданные скрыты), у каждой категории —
  кнопки товаров; нажатие открывает карточку с ценой, скидкой и меткой.
- `/catalog` — каталог (одноразки), `/profile` — профиль и промокод, `/help` — справка, `/id` — chat id.
- `/orders` (`/myorders`) — последние заказы со статусами; `/cancel <номер>` — отменить заказ.
- Текстом: «каталог», «профиль», «помощь», `NewVAPE` — те же разделы.
- В группах отвечает только на команды `@VapeClassicbot`, упоминание или реплай.
- Заказ из мини-аппа (`web_app_data` или `POST /api/order`): сохраняется в реестре заказов,
  показывается клиенту и уходит админу (`ADMIN_CHAT_ID`) с кнопками «Написать клиенту»,
  «Открыть магазин», «Оплата получена / Не оплачено» (для переводов) и «Отменить заказ».
- Оплата переводом: клиент выбирает «Перевод» в оформлении, бот присылает реквизиты
  (`PAY_PHONE`, `PAY_BANK`, `PAY_NAME`, `PAY_NOTE`), клиент отправляет скриншот в чат —
  заказ переходит в «проверяем оплату», админ получает скриншот и подтверждает оплату.
- Отмена заказа: клиент — кнопкой в чате или в профиле мини-аппа (`POST /api/cancel`),
  админ — кнопкой в карточке заказа. Товары возвращаются в каталог.
- Статусы заказа: `new`, `awaiting_payment`, `payment_review`, `paid`, `cancelled`, `rejected`.
- Меню-кнопка чата с ботом ведёт в мини-приложение.
- Каталог в `bot/catalog.js` генерируется из `index.html`: после правок ассортимента —
  `node bot/sync-catalog.js` (CI проверяет синхронизацию).

## Общий сток и заказы (HTTP API)

Бот дополнительно поднимает HTTP API, чтобы проданные товары и статусы заказов были
общими для всех покупателей.

- `GET /api/stock` — `{ "sold": ["p1", "p25"] }`
- `GET /api/pay` — реквизиты для перевода (`phone`, `bank`, `name`, `note`)
- `POST /api/order` — заказ из мини-аппа; атомарно помечает проданное и отвечает
  `{ "ok": true, "orderId": "1001", "cancelToken": "…" }` или
  `{ "ok": false, "rejected": ["p1"] }`, если позицию уже успели купить. `payment`:
  `"cash"` (при получении) или `"transfer"` (перевод, статус `awaiting_payment`).
- `GET /api/orders/<id>?token=<cancelToken>` — статус заказа
  (`new`, `awaiting_payment`, `payment_review`, `paid`, `cancelled`, `rejected`).
- `POST /api/cancel` — `{ "id": "1001", "token": "…" }` — отмена заказа клиентом,
  товары возвращаются в каталог.
- Список хранится в `bot/data/stock.json` и `bot/data/orders.json` (в git не попадает).
- Бот сам добавляет `?api=<адрес>` к ссылке мини-аппа в кнопках, если задан
  `API_URL` (или Render подставляет `RENDER_EXTERNAL_URL`).
- Ассортимент по-прежнему живёт только в `index.html`; бот его не хранит.

Для общего стока бот должен работать как web-сервис (в `render.yaml` тип `web`),
а не как worker. Без `API_URL` мини-апп работает локально, как раньше.

Бот на GitHub Actions перезапускается каждые 6 часов (ограничение раннеров ~6 ч на job).
Для постоянной работы 24/7: [Render](https://render.com) → New → Blueprint → подключить репозиторий (см. `render.yaml`), задать `BOT_TOKEN`, `ADMIN_CHAT_ID`, `WEBAPP_URL`.
