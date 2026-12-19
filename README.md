# Vape Classic — Telegram Mini App

Мини-приложение магазина вейпов + Telegram-бот для приёма заказов.

## Структура

- `index.html` — сайт мини-приложения (тёмный неоновый дизайн, каталог, корзина, избранное)
- `img/` — фотографии товаров `p1.jpg` … `p14.jpg` (если файла нет — рисуется SVG-заглушка)
- `bot/` — Telegram-бот (Node.js, без зависимостей)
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

## Общий сток (проданные товары)

Бот дополнительно поднимает HTTP API со списком проданных товаров, чтобы позиция
исчезала из каталога у всех покупателей сразу.

- `GET /api/stock` — `{ "sold": ["p1", "p25"] }`
- `POST /api/order` — `{ "items": [{ "id": "p1", "qty": 1 }] }`; атомарно помечает
  проданное и отвечает `{ "ok": true }` или `{ "ok": false, "rejected": ["p1"] }`,
  если позицию уже успели купить.
- Список хранится в `bot/data/stock.json` (в git не попадает).
- Бот сам добавляет `?api=<адрес>` к ссылке мини-аппа в кнопках, если задан
  `API_URL` (или Render подставляет `RENDER_EXTERNAL_URL`).
- Ассортимент по-прежнему живёт только в `index.html`; бот его не хранит.

Для общего стока бот должен работать как web-сервис (в `render.yaml` тип `web`),
а не как worker. Без `API_URL` мини-апп работает локально, как раньше.

Бот на GitHub Actions перезапускается каждые 6 часов (ограничение раннеров ~6 ч на job).
Для постоянной работы 24/7: [Render](https://render.com) → New → Blueprint → подключить репозиторий (см. `render.yaml`), задать `BOT_TOKEN`, `ADMIN_CHAT_ID`, `WEBAPP_URL`.
