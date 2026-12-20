const http = require('http');
const fs = require('fs');
const path = require('path');
const { CATEGORIES, CATALOG } = require('./catalog');

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = String(process.env.ADMIN_CHAT_ID || '6797877674').trim();
const WEBAPP_URL = process.env.WEBAPP_URL;
const SHOP_NAME = process.env.SHOP_NAME || 'Vape Classic';
const API_URL = (process.env.API_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const PORT = Number(process.env.PORT || 3000);
const STOCK_FILE = process.env.STOCK_FILE || path.join(__dirname, 'data', 'stock.json');

const LINE = '━━━━━━━━━━━━━━━━━━';
const FREE_SHIP = 3000;
const SHIP_PRICE = 300;

let API = '';
let offset = 0;
let botId = 0;
let botUsername = process.env.BOT_USERNAME || '';
let stopping = false;
let httpServer = null;

/* ---------- helpers ---------- */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function tgUrl(method) {
  if (!API) API = `https://api.telegram.org/bot${BOT_TOKEN}`;
  return `${API}/${method}`;
}

function webappUrl() {
  if (!API_URL) return WEBAPP_URL;
  try {
    const u = new URL(WEBAPP_URL);
    u.searchParams.set('api', API_URL);
    return u.toString();
  } catch (e) {
    return WEBAPP_URL;
  }
}

function money(n) {
  return Number(n || 0).toLocaleString('ru-RU') + ' ₽';
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function promoTag(tag) {
  const t = String(tag || '').trim();
  if (!t || t.indexOf('₽') !== -1) return '';
  return ' · <b>' + esc(t) + '</b>';
}

function categoryOf(key) {
  return CATEGORIES.find((c) => c.key === key) || null;
}

function categoryProducts(key) {
  return CATALOG[key] || [];
}

function findProduct(id) {
  for (const cat of CATEGORIES) {
    for (const it of CATALOG[cat.key] || []) {
      if (it.id === id) return Object.assign({ cat: cat.key }, it);
    }
  }
  return null;
}

function productCount() {
  return CATEGORIES.reduce((sum, cat) => sum + (CATALOG[cat.key] || []).length, 0);
}

/* ---------- shared stock (sold ids) ---------- */

let stockSold = null;

function stockLoad() {
  if (stockSold) return stockSold;
  try {
    const raw = JSON.parse(fs.readFileSync(STOCK_FILE, 'utf8'));
    stockSold = Array.isArray(raw.sold) ? raw.sold.filter((id) => typeof id === 'string') : [];
  } catch (e) {
    stockSold = [];
  }
  return stockSold;
}

function stockSave() {
  const dir = path.dirname(STOCK_FILE);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = STOCK_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ sold: stockSold, updated: Date.now() }), 'utf8');
    fs.renameSync(tmp, STOCK_FILE);
  } catch (e) {
    console.error('stock save failed:', e.message);
  }
}

function stockMarkSold(ids) {
  const sold = stockLoad();
  let changed = false;
  for (const id of ids) {
    if (typeof id === 'string' && sold.indexOf(id) === -1) {
      sold.push(id);
      changed = true;
    }
  }
  if (changed) stockSave();
  return sold;
}

function isSold(id) {
  return stockLoad().indexOf(id) !== -1;
}

function stockLeftCount() {
  const sold = stockLoad();
  return productCount() - CATEGORIES.reduce(
    (sum, cat) => sum + (CATALOG[cat.key] || []).filter((it) => sold.indexOf(it.id) !== -1).length,
    0
  );
}

/* ---------- telegram api ---------- */

