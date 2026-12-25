const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CATEGORIES, CATALOG } = require('./catalog');

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = String(process.env.ADMIN_CHAT_ID || '6797877674').trim();
const WEBAPP_URL = process.env.WEBAPP_URL;
const SHOP_NAME = process.env.SHOP_NAME || 'Vape Classic';
const API_URL = (process.env.API_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const PORT = Number(process.env.PORT || 3000);
const STOCK_FILE = process.env.STOCK_FILE || path.join(__dirname, 'data', 'stock.json');
const ORDERS_FILE = process.env.ORDERS_FILE || path.join(__dirname, 'data', 'orders.json');
const SCHEDULE_FILE = process.env.SCHEDULE_FILE || path.join(__dirname, 'data', 'schedule.json');

const LINE = '━━━━━━━━━━━━━━━━━━';
const FREE_SHIP = 3000;
const SHIP_PRICE = 100;
const MAX_ORDERS = 500;
const MAX_ORDER_ITEMS = 5; // больше позиций в заказе — только через менеджера
const MAX_ORDERS_PER_DAY = 1; // максимум заказов на одного пользователя в сутки (по Москве)
const BONUS_EARN_PCT = 5;  // % от суммы заказа возвращается бонусами после доставки
const BONUS_MAX_PCT = 50;  // максимум, сколько заказа можно оплатить бонусами

const ADMIN_COMMAND = 'vapeadm1';
const TZ = 'Europe/Moscow';
const SCHEDULE_DAYS = 7;
const SLOT_TIMES = (() => {
  const out = [];
  for (let h = 9; h <= 21; h++) {
    for (let m = 0; m < 60; m += 30) {
      if (h === 21 && m > 0) continue;
      out.push((h < 10 ? '0' : '') + h + ':' + (m === 0 ? '00' : '30'));
    }
  }
  return out;
})();
const WEEKDAY_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WEEKDAY_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const PAY = {
  phone: process.env.PAY_PHONE || '+7 (900) 000-00-00',
  bank: process.env.PAY_BANK || 'Т-Банк',
  name: process.env.PAY_NAME || SHOP_NAME,
  note: process.env.PAY_NOTE || 'СБП или перевод по номеру телефона'
};
const PAY_PLACEHOLDER = !process.env.PAY_PHONE;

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
  try {
    const u = new URL(WEBAPP_URL);
    if (API_URL) u.searchParams.set('api', API_URL);
    // сброс кэша вебвью Telegram, чтобы мини-апп всегда открывался свежим
    u.searchParams.set('v', String(Date.now()).slice(-8));
    return u.toString();
  } catch (e) {
    return WEBAPP_URL;
  }
}

function money(n) {
  return Number(n || 0).toLocaleString('ru-RU') + ' ₽';
}

function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  if (d.length !== 11 || d[0] !== '7') return '';
  return '+' + d;
}

function phonePretty(raw) {
  const n = normPhone(raw);
  if (!n) return '';
  return `+7 (${n.slice(2, 5)}) ${n.slice(5, 8)}-${n.slice(8, 10)}-${n.slice(10, 12)}`;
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

function stockReleaseIfUnused(ids) {
  const held = new Set();
  for (const o of ordersLoad()) {
    if (!orderIsActive(o)) continue;
    for (const it of o.items || []) if (it && it.id) held.add(it.id);
  }
  const sold = stockLoad();
  let changed = false;
  for (const id of ids || []) {
    if (!id || held.has(id)) continue;
    const i = sold.indexOf(id);
    if (i !== -1) {
      sold.splice(i, 1);
      changed = true;
    }
  }
  if (changed) stockSave();
  return sold;
}

function stockLeftCount() {
  const sold = stockLoad();
  return productCount() - CATEGORIES.reduce(
    (sum, cat) => sum + (CATALOG[cat.key] || []).filter((it) => sold.indexOf(it.id) !== -1).length,
    0
  );
}

/* ---------- orders registry ---------- */

const STATUS_LABEL = {
  new: 'ожидает подтверждения',
  awaiting_payment: 'ожидает оплаты',
  payment_review: 'проверяем оплату',
  paid: 'оплачен',
  delivered: 'доставлен',
  cancelled: 'отменён',
  rejected: 'оплата не подтверждена'
};
const ACTIVE_STATUS = ['new', 'awaiting_payment', 'payment_review', 'paid'];

let ordersCache = null;

function ordersLoad() {
  if (ordersCache) return ordersCache;
  try {
    const raw = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
    ordersCache = Array.isArray(raw.orders) ? raw.orders : [];
  } catch (e) {
    ordersCache = [];
  }
  return ordersCache;
}

function ordersSave() {
  const dir = path.dirname(ORDERS_FILE);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const list = ordersLoad().slice(-MAX_ORDERS);
    const tmp = ORDERS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ orders: list, updated: Date.now() }), 'utf8');
    fs.renameSync(tmp, ORDERS_FILE);
    ordersCache = list;
  } catch (e) {
    console.error('orders save failed:', e.message);
  }
}

function moscowDateKey(ts) {
  return dateKey(new Date(Number(ts) + 3 * 3600 * 1000));
}

function userOrdersToday(userId) {
  if (userId == null) return [];
  const today = todayKey();
  const uid = String(userId);
  return ordersLoad().filter((o) => String(o.userId) === uid && o.createdAt != null && moscowDateKey(o.createdAt) === today);
}

function nextOrderId() {
  let max = 1000;
  for (const o of ordersLoad()) {
    const n = Number(o.id);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return String(max + 1);
}

function orderById(id) {
  const key = String(id == null ? '' : id);
  if (!key) return null;
  return ordersLoad().find((o) => String(o.id) === key) || null;
}

function orderCreate(data) {
  const rec = Object.assign({ id: nextOrderId(), status: 'new', createdAt: Date.now() }, data);
  if (!rec.cancelToken) rec.cancelToken = crypto.randomBytes(12).toString('hex');
  ordersLoad().push(rec);
  ordersSave();
  return rec;
}

function orderUpdate(id, patch) {
  const rec = orderById(id);
  if (!rec) return null;
  Object.assign(rec, patch, { updatedAt: Date.now() });
  ordersSave();
  return rec;
}

function orderIsActive(order) {
  return !!order && ACTIVE_STATUS.indexOf(order.status) !== -1;
}

function orderRelease(order) {
  if (!order) return stockLoad();
  const stillSold = new Set();
  for (const o of ordersLoad()) {
    if (o.id === order.id || !orderIsActive(o)) continue;
    for (const it of o.items || []) if (it && it.id) stillSold.add(it.id);
  }
  const sold = stockLoad();
  const released = [];
  let changed = false;
  for (const it of order.items || []) {
    if (!it || !it.id || stillSold.has(it.id)) continue;
    const i = sold.indexOf(it.id);
    if (i !== -1) {
      sold.splice(i, 1);
      released.push(it.id);
      changed = true;
    }
  }
  if (changed) stockSave();
  return released;
}

/* ---------- delivery schedule ---------- */

let scheduleCache = null;

function scheduleLoad() {
  if (scheduleCache) return scheduleCache;
  try {
    const raw = JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8'));
    scheduleCache = raw && typeof raw.days === 'object' && raw.days ? raw.days : {};
  } catch (e) {
    scheduleCache = {};
  }
  return scheduleCache;
}

function scheduleSave() {
  const dir = path.dirname(SCHEDULE_FILE);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = SCHEDULE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ days: scheduleLoad(), updated: Date.now() }), 'utf8');
    fs.renameSync(tmp, SCHEDULE_FILE);
  } catch (e) {
    console.error('schedule save failed:', e.message);
  }
}