async function call(method, payload, quiet) {
  try {
    const res = await fetch(tgUrl(method), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok && !quiet) console.error(method, 'failed:', JSON.stringify(data));
    return data;
  } catch (e) {
    if (!quiet) console.error(method, 'network error:', e && e.message ? e.message : e);
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

async function answerCallback(q, text, showAlert) {
  const payload = { callback_query_id: q.id };
  if (text) payload.text = String(text).slice(0, 200);
  if (showAlert) payload.show_alert = true;
  await call('answerCallbackQuery', payload, true);
}

async function send(chatId, text, keyboard) {
  return call('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: keyboard
  });
}

async function editOrSend(chatId, messageId, text, keyboard) {
  if (messageId) {
    const res = await call(
      'editMessageText',
      {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: keyboard
      },
      true
    );
    if (res.ok) return res;
    if (res.description && /message is not modified/i.test(res.description)) return res;
    console.error('editMessageText failed:', JSON.stringify(res));
  }
  return send(chatId, text, keyboard);
}

/* ---------- keyboards ---------- */

function shopButton() {
  return { text: '🛍  Открыть магазин', web_app: { url: webappUrl() } };
}

function menuButton() {
  return { text: '⬅️  В меню', callback_data: 'menu' };
}

function chunk2(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

function categoryButtons(exceptKey) {
  return CATEGORIES.filter((c) => c.key !== exceptKey).map((c) => ({
    text: `${c.emoji} ${c.title}`,
    callback_data: 'cat:' + c.key
  }));
}

function mainMenuKeyboard() {
  const info = [
    { text: '🎟 Промокод', callback_data: 'info:promo' },
    { text: '🚚 Доставка', callback_data: 'info:delivery' },
    { text: '💳 Оплата', callback_data: 'info:pay' },
    { text: 'ℹ️ О магазине', callback_data: 'info:about' }
  ];
  return {
    inline_keyboard: [[shopButton()], ...chunk2(categoryButtons().concat(info))]
  };
}

function catalogKeyboard(currentKey) {
  const rows = [[shopButton()]];
  const available = currentKey ? categoryProducts(currentKey).filter((it) => !isSold(it.id)) : [];
  for (const it of available) {
    const name = it.name.length > 40 ? it.name.slice(0, 39) + '…' : it.name;
    rows.push([{ text: `${name} — ${money(it.price)}`, callback_data: 'item:' + it.id }]);
  }
  rows.push(...chunk2(categoryButtons(currentKey)), [menuButton()]);
  return { inline_keyboard: rows };
}

function backKeyboard(extraRows) {
  return {
    inline_keyboard: [[shopButton()], ...(extraRows || []), [menuButton()]]
  };
}

function itemKeyboard(product) {
  const cat = categoryOf(product.cat);
  const rows = [[shopButton()]];
  const nav = [];
  if (cat) nav.push({ text: `◀️ ${cat.emoji} ${cat.title}`, callback_data: 'cat:' + cat.key });
  nav.push(menuButton());
  rows.push(nav);
  return { inline_keyboard: rows };
}

/* ---------- texts ---------- */

function welcomeText(from) {
  const name = from && from.first_name ? esc(from.first_name) : 'друг';
  return [
    '<b>VAPE CLASSIC</b>',
    '<i>вейп-магазин нового формата</i>',
    LINE,
    '',
    `Привет, <b>${name}</b>! 👋`,
    '',
    'Одноразки, жидкости, снюс, устройства и комплекты — <b>500+ вкусов</b> и быстрая доставка по городу.',
    '',
    '📦 Бесплатная доставка от 3 000 ₽',
    '⚡️ Свежие вкусы каждый день',
    '🔞 Только для совершеннолетних',
    '',
    '🎁 Промокод на первый заказ: <code>NewVAPE</code> — скидка 10%',
    '',
    '<i>Выберите раздел ниже или откройте мини-приложение.</i>'
  ].join('\n');
}

function catalogText(key) {
  const cat = categoryOf(key);
  if (!cat) return welcomeText(null);
  const available = categoryProducts(key).filter((it) => !isSold(it.id));
  const lines = [`<b>${cat.emoji} ${esc(cat.title)}</b>`];
  if (!available.length) {
    lines.push(LINE, '', '<i>В этом разделе пока всё продано — загляните позже.</i>');
    return lines.join('\n');
  }
  lines.push(`<i>В наличии: ${available.length} ${plural(available.length, 'позиция', 'позиции', 'позиций')}</i>`, LINE, '');
  const rows = available.map((it) => {
    const price = it.old
      ? `<b>${money(it.price)}</b>  <s>${money(it.old)}</s>`
      : `<b>${money(it.price)}</b>`;
    return `▪️ <b>${esc(it.name)}</b>${promoTag(it.tag)}\n     <i>${esc(it.sub)}</i> · ${price}`;
  });
  lines.push(rows.join('\n\n'), '', '<i>Нажмите на товар под сообщением, чтобы посмотреть подробнее. Фото, корзина и оформление — в мини-приложении.</i>');
  return lines.join('\n');
}

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function itemText(product) {
  const cat = categoryOf(product.cat);
  const price = product.old
    ? `<b>${money(product.price)}</b>  <s>${money(product.old)}</s>`
    : `<b>${money(product.price)}</b>`;
  const lines = [
    `<b>${esc(product.name)}</b>`,
    `<i>${esc(product.sub)}</i>${cat ? ' · ' + esc(cat.title) : ''}`,
    LINE,
    '',
    `Цена: ${price}`
  ];
  if (product.tag && product.old) lines.push(`Акция: <b>${esc(product.tag)}</b>`);
  else if (product.tag) lines.push(`Метка: <b>${esc(product.tag)}</b>`);
  lines.push('', '<i>Чтобы заказать — откройте мини-приложение, положите товар в корзину и оформите заказ.</i>');
  return lines.join('\n');
}

function infoText(key) {
  const app = esc(webappUrl());
  switch (key) {
    case 'delivery':
      return [
        '<b>Доставка</b>',
        LINE,
        '',
        '🚀 Быстрая доставка по городу',
        '📦 От 3 000 ₽ — бесплатно, иначе 300 ₽',
        '🕙 Ежедневно <b>10:00 — 22:00</b>',
        '🏬 Самовывоз — <b>ул. Бабича, 17к2</b>',
        '',
        '<i>Курьер свяжется с вами перед выездом. При оформлении в мини-приложении можно выбрать доставку или самовывоз и удобное время.</i>'
      ].join('\n');
    case 'pay':
      return [
        '<b>Оплата</b>',
        LINE,
        '',
        '💳 Картой онлайн или курьеру',
        '💵 Наличными при получении',
        '📱 Переводом по СБП',
        '',
        '🎁 Промокод <code>NewVAPE</code> — <b>−10%</b> на первый заказ'
      ].join('\n');
    case 'promo':
      return [
        '🎁 <b>Промокод на первый заказ</b>',
        LINE,
        '',
        'Скидка <b>−10%</b> по коду:',
        '',
        '<code>NewVAPE</code>',
        '',
        '<i>Откройте мини-приложение, введите код в корзине или нажмите «Промокод −10%» на главной — скидка применится к заказу.</i>'
      ].join('\n');
    case 'about':
    default:
      return [
        '<b>О магазине</b>',
        LINE,
        '',
        `${esc(SHOP_NAME)} — вейп-шоп с проверенным ассортиментом:`,
        '',
        '✔️ только оригинальные устройства',
        '✔️ 500+ вкусов в наличии',
        '✔️ обмен брака в день обращения',
        '✔️ помощь с выбором 24/7',
        '',
        `🌐 <a href="${app}">Мини-приложение</a>`,
        '',
        '<i>Продажа несовершеннолетним запрещена. 18+</i>'
      ].join('\n');
  }
}

function helpText() {
  return [
    '<b>Помощь</b>',
    LINE,
    '',
    '/start — главное меню',
    '/catalog — каталог',
    '/profile — профиль и промокод',
    '/id — узнать свой chat id',
    '/help — эта справка',
    '',
    '<i>Заказ оформляется в мини-приложении.</i>'
  ].join('\n');
}

function profileText(from) {
  const uname = from.username ? '@' + esc(from.username) : 'не указан';
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'друг';
  return [
    '👤 <b>Профиль</b>',
    LINE,
    '',
    `<b>${esc(name)}</b>`,
    `🔗 ${uname}`,
    `🆔 <code>${from.id}</code>`,
    '',
    '🎁 Промокод на первый заказ: <code>NewVAPE</code>',
    '',
    '<i>История заказов и активация промокодов — в мини-приложении.</i>'
  ].join('\n');
}

/* ---------- orders ---------- */

function safeItems(order) {
  const items = Array.isArray(order && order.items) ? order.items : [];
  const out = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const qty = Math.max(1, Math.floor(Number(it.qty) || 1));
    const price = Math.max(0, Number(it.price) || 0);
    out.push({
      id: typeof it.id === 'string' ? it.id : '',
      name: String(it.name || 'Товар'),
      qty,
      price
    });
  }
  return out;
}

function orderNumbers(order, items) {
  const goods = Number.isFinite(Number(order.subtotal))
    ? Number(order.subtotal)
    : items.reduce((s, it) => s + it.price * it.qty, 0);
  const discount = Math.max(0, Number(order.discount) || 0);
  const afterDiscount = Math.max(0, goods - discount);
  const shipGiven = order.ship !== null && order.ship !== undefined && Number.isFinite(Number(order.ship));
  let ship;
  if (shipGiven) ship = Math.max(0, Number(order.ship));
  else if (order.delivery && order.delivery.mode === 'pickup') ship = 0;
  else ship = afterDiscount >= FREE_SHIP ? 0 : SHIP_PRICE;
  const total = shipGiven && Number.isFinite(Number(order.total))
    ? Number(order.total)
    : afterDiscount + ship;
  return { subtotal: goods, discount, ship, total };
}

function shipLabel(ship, order) {
  if (order && order.delivery && order.delivery.mode === 'pickup') return 'бесплатно (самовывоз)';
  return ship ? money(ship) : 'бесплатно';
}

function orderSummary(order) {
  const items = safeItems(order);
  const { subtotal, discount, ship, total } = orderNumbers(order, items);
  const rows = items.map(
    (it) => `▪️ ${esc(it.name)}\n     ${it.qty} × ${money(it.price)} = <b>${money(it.price * it.qty)}</b>`
  );
  const lines = [
    '<b>Ваш заказ</b>',
    LINE,
    '',
    rows.join('\n\n'),
    '',
    LINE,
    `Товары: <b>${money(subtotal)}</b>`
  ];
  if (discount > 0) {
    lines.push(`Скидка${order.promo ? ' (' + esc(order.promo) + ')' : ''}: <b>−${money(discount)}</b>`);
  }
  lines.push(`Доставка: <b>${shipLabel(ship, order)}</b>`);
  const d = order.delivery || null;
  if (d) {
    const title = d.mode === 'pickup' ? '🏬 Самовывоз' : '🚚 Доставка курьером';
    lines.push(`${title}: <b>${esc(d.place || '—')}</b>`);
    lines.push(`🗓 Дата и время: <b>${esc(d.dateLabel || d.date || '—')}</b> в <b>${esc(d.time || '—')}</b>`);
  }
  lines.push(`Итого: <b>${money(total)}</b>`);
  lines.push('');
  lines.push('<i>Мы свяжемся с вами для подтверждения.</i>');
  return lines.join('\n');
}

function adminOrder(order, from) {
  const u = from && typeof from === 'object' ? from : {};
  const user = [u.first_name, u.last_name].filter(Boolean).join(' ') || 'без имени';
  const username = u.username ? '@' + u.username : 'нет';
  const userId = Number(u.id) || 0;
  const items = safeItems(order);
  const { subtotal, discount, ship, total } = orderNumbers(order, items);
  const count = items.reduce((s, it) => s + it.qty, 0);
  const rows = items.map(
    (it) => `▪️ ${esc(it.name)}\n     ${it.qty} × ${money(it.price)} = <b>${money(it.price * it.qty)}</b>`
  );
  const lines = [
    '🛒 <b>НОВЫЙ ЗАКАЗ</b>',
    LINE,
    '',
    `👤 <b>${esc(user)}</b>`,
    `🔗 ${esc(username)}`,
    `🆔 <code>${userId || '—'}</code>`,
    '',
    rows.join('\n\n'),
    '',
    LINE
  ];
  if (discount > 0) {
    lines.push(`🎁 Промокод: <b>${esc(order.promo || '—')}</b> (−${money(discount)})`);
  }
  lines.push(`💵 Товары: <b>${money(subtotal)}</b>`);
  lines.push(`💰 <b>Итого: ${money(total)}</b> · ${count} ${plural(count, 'товар', 'товара', 'товаров')}`);
  lines.push(`🚚 Доставка: ${shipLabel(ship, order)}`);
  if (order.delivery) {
    const d = order.delivery;
    lines.push(d.mode === 'pickup'
      ? `🏬 Самовывоз: <b>${esc(d.place || '—')}</b>`
      : `📍 Адрес: <b>${esc(d.place || '—')}</b>`);
    lines.push(`🗓 Когда: <b>${esc(d.dateLabel || d.date || '—')}</b> в <b>${esc(d.time || '—')}</b>`);
  }
  lines.push('');
  lines.push(`🕐 ${new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК`);
  return lines.join('\n');
}

function adminKeyboard(userId) {
  const rows = [];
  if (userId) rows.push([{ text: '💬 Написать клиенту', url: `tg://user?id=${userId}` }]);
  rows.push([shopButton()]);
  return { inline_keyboard: rows };
}

/* ---------- admin notifications ---------- */

const notifiedOrders = new Map(); // order signature -> timestamp
const NOTIFY_DEDUPE_MS = 2 * 60 * 1000;

function orderSignature(order) {
  try {
    const items = safeItems(order).map((it) => `${it.id}x${it.qty}@${it.price}`).join(',');
    const u = order && order.user && typeof order.user === 'object' ? order.user : {};
    const d = order && order.delivery ? `${order.delivery.mode}|${order.delivery.date}|${order.delivery.time}|${order.delivery.place}` : '';
    return `${u.id || ''}|${items}|${order && order.total != null ? order.total : ''}|${d}`;
  } catch (e) {
    return '';
  }
}

function orderUser(order) {
  const u = order && order.user && typeof order.user === 'object' ? order.user : null;
  if (!u) return null;
  const id = Number(u.id) || 0;
  return {
    id,
    first_name: String(u.name || u.first_name || '').trim() || 'Клиент',
    username: typeof u.username === 'string' ? u.username : ''
  };
}

async function notifyAdminOrder(order, from) {
  if (!ADMIN_CHAT_ID) {
    console.error('ADMIN_CHAT_ID is not set — admin notification skipped');
    return { ok: false, error: 'no admin chat id' };
  }
  const sig = orderSignature(order);
  const now = Date.now();
  for (const [key, ts] of notifiedOrders) {
    if (now - ts > NOTIFY_DEDUPE_MS) notifiedOrders.delete(key);
  }
  if (sig && notifiedOrders.has(sig)) return { ok: true, skipped: true };
  if (sig) notifiedOrders.set(sig, now);

  const res = await call('sendMessage', {
    chat_id: ADMIN_CHAT_ID,
    text: adminOrder(order, from),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: adminKeyboard(Number(from && from.id) || 0)
  });
  if (!res || !res.ok) {
    if (sig) notifiedOrders.delete(sig);
    console.error('admin notification failed:', JSON.stringify(res));
  }
  return res;
}

/* ---------- update handlers ---------- */

async function handleCallback(q) {
  const msg = q.message;
  const chatId = msg && msg.chat ? msg.chat.id : q.from && q.from.id;
  const messageId = msg && msg.message_id;
  const data = q.data || '';

  if (!chatId) {
    await answerCallback(q);
    return;
  }
  if (!data || data === 'noop') {
    await answerCallback(q);
    return;
  }

  if (data === 'menu') {
    await answerCallback(q);
    await editOrSend(chatId, messageId, welcomeText(q.from), mainMenuKeyboard());
    return;
  }

  if (data.startsWith('cat:')) {
    const key = data.slice(4);
    if (!categoryOf(key)) {
      await answerCallback(q, 'Раздел не найден');
      await editOrSend(chatId, messageId, welcomeText(q.from), mainMenuKeyboard());
      return;
    }
    await answerCallback(q);
    await editOrSend(chatId, messageId, catalogText(key), catalogKeyboard(key));
    return;
  }

  if (data.startsWith('item:')) {
    const product = findProduct(data.slice(5));
    if (!product) {
      await answerCallback(q, 'Товар не найден');
      await editOrSend(chatId, messageId, welcomeText(q.from), mainMenuKeyboard());
      return;
    }
    if (isSold(product.id)) {
      await answerCallback(q, 'Этот товар уже продан', true);
      await editOrSend(
        chatId,
        messageId,
        `<b>${esc(product.name)}</b>\n\n❌ Товар уже продан — выберите другой в каталоге.`,
        itemKeyboard(product)
      );
      return;
    }
    await answerCallback(q);
    await editOrSend(chatId, messageId, itemText(product), itemKeyboard(product));
    return;
  }

  if (data.startsWith('info:')) {
    await answerCallback(q);
    await editOrSend(chatId, messageId, infoText(data.slice(5)), backKeyboard());
    return;
  }

  await answerCallback(q, 'Кнопка устарела — откройте меню заново');
}

async function handleWebAppData(msg, chatId, from) {
  let order = null;
  try {
    order = JSON.parse(msg.web_app_data.data);
  } catch (e) {
    console.error('bad web_app_data', msg.web_app_data.data);
  }
  const items = order ? safeItems(order) : [];
  if (!order || !items.length) {
    await send(chatId, '⚠️ Не удалось прочитать заказ. Откройте магазин и попробуйте снова.', backKeyboard());
    return;
  }

  const ids = items.map((it) => it.id).filter((it) => it && findProduct(it));
  if (ids.length) stockMarkSold(ids);

  await notifyAdminOrder(order, from);

  await send(chatId, orderSummary(order), backKeyboard());
}

async function handleUpdate(update) {
  if (update.callback_query) {
    try {
      await handleCallback(update.callback_query);
    } catch (e) {
      console.error('callback error', e);
    }
    return;
  }

  const msg = update.message;
  if (!msg || !msg.chat) return;
  const chatId = msg.chat.id;
  const from = msg.from || msg.chat;
  const text = (msg.text || '').trim();

  if (msg.web_app_data) {
    try {
      await handleWebAppData(msg, chatId, from);
    } catch (e) {
      console.error('web_app_data error', e);
    }
    return;
  }

  const isPrivate = msg.chat.type === 'private';
  const cmdMatch = text.match(/^\/([a-zA-Z0-9_]+)(?:@([a-zA-Z0-9_]+))?(?:\s|$)/);
  if (cmdMatch && cmdMatch[2] && botUsername && cmdMatch[2].toLowerCase() !== botUsername.toLowerCase()) return;
  if (!isPrivate && !cmdMatch) {
    const mentioned = botUsername && text.toLowerCase().includes('@' + botUsername.toLowerCase());
    const replyToBot = msg.reply_to_message && msg.reply_to_message.from && msg.reply_to_message.from.id === botId;
    if (!mentioned && !replyToBot) return;
  }

  if (cmdMatch) {
    const cmd = cmdMatch[1].toLowerCase();
    if (cmd === 'start' || cmd === 'menu') {
      await send(chatId, welcomeText(from), mainMenuKeyboard());
      return;
    }
    if (cmd === 'catalog' || cmd === 'shop') {
      await send(chatId, catalogText('disposable'), catalogKeyboard('disposable'));
      return;
    }
    if (cmd === 'help') {
      await send(chatId, helpText(), mainMenuKeyboard());
      return;
    }
    if (cmd === 'id') {
      await send(chatId, `🆔 Ваш chat id: <code>${chatId}</code>`, backKeyboard());
      return;
    }
    if (cmd === 'profile') {
      await send(chatId, profileText(from), mainMenuKeyboard());
      return;
    }
    if (isPrivate) {
      await send(chatId, 'Не знаю такой команды. Вот что я умею:\n\n' + helpText(), mainMenuKeyboard());
    }
    return;
  }

  const key = text.toLowerCase().replace(/[^a-zа-яё0-9]/gi, '');
  if (key === 'каталог' || key === 'магазин' || key === 'shop') {
    await send(chatId, catalogText('disposable'), catalogKeyboard('disposable'));
    return;
  }
  if (key === 'профиль') {
    await send(chatId, profileText(from), mainMenuKeyboard());
    return;
  }
  if (key === 'newvape') {
    await send(chatId, infoText('promo'), backKeyboard());
    return;
  }
  if (key === 'помощь' || key === 'help') {
    await send(chatId, helpText(), mainMenuKeyboard());
    return;
  }

  if (isPrivate) {
    await send(chatId, 'Откройте магазин кнопкой ниже 👇', mainMenuKeyboard());
  }
}

/* ---------- stock http api ---------- */

function startApi() {
  httpServer = http.createServer((req, res) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store'
    };
    function json(code, body) {
      res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors));
      res.end(JSON.stringify(body));
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    const url = (req.url || '').split('?')[0];

    if (req.method === 'GET' && (url === '/' || url === '/health')) {
      json(200, { ok: true, service: 'vape-classic-bot', sold: stockLoad().length });
      return;
    }

    if (req.method === 'GET' && url === '/api/stock') {
      json(200, { sold: stockLoad() });
      return;
    }

    if (req.method === 'POST' && url === '/api/order') {
      let body = '';
      let tooBig = false;
      req.on('data', (chunk) => {
        if (tooBig) return;
        body += chunk;
        if (Buffer.byteLength(body, 'utf8') > 256 * 1024) {
          tooBig = true;
          json(413, { ok: false, error: 'too big' });
        }
      });
      req.on('end', () => {
        if (tooBig) return;
        let payload = null;
        try {
          payload = JSON.parse(body || '{}');
        } catch (e) {}
        const items = payload && Array.isArray(payload.items) ? payload.items : [];
        const ids = items
          .map((it) => (it && typeof it.id === 'string' ? it.id : null))
          .filter((id) => id && findProduct(id));
        if (!ids.length) {
          json(400, { ok: false, error: 'no items' });
          return;
        }
        const before = stockLoad();
        const unique = Array.from(new Set(ids));
        const rejected = unique.filter((id) => before.indexOf(id) !== -1);
        if (rejected.length) {
          json(200, { ok: false, sold: before.slice(), rejected });
          return;
        }
        const sold = stockMarkSold(unique);
        json(200, { ok: true, sold: sold.slice(), rejected: [] });
        notifyAdminOrder(payload, orderUser(payload)).catch((e) =>
          console.error('admin notify error:', e && e.message ? e.message : e)
        );
      });
      return;
    }

    json(404, { ok: false, error: 'not found' });
  });

  httpServer.on('error', (e) => console.error('api error:', e.message));
  httpServer.listen(PORT, () => console.log('Stock API on port ' + PORT + (API_URL ? ' (' + API_URL + ')' : '')));
}