function moscowNow() {
  const now = new Date();
  const shifted = new Date(now.getTime() + 3 * 3600 * 1000);
  return shifted;
}

function dateKey(d) {
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return isNaN(d.getTime()) ? null : d;
}

function dayAdd(base, days) {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function todayKey() {
  return dateKey(moscowNow());
}

function tomorrowKey() {
  return dateKey(dayAdd(moscowNow(), 1));
}

function dayLabel(key) {
  const d = parseDateKey(key);
  if (!d) return '';
  return d.getUTCDate() + ' ' + MONTHS_GEN[d.getUTCMonth()] + ', ' + WEEKDAY_FULL[d.getUTCDay()];
}

function dayLabelShort(key) {
  const d = parseDateKey(key);
  if (!d) return '';
  return String(d.getUTCDate()).padStart(2, '0') + '.' + String(d.getUTCMonth() + 1).padStart(2, '0') + ', ' + WEEKDAY_SHORT[d.getUTCDay()];
}

function scheduleDays(count) {
  const base = moscowNow();
  const out = [];
  for (let i = 1; i <= (count || SCHEDULE_DAYS); i++) out.push(dateKey(dayAdd(base, i)));
  return out;
}

function scheduleDay(key) {
  const days = scheduleLoad();
  const day = days[key];
  return day && typeof day === 'object' && day.slots ? day : null;
}

function scheduleEnsure(key) {
  const days = scheduleLoad();
  if (!days[key] || typeof days[key] !== 'object') days[key] = { slots: {} };
  if (!days[key].slots || typeof days[key].slots !== 'object') days[key].slots = {};
  return days[key];
}

function slotState(key, time) {
  const day = scheduleDay(key);
  const entry = day && day.slots ? day.slots[time] : null;
  if (!entry) return 'free';
  return entry.state === 'blocked' ? 'blocked' : 'taken';
}

function scheduleSet(key, time, state, meta) {
  const day = scheduleEnsure(key);
  if (state === 'free') {
    delete day.slots[time];
  } else {
    day.slots[time] = Object.assign({ state, at: Date.now() }, meta || {});
  }
  day.updated = Date.now();
  scheduleSave();
  return day;
}

function scheduleOccupied(key) {
  const day = scheduleDay(key);
  if (!day) return {};
  const out = {};
  for (const t of Object.keys(day.slots)) out[t] = day.slots[t].state === 'blocked' ? 'blocked' : 'taken';
  return out;
}

function schedulePublic(days) {
  const out = {};
  for (const key of days || scheduleDays()) out[key] = scheduleOccupied(key);
  return out;
}

function scheduleFreeCount(key) {
  const occ = scheduleOccupied(key);
  return SLOT_TIMES.filter((t) => !occ[t]).length;
}

function isFutureDay(key) {
  const today = todayKey();
  return !!key && /^\d{4}-\d{2}-\d{2}$/.test(key) && key > today;
}

function scheduleOrderTime(delivery) {
  if (!delivery || typeof delivery !== 'object') return null;
  const key = typeof delivery.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(delivery.date)
    ? delivery.date
    : (/^\d{2}\.\d{2}\.\d{4}$/.test(String(delivery.date || '')) ? delivery.date.split('.').reverse().join('-') : null);
  const time = typeof delivery.time === 'string' ? delivery.time : null;
  if (!key || !time) return null;
  return { key, time };
}

function scheduleTakeForOrder(order) {
  const when = scheduleOrderTime(order && order.delivery);
  if (!when) return null;
  scheduleSet(when.key, when.time, 'taken', { orderId: order.id });
  return when;
}

function scheduleReleaseForOrder(order) {
  const when = scheduleOrderTime(order && order.delivery);
  if (!when) return null;
  const day = scheduleDay(when.key);
  const entry = day && day.slots ? day.slots[when.time] : null;
  if (!entry) return null;
  if (entry.state === 'blocked') return null;
  if (entry.orderId && String(entry.orderId) !== String(order.id)) return null;
  scheduleSet(when.key, when.time, 'free');
  return when;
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

// Кнопка магазина на нижней клавиатуре чата: мини-апп, открытый из неё,
// может отправить заказ боту через Telegram.WebApp.sendData (web_app_data).
// Из inline-кнопок и кнопки меню это невозможно.
function shopReplyKeyboard() {
  return {
    keyboard: [[{ text: '🛍 Открыть магазин', web_app: { url: webappUrl() } }]],
    resize_keyboard: true,
    is_persistent: true
  };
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
        '📦 От 3 000 ₽ — бесплатно, иначе 100 ₽',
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
    '/orders — мои заказы (просмотр и отмена)',
    '/cancel 1042 — отменить заказ по номеру',
    '/profile — профиль и промокод',
    '/id — узнать свой chat id',
    '/help — эта справка',
    '',
    '💳 Оплата переводом: после перевода пришлите скриншот в этот чат — мы проверим и подтвердим заказ.',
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

/* ---------- bonuses ---------- */

function bonusUsedOf(order, numbers) {
  const raw = Math.floor(Number(order && order.bonusUsed) || 0);
  if (raw <= 0) return 0;
  const cap = Math.floor(Math.max(0, numbers.subtotal - numbers.discount) * BONUS_MAX_PCT / 100);
  return Math.min(raw, cap);
}

function bonusEarnOf(rec) {
  if (!rec) return 0;
  const base = Math.max(0, Number(rec.subtotal || 0) - Number(rec.discount || 0) - Number(rec.bonusUsed || 0));
  return Math.round(base * BONUS_EARN_PCT / 100);
}

function bonusLink(rec, earn) {
  try {
    const u = new URL(webappUrl());
    u.searchParams.set('bonus', String(rec.id));
    u.searchParams.set('b', String(earn));
    return u.toString();
  } catch (e) {
    return webappUrl();
  }
}

function shipLabel(ship, order) {
  if (order && order.delivery && order.delivery.mode === 'pickup') return 'бесплатно (самовывоз)';
  return ship ? money(ship) : 'бесплатно';
}

function paymentLabel(order) {
  return order && order.payment === 'transfer' ? 'переводом (скриншот)' : 'при получении';
}

function orderSummary(order) {
  const items = safeItems(order);
  const { subtotal, discount, ship, total } = orderNumbers(order, items);
  const rows = items.map(
    (it) => `▪️ ${esc(it.name)}\n     ${it.qty} × ${money(it.price)} = <b>${money(it.price * it.qty)}</b>`
  );
  const lines = [
    `<b>Заказ #${esc(order.id || '—')}</b>`,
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
  if (Number(order.bonusUsed) > 0) {
    lines.push(`Бонусами: <b>−${money(Number(order.bonusUsed))}</b>`);
    const earn = bonusEarnOf(order);
    if (earn > 0) lines.push(`<i>После доставки вернём ${money(earn)} бонусами.</i>`);
  }
  lines.push(`Доставка: <b>${shipLabel(ship, order)}</b>`);
  const d = order.delivery || null;
  if (d) {
    const title = d.mode === 'pickup' ? '🏬 Самовывоз' : '🚚 Доставка курьером';
    lines.push(`${title}: <b>${esc(d.place || '—')}</b>`);
    lines.push(`🗓 Дата и время: <b>${esc(d.dateLabel || d.date || '—')}</b> в <b>${esc(d.time || '—')}</b>`);
  }
  lines.push(`Оплата: <b>${paymentLabel(order)}</b>`);
  if (phonePretty(order.phone)) lines.push(`📞 Телефон: <b>${esc(phonePretty(order.phone))}</b>`);
  lines.push(`Итого: <b>${money(total)}</b>`);
  if (order.status) {
    lines.push('');
    lines.push(statusLine(order));
  }
  lines.push('');
  lines.push(order && order.payment === 'transfer'
    ? '<i>Оплатите по реквизитам и пришлите скриншот в этот чат. Заказ можно отменить кнопкой ниже.</i>'
    : '<i>Мы свяжемся с вами для подтверждения. Заказ можно отменить кнопкой ниже.</i>');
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
    `🧾 Заказ <b>#${esc(order.id || '—')}</b> · ${esc(paymentLabel(order))}`,
    '',
    `👤 <b>${esc(user)}</b>`,
    `🔗 ${esc(username)}`,
    `🆔 <code>${userId || '—'}</code>`,
    `📞 <b>${esc(phonePretty(order.phone) || 'не указан')}</b>`,
    '',
    rows.join('\n\n'),
    '',
    LINE
  ];
  if (discount > 0) {
    lines.push(`🎁 Промокод: <b>${esc(order.promo || '—')}</b> (−${money(discount)})`);
  }
  const bonusUsed = Number(order.bonusUsed) || 0;
  const bonusEarn = bonusEarnOf(order);
  if (bonusUsed > 0) lines.push(`🎟 Бонусами: <b>−${money(bonusUsed)}</b>`);
  if (bonusEarn > 0) lines.push(`✨ После доставки начислим бонусами: <b>${money(bonusEarn)}</b>`);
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
    const uid = u.id || (order && order.userId) || '';
    const d = order && order.delivery ? `${order.delivery.mode}|${order.delivery.date}|${order.delivery.time}|${order.delivery.place}` : '';
    return `${uid}|${items}|${order && order.total != null ? order.total : ''}|${d}`;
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

/* ---------- payment & order status ---------- */

function payDetailsText(rec) {
  const lines = [
    '<b>Оплата переводом</b>',
    LINE,
    '',
    `Сумма: <b>${money(rec.total)}</b>`,
    `Способ: ${esc(PAY.note)}`,
    `Получатель: <b>${esc(PAY.name)}</b>`,
    `Телефон: <code>${esc(PAY.phone)}</code>`,
    `Банк: <b>${esc(PAY.bank)}</b>`,
    '',
    `В комментарии к переводу укажите <b>#${esc(rec.id)}</b>.`,
    '',
    '📸 После оплаты <b>отправьте скриншот</b> прямо в этот чат — проверим и подтвердим заказ.'
  ];
  if (PAY_PLACEHOLDER) {
    lines.splice(4, 0, '', '⚠️ <i>Реквизиты не настроены владельцем магазина — уточните номер у менеджера.</i>');
  }
  return lines.join('\n');
}

function statusLine(rec) {
  if (!rec) return '';
  const label = STATUS_LABEL[rec.status] || rec.status;
  const emoji = rec.status === 'paid' ? '✅'
    : rec.status === 'delivered' ? '📦'
      : rec.status === 'cancelled' ? '🚫'
        : rec.status === 'rejected' ? '❌'
          : rec.status === 'payment_review' ? '🔎'
            : '⏳';
  return `${emoji} Статус: <b>${esc(label)}</b>`;
}

function clientOrderKeyboard(rec) {
  const rows = [];
  if (rec && rec.payment === 'transfer' && rec.status === 'awaiting_payment') {
    rows.push([{ text: '💳 Реквизиты для оплаты', callback_data: 'payinfo:' + rec.id }]);
  }
  if (rec && orderIsActive(rec) && rec.status !== 'paid') {
    rows.push([{ text: '🚫 Отменить заказ', callback_data: 'cancelsure:' + rec.id }]);
  }
  rows.push([shopButton()]);
  return { inline_keyboard: rows };
}

function adminOrderKeyboard(rec, userId) {
  const rows = [];
  if (rec) {
    const review = [];
    if (rec.status === 'payment_review' || rec.status === 'awaiting_payment') {
      review.push({ text: '✅ Оплата получена', callback_data: 'payok:' + rec.id });
      review.push({ text: '❌ Не оплачено', callback_data: 'payno:' + rec.id });
    }
    if (review.length) rows.push(review);
    if (orderIsActive(rec) && (rec.status === 'paid' || rec.payment !== 'transfer')) {
      rows.push([{ text: '📦 Заказ доставлен', callback_data: 'deliver:' + rec.id }]);
    }
    if (orderIsActive(rec)) rows.push([{ text: '🚫 Отменить заказ', callback_data: 'cancelsure:' + rec.id }]);
  }
  rows.push([{ text: '💬 Написать клиенту', url: `tg://user?id=${userId}` }]);
  rows.push([shopButton()]);
  return { inline_keyboard: rows };
}

function isAdmin(chatId) {
  return !!ADMIN_CHAT_ID && String(chatId) === String(ADMIN_CHAT_ID);
}

/* ---------- admin panel: delivery schedule ---------- */

function adminScheduleText() {
  const days = scheduleDays();
  const lines = [
    '🛠 <b>Админ-панель</b>',
    LINE,
    '',
    '🧾 <b>Заказы</b> — отметить доставку, отменить или вернуть в работу.',
    '',
    '🗓 <b>График развозки</b> — выберите день, чтобы закрыть или открыть интервалы:',
    ''
  ];
  for (const key of days) {
    const free = scheduleFreeCount(key);
    const total = SLOT_TIMES.length;
    const mark = free === 0 ? '⛔' : free < total ? '🟡' : '🟢';
    lines.push(`${mark} <b>${esc(dayLabel(key))}</b> — свободно <b>${free}</b> из ${total}`);
  }
  lines.push('', '<i>Занятые заказами интервалы закрываются автоматически. Клиенты видят график в оформлении заказа.</i>');
  return lines.join('\n');
}

function adminScheduleKeyboard() {
  const rows = [];
  for (const key of scheduleDays()) {
    const free = scheduleFreeCount(key);
    const mark = free === 0 ? '⛔' : free < SLOT_TIMES.length ? '🟡' : '🟢';
    rows.push([{ text: `${mark} ${dayLabelShort(key)} · свободно ${free}`, callback_data: 'adm:day:' + key }]);
  }
  rows.push([{ text: '🧾 Заказы', callback_data: 'adm:orders' }]);
  rows.push([{ text: '📋 График курьеру', callback_data: 'adm:courier' }]);
  rows.push([{ text: '🔄 Обновить', callback_data: 'adm:refresh' }]);
  return { inline_keyboard: rows };
}

function adminDayText(key) {
  const free = scheduleFreeCount(key);
  const occ = scheduleOccupied(key);
  const blocked = SLOT_TIMES.filter((t) => occ[t] === 'blocked').length;
  const taken = SLOT_TIMES.filter((t) => occ[t] === 'taken').length;
  return [
    `🗓 <b>${esc(dayLabel(key))}</b>`,
    LINE,
    '',
    `🟢 Свободно: <b>${free}</b>`,
    `🔒 Закрыто вручную: <b>${blocked}</b>`,
    `📦 Занято заказами: <b>${taken}</b>`,
    '',
    '<i>Нажмите на интервал, чтобы закрыть или открыть его.</i>'
  ].join('\n');
}

function adminDayKeyboard(key) {
  const occ = scheduleOccupied(key);
  const rows = [];
  let row = [];
  for (const t of SLOT_TIMES) {
    const state = occ[t];
    const label = (state === 'taken' ? '📦 ' : state === 'blocked' ? '🔒 ' : '') + t;
    row.push({ text: label, callback_data: 'adm:slot:' + key + ':' + t });
    if (row.length === 4) {
      rows.push(row);
      row = [];
    }
  }
  if (row.length) rows.push(row);
  rows.push([
    { text: '🔒 Закрыть весь день', callback_data: 'adm:close:' + key },
    { text: '🟢 Открыть весь день', callback_data: 'adm:open:' + key }
  ]);
  rows.push([{ text: '⬅️ К дням', callback_data: 'adm:days' }]);
  return { inline_keyboard: rows };
}

function adminSlotToggle(key, time) {
  if (!isFutureDay(key)) return { ok: false, error: 'past' };
  if (SLOT_TIMES.indexOf(time) === -1) return { ok: false, error: 'slot' };
  const state = slotState(key, time);
  if (state === 'taken') return { ok: false, error: 'taken' };
  scheduleSet(key, time, state === 'blocked' ? 'free' : 'blocked');
  return { ok: true, state: slotState(key, time) };
}

function adminDayBulk(key, mode) {
  if (!isFutureDay(key)) return { ok: false, error: 'past' };
  const occ = scheduleOccupied(key);
  for (const t of SLOT_TIMES) {
    if (occ[t] === 'taken') continue;
    if (mode === 'close') scheduleSet(key, t, 'blocked');
    else scheduleSet(key, t, 'free');
  }
  return { ok: true };
}

/* ---------- admin panel: orders ---------- */

function statusMark(rec) {
  switch (rec && rec.status) {
    case 'new': return '🆕';
    case 'awaiting_payment': return '⏳';
    case 'payment_review': return '🔎';
    case 'paid': return '✅';
    case 'delivered': return '📦';
    case 'cancelled': return '🚫';
    case 'rejected': return '❌';
    default: return '•';
  }
}

function adminOrdersList() {
  const all = ordersLoad().slice().reverse();
  const active = all.filter((o) => orderIsActive(o));
  const delivered = all.filter((o) => o.status === 'delivered').slice(0, 10);
  return { active, delivered, shown: active.concat(delivered) };
}

function adminOrdersText() {
  const { active, delivered } = adminOrdersList();
  return [
    '🧾 <b>Заказы</b>',
    LINE,
    '',
    `В работе: <b>${active.length}</b> · доставлено: <b>${delivered.length}</b>`,
    '',
    '<i>Нажмите на заказ, чтобы отметить доставку, отменить или вернуть в работу.</i>'
  ].join('\n');
}

function adminOrdersKeyboard() {
  const { shown } = adminOrdersList();
  const rows = shown.slice(0, 20).map((o) => [{
    text: `${statusMark(o)} #${o.id} · ${money(o.total)} · ${STATUS_LABEL[o.status] || o.status}`,
    callback_data: 'adm:order:' + o.id
  }]);
  if (!rows.length) rows.push([{ text: 'Заказов пока нет', callback_data: 'adm:orders' }]);
  rows.push([{ text: '⬅️ В админ-панель', callback_data: 'adm:refresh' }]);
  return { inline_keyboard: rows };
}

function adminOrderViewText(rec) {
  const lines = [orderSummary(rec)];
  const who = [];
  if (rec.userName) who.push('👤 ' + esc(rec.userName));
  if (rec.username) who.push('🔗 @' + esc(rec.username));
  if (rec.userId != null) who.push('🆔 <code>' + esc(rec.userId) + '</code>');
  if (who.length) lines.push('', who.join(' · '));
  const earn = bonusEarnOf(rec);
  if (rec.status === 'delivered') {
    lines.push('', `📦 Доставлен. Бонусы клиенту: <b>${money(earn)}</b>.`);
    lines.push('<i>Если бонусы уже получены клиентом, возврат в работу их не отзывает.</i>');
  } else if (earn > 0) {
    lines.push('', `🎁 После доставки клиенту: <b>${money(earn)}</b> бонусов.`);
  }
  return lines.join('\n');
}

function adminOrderViewKeyboard(rec) {
  const rows = [];
  if (orderIsActive(rec)) {
    rows.push([{ text: '📦 Доставлен', callback_data: 'deliver:' + rec.id }]);
    rows.push([{ text: '🚫 Отменить заказ', callback_data: 'cancelsure:' + rec.id }]);
  } else if (rec.status === 'delivered') {
    rows.push([{ text: '↩️ Вернуть в работу', callback_data: 'undeliver:' + rec.id }]);
  }
  if (rec.userId) rows.push([{ text: '💬 Написать клиенту', url: `tg://user?id=${rec.userId}` }]);
  rows.push([{ text: '⬅️ К заказам', callback_data: 'adm:orders' }]);
  return { inline_keyboard: rows };
}

/* ---------- admin panel: courier route ---------- */

function courierOrders(key) {
  return ordersLoad()
    .filter((o) => o.delivery && String(o.delivery.date || '') === key && orderIsActive(o))
    .sort((a, b) => {
      const t = String(a.delivery.time || '').localeCompare(String(b.delivery.time || ''));
      if (t) return t;
      return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
    });
}

function courierMark(o) {
  if (o.status === 'paid') return '✅ оплачен';
  if (o.status === 'payment_review') return '🔎 проверяем оплату';
  if (o.status === 'awaiting_payment') return '❌ не оплачен';
  return '❌ не подтверждён';
}

function courierScheduleText(key) {
  const d = parseDateKey(key);
  const title = d
    ? `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')} (${WEEKDAY_FULL[d.getUTCDay()]})`
    : key;
  const list = courierOrders(key);
  const lines = [`заказы на ${title}`, ''];
  if (!list.length) {
    lines.push('Заказов на этот день нет.');
    return lines.join('\n');
  }
  let sum = 0;
  list.forEach((o, i) => {
    sum += Number(o.total) || 0;
    lines.push(`${i + 1}. ${o.username ? '@' + o.username : (o.userName || 'гость')}`);
    for (const it of o.items || []) lines.push(`${it.name}${it.qty > 1 ? ' ×' + it.qty : ''}`);
    const dlv = o.delivery || {};
    lines.push(`${dlv.place || 'адрес не указан'} · ${dlv.time || '—'}`);
    lines.push(phonePretty(o.phone) || 'телефон не указан');
    lines.push(courierMark(o));
    lines.push('');
  });
  lines.push(`Итого: ${list.length} ${plural(list.length, 'заказ', 'заказа', 'заказов')} · ${money(sum)}`);
  return lines.join('\n');
}

function adminCourierText() {
  return [
    '🚚 <b>График курьеру</b>',
    LINE,
    '',
    'Выберите день — бот пришлёт готовый список заказов для курьера.',
    '',
    '<i>Заказ оформляется минимум на следующий день, поэтому сегодняшний день не показывается.</i>'
  ].join('\n');
}

function adminCourierKeyboard() {
  const rows = scheduleDays().map((key) => {
    const n = courierOrders(key).length;
    return [{
      text: `${dayLabelShort(key)} · ${n ? n + ' ' + plural(n, 'заказ', 'заказа', 'заказов') : 'нет заказов'}`,
      callback_data: 'adm:courier:' + key
    }];
  });
  rows.push([{ text: '⬅️ В админ-панель', callback_data: 'adm:refresh' }]);
  return { inline_keyboard: rows };
}

function adminNotifyScheduleChange(text) {
  if (!ADMIN_CHAT_ID) return Promise.resolve(null);
  return send(ADMIN_CHAT_ID, text);
}

async function openAdminPanel(chatId, messageId) {
  await editOrSend(chatId, messageId, adminScheduleText(), adminScheduleKeyboard());
}

function cancelOrder(rec, by) {
  if (!rec) return { ok: false, error: 'not found' };
  if (rec.status === 'cancelled') return { ok: true, already: true, released: [] };
  if (rec.status === 'paid') return { ok: false, error: 'paid' };
  if (!orderIsActive(rec)) return { ok: false, error: 'not active' };
  orderUpdate(rec.id, { status: 'cancelled', cancelledAt: Date.now(), cancelledBy: by || 'client' });
  const released = orderRelease(rec);
  scheduleReleaseForOrder(rec);
  return { ok: true, released };
}

function awaitingOrderOf(userId) {
  const list = ordersLoad().filter(
    (o) => String(o.userId) === String(userId) && o.payment === 'transfer' && (o.status === 'awaiting_payment' || o.status === 'payment_review')
  );
  return list.length ? list[list.length - 1] : null;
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

  if (data.startsWith('adm:')) {
    if (!isAdmin(chatId)) {
      await answerCallback(q, 'Только для администратора', true);
      return;
    }
    const parts = data.split(':');
    const action = parts[1] || '';

    if (action === 'refresh' || action === 'days') {
      await answerCallback(q);
      await openAdminPanel(chatId, messageId);
      return;
    }

    if (action === 'orders') {
      await answerCallback(q);
      await editOrSend(chatId, messageId, adminOrdersText(), adminOrdersKeyboard());
      return;
    }

    if (action === 'courier') {
      const key = parts[2] || '';
      if (!key) {
        await answerCallback(q);
        await editOrSend(chatId, messageId, adminCourierText(), adminCourierKeyboard());
        return;
      }
      await answerCallback(q, 'График отправлен');
      await call('sendMessage', { chat_id: chatId, text: courierScheduleText(key) });
      return;
    }

    if (action === 'order') {
      const rec = orderById(parts[2] || '');
      if (!rec) {
        await answerCallback(q, 'Заказ не найден', true);
        await editOrSend(chatId, messageId, adminOrdersText(), adminOrdersKeyboard());
        return;
      }
      await answerCallback(q);
      await editOrSend(chatId, messageId, adminOrderViewText(rec), adminOrderViewKeyboard(rec));
      return;
    }

    if (action === 'day') {
      const key = parts[2] || '';
      if (!isFutureDay(key)) {
        await answerCallback(q, 'День уже прошёл', true);
        await openAdminPanel(chatId, messageId);
        return;
      }
      await answerCallback(q);
      await editOrSend(chatId, messageId, adminDayText(key), adminDayKeyboard(key));
      return;
    }

    if (action === 'slot') {
      const key = parts[2] || '';
      const time = parts.slice(3).join(':');
      const res = adminSlotToggle(key, time);
      if (!res.ok) {
        const why = res.error === 'taken' ? 'Интервал занят заказом — сначала отмените заказ'
          : res.error === 'past' ? 'День уже прошёл'
            : 'Интервал не найден';
        await answerCallback(q, why, true);
      } else {
        await answerCallback(q, res.state === 'blocked' ? 'Закрыто: ' + time : 'Открыто: ' + time);
      }
      await editOrSend(chatId, messageId, adminDayText(key), adminDayKeyboard(key));
      return;
    }

    if (action === 'close' || action === 'open') {
      const key = parts[2] || '';
      const res = adminDayBulk(key, action);
      if (!res.ok) {
        await answerCallback(q, 'День уже прошёл', true);
        await openAdminPanel(chatId, messageId);
        return;
      }
      await answerCallback(q, action === 'close' ? 'День закрыт' : 'День открыт');
      await editOrSend(chatId, messageId, adminDayText(key), adminDayKeyboard(key));
      return;
    }

    await answerCallback(q);
    await openAdminPanel(chatId, messageId);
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

  if (data.startsWith('payinfo:')) {
    const rec = orderById(data.slice(8));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    await answerCallback(q);
    await editOrSend(chatId, messageId, payDetailsText(rec), clientOrderKeyboard(rec));
    return;
  }

  if (data.startsWith('cancelsure:')) {
    const rec = orderById(data.slice(11));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    const owner = String(rec.userId) === String(q.from && q.from.id);
    if (!owner && !isAdmin(chatId)) {
      await answerCallback(q, 'Это не ваш заказ', true);
      return;
    }
    if (rec.status === 'cancelled') {
      await answerCallback(q, 'Заказ уже отменён', true);
      return;
    }
    if (!orderIsActive(rec)) {
      await answerCallback(q, 'Заказ уже нельзя отменить', true);
      return;
    }
    await answerCallback(q);
    const kb = {
      inline_keyboard: [
        [{ text: '🚫 Да, отменить заказ', callback_data: 'cancel:' + rec.id }],
        [{ text: 'Назад', callback_data: 'orderinfo:' + rec.id }]
      ]
    };
    const text = `🚫 <b>Отменить заказ #${esc(rec.id)}?</b>\n${LINE}\n\nТовары вернутся в каталог, а заказ перейдёт в статус «отменён».`;
    const fresh = await call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: kb
    });
    if (!fresh.ok || !owner) return;
    void fresh;
    return;
  }

  if (data.startsWith('cancel:')) {
    const rec = orderById(data.slice(7));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    const owner = String(rec.userId) === String(q.from && q.from.id);
    if (!owner && !isAdmin(chatId)) {
      await answerCallback(q, 'Это не ваш заказ', true);
      return;
    }
    if (rec.status === 'cancelled') {
      await answerCallback(q, 'Заказ уже отменён', true);
      return;
    }
    if (rec.status === 'paid') {
      await answerCallback(q, 'Оплаченный заказ отменяет менеджер', true);
      return;
    }
    if (!orderIsActive(rec)) {
      await answerCallback(q, 'Заказ уже нельзя отменить', true);
      return;
    }
    const res = cancelOrder(rec, owner ? 'client' : 'admin');
    await answerCallback(q, 'Заказ отменён', true);
    if (owner) {
      await editOrSend(
        chatId,
        messageId,
        `<b>Заказ #${esc(rec.id)} отменён</b>\n${LINE}\n\n🚫 Статус: <b>отменён</b>\nТовары вернулись в каталог.${res.released && res.released.length ? '\nОсвобождено позиций: <b>' + res.released.length + '</b>' : ''}`,
        backKeyboard()
      );
    } else {
      await editOrSend(
        chatId,
        messageId,
        `🚫 <b>Заказ #${esc(rec.id)} отменён администратором</b>\n${LINE}\n\nТовары вернулись в каталог.`,
        backKeyboard()
      );
      if (rec.userId) {
        await send(
          rec.userId,
          `<b>Заказ #${esc(rec.id)} отменён</b>\n${LINE}\n\n🚫 Статус: <b>отменён</b>. Товары вернулись в каталог.\n\n<i>Если это ошибка — оформите заказ заново в мини-приложении.</i>`,
          backKeyboard()
        );
      }
    }
    if (ADMIN_CHAT_ID && owner) {
      await send(
        ADMIN_CHAT_ID,
        `🚫 <b>Клиент отменил заказ #${esc(rec.id)}</b>\n${LINE}\n\n👤 ${esc([q.from.first_name, q.from.last_name].filter(Boolean).join(' ') || 'без имени')}\n🔗 ${q.from.username ? '@' + esc(q.from.username) : 'нет'}\n🆔 <code>${q.from.id}</code>${res.released && res.released.length ? '\nОсвобождено: <b>' + esc(res.released.join(', ')) + '</b>' : ''}`,
        adminOrderKeyboard(rec, q.from.id)
      );
    }
    return;
  }

  if (data.startsWith('orderinfo:')) {
    const rec = orderById(data.slice(10));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    await answerCallback(q);
    const owner = String(rec.userId) === String(q.from && q.from.id);
    const text = orderSummary(rec) + (rec.cancelReason ? `\n\n<i>Причина: ${esc(rec.cancelReason)}</i>` : '');
    await editOrSend(chatId, messageId, text, owner ? clientOrderKeyboard(rec) : adminOrderKeyboard(rec, rec.userId));
    return;
  }

  if (data.startsWith('payok:') || data.startsWith('payno:')) {
    const isOk = data.startsWith('payok:');
    const rec = orderById(data.slice(6));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    if (!isAdmin(chatId)) {
      await answerCallback(q, 'Только для администратора', true);
      return;
    }
    if (rec.status === 'cancelled') {
      await answerCallback(q, 'Заказ отменён', true);
      return;
    }
    if (isOk) {
      orderUpdate(rec.id, { status: 'paid', paidAt: Date.now() });
      await answerCallback(q, 'Оплата подтверждена');
      await editOrSend(
        chatId,
        messageId,
        `✅ <b>Оплата по заказу #${esc(rec.id)} подтверждена</b>`,
        adminOrderKeyboard(rec, rec.userId)
      );
      if (rec.userId) {
        await send(
          rec.userId,
          `<b>Заказ #${esc(rec.id)} оплачен</b>\n${LINE}\n\n✅ Статус: <b>оплачен</b>. Мы свяжемся с вами для подтверждения доставки.`,
          clientOrderKeyboard(rec)
        );
      }
    } else {
      orderUpdate(rec.id, { status: 'awaiting_payment' });
      await answerCallback(q, 'Отмечено: не оплачено');
      await editOrSend(
        chatId,
        messageId,
        `❌ <b>Оплата по заказу #${esc(rec.id)} не подтверждена</b>`,
        adminOrderKeyboard(rec, rec.userId)
      );
      if (rec.userId) {
        const retry = rec.payment === 'transfer'
          ? `<b>Заказ #${esc(rec.id)}: оплата не подтверждена</b>\n${LINE}\n\n❌ Скриншот не подошёл или перевод не найден.\n\n` + payDetailsText(rec)
          : `<b>Заказ #${esc(rec.id)}: оплата не подтверждена</b>\n${LINE}\n\n❌ Скриншот не подошёл или перевод не найден. Пришлите другой скриншот или отмените заказ.`;
        await send(rec.userId, retry, clientOrderKeyboard(rec));
      }
    }
    return;
  }

  if (data.startsWith('deliver:')) {
    const rec = orderById(data.slice(8));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    if (!isAdmin(chatId)) {
      await answerCallback(q, 'Только для администратора', true);
      return;
    }
    if (rec.status === 'delivered') {
      await answerCallback(q, 'Заказ уже доставлен', true);
      return;
    }
    if (!orderIsActive(rec)) {
      await answerCallback(q, 'Заказ отменён — бонусы не начисляются', true);
      return;
    }
    orderUpdate(rec.id, { status: 'delivered', deliveredAt: Date.now() });
    const earn = bonusEarnOf(rec);
    await answerCallback(q, earn > 0 ? `Доставлен · бонусы ${earn} ₽` : 'Заказ доставлен');
    await editOrSend(chatId, messageId, adminOrderViewText(rec), adminOrderViewKeyboard(rec));
    if (rec.userId) {
      const kb = earn > 0
        ? { inline_keyboard: [[{ text: `🎁 Получить ${earn} бонусов`, web_app: { url: bonusLink(rec, earn) } }]] }
        : backKeyboard();
      await send(
        rec.userId,
        `<b>Заказ #${esc(rec.id)} доставлен</b>\n${LINE}\n\n📦 Спасибо за покупку!` +
          (earn > 0 ? `\n🎁 Вам начислено <b>${earn} бонусов</b> — заберите их кнопкой ниже и оплачивайте до 50% следующих заказов.` : ''),
        kb
      );
    }
    return;
  }

  if (data.startsWith('undeliver:')) {
    const rec = orderById(data.slice(10));
    if (!rec) {
      await answerCallback(q, 'Заказ не найден', true);
      return;
    }
    if (!isAdmin(chatId)) {
      await answerCallback(q, 'Только для администратора', true);
      return;
    }
    if (rec.status !== 'delivered') {
      await answerCallback(q, 'Заказ ещё не доставлен', true);
      return;
    }
    orderUpdate(rec.id, { status: 'paid', deliveredAt: null });
    await answerCallback(q, 'Заказ возвращён в работу');
    await editOrSend(chatId, messageId, adminOrderViewText(rec), adminOrderViewKeyboard(rec));
    return;
  }

  await answerCallback(q, 'Кнопка устарела — откройте меню заново');
}

async function notifyCancel(rec, by, from) {
  if (ADMIN_CHAT_ID && by === 'client') {
    const name = from
      ? ([from.first_name, from.last_name].filter(Boolean).join(' ') || 'без имени')
      : (rec.userName || 'гость');
    const uname = from && from.username ? '@' + from.username : (rec.username ? '@' + rec.username : 'нет');
    await send(
      ADMIN_CHAT_ID,
      `🚫 <b>Клиент отменил заказ #${esc(rec.id)}</b>\n${LINE}\n\n👤 ${esc(name)}\n🔗 ${esc(uname)}\n🆔 <code>${esc(from && from.id != null ? from.id : (rec.userId != null ? rec.userId : '—'))}</code>`,
      adminOrderKeyboard(rec, rec.userId)
    );
  }
  if (rec.userId != null && by !== 'client') {
    await send(
      rec.userId,
      `<b>Заказ #${esc(rec.id)} отменён</b>\n${LINE}\n\n🚫 Статус: <b>отменён</b>. Товары вернулись в каталог.`,
      backKeyboard()
    );
  }
}

async function handleWebAppData(msg, chatId, from) {
  let order = null;
  try {
    order = JSON.parse(msg.web_app_data.data);
  } catch (e) {
    console.error('bad web_app_data', msg.web_app_data.data);
  }
  const items = safeItems(order);
  if (!order || !items.length) {
    await send(chatId, '⚠️ Не удалось прочитать заказ. Откройте магазин и попробуйте снова.', backKeyboard());
    return;
  }
  if (items.length > MAX_ORDER_ITEMS) {
    await send(chatId, `⚠️ В заказе максимум ${MAX_ORDER_ITEMS} позиций. Для большого заказа напишите менеджеру.`, backKeyboard());
    return;
  }
  let rec;
  try {
    rec = createOrderFromPayload(order, items, from);
  } catch (e) {
    if (e && e.code === 'ORDER_LIMIT_PER_DAY') {
      await send(chatId, '⚠️ Вы уже оформили заказ сегодня. В сутки можно оформить не более 1 заказа. Попробуйте завтра.', backKeyboard());
      return;
    }
    throw e;
  }
  await notifyOrder(rec, from);
}

function createOrderFromPayload(order, items, from) {
  const userId = from && from.id != null ? from.id : null;
  if (userId != null && userOrdersToday(userId).length >= MAX_ORDERS_PER_DAY) {
    const e = new Error('ORDER_LIMIT_PER_DAY');
    e.code = 'ORDER_LIMIT_PER_DAY';
    throw e;
  }
  const ids = items.map((it) => it.id).filter((it) => it && findProduct(it));
  if (ids.length) stockMarkSold(ids);

  const numbers = orderNumbers(order, items);
  const payment = order.payment === 'transfer' ? 'transfer' : 'cash';
  const rec = orderCreate({
    userId: from && from.id != null ? from.id : null,
    userName: from ? ([from.first_name, from.last_name].filter(Boolean).join(' ') || 'без имени') : 'гость',
    username: from ? (from.username || '') : '',
    items,
    subtotal: numbers.subtotal,
    discount: numbers.discount,
    ship: numbers.ship,
    total: numbers.total,
    promo: order.promo || null,
    delivery: order.delivery || null,
    phone: normPhone(order.phone),
    bonusUsed: bonusUsedOf(order, numbers),
    payment,
    status: payment === 'transfer' ? 'awaiting_payment' : 'new'
  });
  scheduleTakeForOrder(rec);
  return rec;
}

async function notifyOrder(rec, from) {
  const userId = rec.userId;
  const fakeFrom = from || {
    id: userId,
    first_name: rec.userName || 'гость',
    username: rec.username || ''
  };
  if (ADMIN_CHAT_ID) {
    const sig = orderSignature(rec);
    const now = Date.now();
    for (const [key, ts] of notifiedOrders) {
      if (now - ts > NOTIFY_DEDUPE_MS) notifiedOrders.delete(key);
    }
    if (!sig || !notifiedOrders.has(sig)) {
      if (sig) notifiedOrders.set(sig, now);
      await call('sendMessage', {
        chat_id: ADMIN_CHAT_ID,
        text: adminOrder(rec, fakeFrom),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: adminOrderKeyboard(rec, userId)
      });
    }
  }
  if (userId != null) {
    if (rec.payment === 'transfer') {
      await send(userId, orderSummary(rec) + '\n\n' + payDetailsText(rec), clientOrderKeyboard(rec));
    } else {
      await send(userId, orderSummary(rec), clientOrderKeyboard(rec));
    }
  }
}

async function handlePaymentProof(msg, chatId, from) {
  const rec = awaitingOrderOf(from.id);
  if (!rec) {
    await send(chatId, 'Сейчас нет заказа, ожидающего оплату. Откройте магазин и оформите заказ.', backKeyboard());
    return;
  }
  const fileId = (msg.photo && msg.photo.length ? msg.photo[msg.photo.length - 1].file_id : null)
    || (msg.document && msg.document.file_id)
    || null;
  if (!fileId) {
    await send(chatId, 'Пришлите скриншот картинкой или файлом.', clientOrderKeyboard(rec));
    return;
  }
  orderUpdate(rec.id, {
    status: 'payment_review',
    proofFileId: fileId,
    proofAt: Date.now()
  });

  await send(
    chatId,
    `<b>Скриншот получен</b>\n${LINE}\n\n🧾 Заказ <b>#${esc(rec.id)}</b>\n🔎 Статус: <b>проверяем оплату</b>\n\n<i>Обычно проверка занимает до 15 минут. Мы напишем, как только подтвердим.</i>`,
    clientOrderKeyboard(rec)
  );

  if (ADMIN_CHAT_ID) {
    const caption = `📸 <b>Скриншот оплаты</b>\n${LINE}\n\n🧾 Заказ <b>#${esc(rec.id)}</b> · <b>${money(rec.total)}</b>\n👤 ${esc(rec.userName)}\n🔗 ${rec.username ? '@' + esc(rec.username) : 'нет'}\n🆔 <code>${rec.userId}</code>`;
    const sent = await call('sendPhoto', {
      chat_id: ADMIN_CHAT_ID,
      photo: fileId,
      caption,
      parse_mode: 'HTML',
      reply_markup: adminOrderKeyboard(rec, rec.userId)
    });
    if (!sent.ok) {
      await call('sendDocument', {
        chat_id: ADMIN_CHAT_ID,
        document: fileId,
        caption,
        parse_mode: 'HTML',
        reply_markup: adminOrderKeyboard(rec, rec.userId)
      });
    }
  }
}

async function handleMyOrders(chatId, from) {
  const list = ordersLoad().filter((o) => String(o.userId) === String(from.id)).slice(-5).reverse();
  if (!list.length) {
    await send(chatId, 'У вас пока нет заказов. Откройте магазин кнопкой ниже 👇', mainMenuKeyboard());
    return;
  }
  const rows = list.map((o) => [{
    text: `#${o.id} · ${money(o.total)} · ${STATUS_LABEL[o.status] || o.status}`,
    callback_data: 'orderinfo:' + o.id
  }]);
  rows.push([shopButton()]);
  await send(chatId, `🧾 <b>Ваши заказы</b>\n${LINE}\n\nВыберите заказ, чтобы посмотреть детали или отменить.`, {
    inline_keyboard: rows
  });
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

  if (msg.photo || msg.document) {
    if (msg.chat.type === 'private') {
      try {
        await handlePaymentProof(msg, chatId, from);
      } catch (e) {
        console.error('payment proof error', e);
      }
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
    if (cmd === ADMIN_COMMAND) {
      if (!isAdmin(chatId)) {
        if (isPrivate) await send(chatId, 'Команда доступна только администратору магазина.', backKeyboard());
        return;
      }
      await openAdminPanel(chatId, null);
      return;
    }
    if (cmd === 'start' || cmd === 'menu') {
      await send(chatId, welcomeText(from), mainMenuKeyboard());
      if (isPrivate) await send(chatId, '🛍 Магазин всегда под рукой — кнопка внизу чата:', shopReplyKeyboard());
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
    if (cmd === 'orders' || cmd === 'myorders') {
      await handleMyOrders(chatId, from);
      return;
    }
    if (cmd === 'cancel') {
      const arg = text.split(/\s+/)[1] || '';
      const rec = arg ? orderById(arg.replace(/^#/, '')) : null;
      if (!rec) {
        await handleMyOrders(chatId, from);
        return;
      }
      if (!isAdmin(chatId) && String(rec.userId) !== String(from.id)) {
        await send(chatId, 'Это не ваш заказ.', backKeyboard());
        return;
      }
      const res = rec.status === 'cancelled' ? { ok: true, already: true, released: [] } : cancelOrder(rec, isAdmin(chatId) ? 'admin' : 'client');
      if (!res.ok) {
        await send(chatId, `Заказ #${esc(rec.id)} уже нельзя отменить (статус: ${esc(STATUS_LABEL[rec.status] || rec.status)}).`, backKeyboard());
        return;
      }
      await send(chatId, `🚫 Заказ #${esc(rec.id)} отменён. Товары вернулись в каталог.`, backKeyboard());
      if (String(rec.userId) !== String(chatId)) {
        await send(rec.userId, `🚫 <b>Заказ #${esc(rec.id)} отменён</b>\n\nТовары вернулись в каталог.`, backKeyboard());
      }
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
      json(200, { sold: stockLoad(), schedule: schedulePublic(), today: todayKey() });
      return;
    }

    if (req.method === 'GET' && url === '/api/schedule') {
      json(200, { ok: true, schedule: schedulePublic(), today: todayKey(), days: scheduleDays() });
      return;
    }

    if (req.method === 'GET' && url === '/api/pay') {
      json(200, { ok: true, pay: PAY });
      return;
    }

    if (req.method === 'GET' && url.startsWith('/api/orders/')) {
      const rawPath = url.slice('/api/orders/'.length);
      const qIndex = (req.url || '').indexOf('?');
      const query = new URLSearchParams(qIndex === -1 ? '' : (req.url || '').slice(qIndex + 1));
      const rec = orderById(decodeURIComponent(rawPath));
      if (!rec) {
        json(404, { ok: false, error: 'not found' });
        return;
      }
      if (rec.cancelToken && query.get('token') !== String(rec.cancelToken)) {
        json(403, { ok: false, error: 'forbidden' });
        return;
      }
      json(200, {
        ok: true,
        order: {
          id: rec.id,
          status: rec.status,
          statusLabel: STATUS_LABEL[rec.status] || rec.status,
          total: rec.total,
          payment: rec.payment,
          createdAt: rec.createdAt,
          updatedAt: rec.updatedAt || rec.createdAt,
          hasProof: !!rec.proofFileId
        }
      });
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
        const userId = (payload.user && payload.user.id) || null;
        if (userId != null && userOrdersToday(userId).length >= MAX_ORDERS_PER_DAY) {
          json(200, { ok: false, error: 'order_limit_per_day', max: MAX_ORDERS_PER_DAY });
          return;
        }
        const before = stockLoad();
        const unique = Array.from(new Set(ids));
        if (unique.length > MAX_ORDER_ITEMS) {
          json(400, { ok: false, error: 'too many items', max: MAX_ORDER_ITEMS });
          return;
        }
        const rejected = unique.filter((id) => before.indexOf(id) !== -1);
        if (rejected.length) {
          json(200, { ok: false, sold: before.slice(), rejected });
          return;
        }
        const sold = stockMarkSold(unique);
        const safe = safeItems(payload);
        const numbers = orderNumbers(payload, safe);
        const payment = payload.payment === 'transfer' ? 'transfer' : 'cash';
        const when = scheduleOrderTime(payload.delivery);
        if (when && scheduleOccupied(when.key)[when.time]) {
          stockReleaseIfUnused(unique);
          json(200, { ok: false, sold: stockLoad().slice(), rejected: [], slotBusy: true, slot: when.time, date: when.key, schedule: schedulePublic() });
          return;
        }
        const rec = orderCreate({
          source: 'api',
          userId: (payload.user && payload.user.id) || null,
          userName: (payload.user && payload.user.name) || 'гость',
          username: (payload.user && payload.user.username) || '',
          items: safe,
          subtotal: numbers.subtotal,
          discount: numbers.discount,
          ship: numbers.ship,
          total: numbers.total,
          promo: payload.promo || null,
          delivery: payload.delivery || null,
          phone: normPhone(payload.phone),
          bonusUsed: bonusUsedOf(payload, numbers),
          payment,
          status: payment === 'transfer' ? 'awaiting_payment' : 'new'
        });
        scheduleTakeForOrder(rec);
        json(200, { ok: true, sold: sold.slice(), rejected: [], orderId: rec.id, cancelToken: rec.cancelToken, schedule: schedulePublic() });
        notifyOrder(rec).catch((e) => console.error('notifyOrder error', e && e.message ? e.message : e));
      });
      return;
    }

    if (req.method === 'POST' && url === '/api/cancel') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (Buffer.byteLength(body, 'utf8') > 16 * 1024) req.destroy();
      });
      req.on('end', () => {
        let payload = null;
        try {
          payload = JSON.parse(body || '{}');
        } catch (e) {}
        const rec = orderById(payload && payload.id);
        if (!rec) {
          json(404, { ok: false, error: 'not found' });
          return;
        }
        if (rec.cancelToken && String(payload.token || '') !== String(rec.cancelToken)) {
          json(403, { ok: false, error: 'forbidden' });
          return;
        }
        if (rec.status === 'cancelled') {
          json(200, { ok: true, already: true, orderId: rec.id, sold: stockLoad().slice() });
          return;
        }
        if (rec.status === 'paid') {
          json(200, { ok: false, error: 'paid', orderId: rec.id, sold: stockLoad().slice() });
          return;
        }
        if (!orderIsActive(rec)) {
          json(200, { ok: false, error: 'not active', orderId: rec.id, sold: stockLoad().slice() });
          return;
        }
        cancelOrder(rec, 'client');
        json(200, { ok: true, orderId: rec.id, sold: stockLoad().slice() });
        notifyCancel(rec, 'client').catch((e) => console.error('notifyCancel error', e && e.message ? e.message : e));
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
      { command: 'orders', description: 'Мои заказы и отмена' },
      { command: 'profile', description: 'Профиль и промокод' },
      { command: 'help', description: 'Помощь' },
      { command: 'id', description: 'Мой chat id' }
    ]
  });

  await call('setChatMenuButton', {
    menu_button: API_URL
      ? { type: 'web_app', text: 'Магазин', web_app: { url: webappUrl() } }
      // Без публичного API заказ из мини-аппа может уйти только через
      // sendData, а он доступен лишь при запуске с кнопки клавиатуры.
      : { type: 'commands' }
  });

  const admin = await call('getChat', { chat_id: ADMIN_CHAT_ID }, true);
  if (!admin.ok) {
    console.error('ADMIN_CHAT_ID недоступен: заказы не будут приходить администратору. Проверьте секрет ADMIN_CHAT_ID (узнать id: команда /id в боте).');
  }
  if (!API_URL) {
    console.log('API_URL не задан: мини-апп принимает заказы только через кнопку «Открыть магазин» на нижней клавиатуре чата.');
  }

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
  payDetailsText,
  bonusEarnOf,
  courierScheduleText,
  mainMenuKeyboard,
  shopReplyKeyboard,
  catalogKeyboard,
  itemKeyboard,
  clientOrderKeyboard,
  adminOrderKeyboard,
  findProduct,
  productCount,
  orderById,
  cancelOrder,
  webappUrl,
  startApi,
  stopApi: () => { if (httpServer) { try { httpServer.close(); } catch (e) {} } }
};