/* ---------- polling ---------- */

async function poll() {
  while (!stopping) {
    try {
      const data = await call(
        'getUpdates',
        { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] },
        true
      );
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          if (stopping) break;
          try {
            await handleUpdate(update);
          } catch (e) {
            console.error('handleUpdate error', e);
          }
        }
      } else if (!data.ok) {
        console.error('getUpdates failed:', JSON.stringify(data));
        await sleep(3000);
      }
    } catch (e) {
      console.error('poll error', e && e.message ? e.message : e);
      await sleep(3000);
    }
  }
}

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log('Stopping (' + signal + ')');
  if (httpServer) {
    try { httpServer.close(); } catch (e) {}
  }
  setTimeout(() => process.exit(0), 300);
}

async function main() {
  if (!BOT_TOKEN) {
    console.error('BOT_TOKEN is not set');
    process.exit(1);
  }
  if (!WEBAPP_URL || !/^https:\/\//.test(WEBAPP_URL)) {
    console.error('WEBAPP_URL must be an https URL (GitHub Pages)');
    process.exit(1);
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  startApi();
  for (;;) {
    const me = await call('getMe', {});
    if (me.ok) {
      botId = me.result.id;
      botUsername = me.result.username || '';
      console.log('Bot started: @' + botUsername + ' (' + productCount() + ' товаров)');
      break;
    }
    console.error('getMe failed, retry in 5s...');
    await sleep(5000);
  }

  await call('setMyCommands', {
    commands: [
      { command: 'start', description: 'Главное меню' },
      { command: 'catalog', description: 'Каталог' },
      { command: 'profile', description: 'Профиль и промокод' },
      { command: 'help', description: 'Помощь' },
      { command: 'id', description: 'Мой chat id' }
    ]
  });

  await call('setChatMenuButton', {
    menu_button: { type: 'web_app', text: 'Магазин', web_app: { url: webappUrl() } }
  });

  await poll();
}

if (require.main === module) {
  main();
}

module.exports = {
  handleUpdate,
  handleCallback,
  setBotIdentity: (id, username) => { botId = id; botUsername = username || ''; },
  catalogText,
  itemText,
  infoText,
  welcomeText,
  orderSummary,
  adminOrder,
  notifyAdminOrder,
  mainMenuKeyboard,
  catalogKeyboard,
  itemKeyboard,
  findProduct,
  productCount,
  webappUrl,
  startApi,
  stopApi: () => { if (httpServer) { try { httpServer.close(); } catch (e) {} } }
};
