const http = require('http');
const fs = require('fs');
const path = require('path');

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const WEBAPP_URL = process.env.WEBAPP_URL;
const SHOP_NAME = process.env.SHOP_NAME || 'Vape Classic';
const API_URL = (process.env.API_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const PORT = Number(process.env.PORT || 3000);

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN is not set');
  process.exit(1);
}
if (!WEBAPP_URL || !/^https:\/\//.test(WEBAPP_URL)) {
  console.error('WEBAPP_URL must be an https URL (GitHub Pages)');
  process.exit(1);
}

const API = `https://api.telegram.org/bot${BOT_TOKEN}`;
let offset = 0;

const BRAND = 'VAPE CLASSIC';
const LINE = '━━━━━━━━━━━━━━━━━━';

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

const CATALOG = {
  disposable: {
    title: 'Одноразки',
    items: [
      { name: 'SQUIZ! 25000 · Blueberry raspberry lemon', sub: '25 000 затяжек · 1 шт', price: 900, old: 1350, tag: '🔥 900 ₽' },
      { name: 'SQUIZ! 25000 · Rainbow candy', sub: '25 000 затяжек · 1 шт', price: 900, old: 1350, tag: '🔥 900 ₽' }
    ]
  },
  liquid: {
    title: 'Жидкости',
    items: [
      { name: 'МИЛФА САМОУБИЙЦА · Кислая конфета TOXIC', sub: '90 мг · 1 шт', price: 550, old: 0, tag: '' },
      { name: 'RICK AND MORTY RUSSIA · Энергетик ананас', sub: '70 мг · 1 шт', price: 550, old: 0, tag: '' },
      { name: 'ЗЛАЯ МОНАШКА TPL SOUR · Кислая яблочная шипучка', sub: '70 мг · 1 шт', price: 500, old: 0, tag: 'Хит' },
      { name: 'PODONKI MALASIAN · Гуава маракуйя', sub: '70 мг · 1 шт', price: 450, old: 0, tag: '' },
      { name: 'PODONKI MALASIAN · Розовый лимонад', sub: '70 мг · 1 шт', price: 450, old: 0, tag: '' },
      { name: 'ЗЛАЯ МОНАШКА · Клубнично ежевичный морс', sub: '70 мг · 1 шт', price: 550, old: 0, tag: '' },
      { name: 'OGGO KILLERША TPL RED · Арбузная шипучка', sub: '80 мг · 1 шт', price: 600, old: 0, tag: '' },
      { name: 'OGGO KILLERША TPL RED · Flash гранат', sub: '80 мг · 1 шт', price: 600, old: 0, tag: '' }
    ]
  },
  snus: {
    title: 'Снюс',
    items: [
      { name: 'D.L.T.A HUMSTER · Buble-gum mint', sub: '155,5 мг · 1 шт', price: 450, old: 0, tag: '' },
      { name: 'ISTERIKA ГРЕХ LETHAL · Кислые ягоды', sub: '190 мг · 1 шт', price: 500, old: 0, tag: '' },
      { name: 'ISTERIKA ГРЕХ LETHAL · Грушевый лимонад', sub: '190 мг · 1 шт', price: 500, old: 0, tag: '' },
      { name: 'ICEBURN Toffifee', sub: '150 мг · 2 шт', price: 500, old: 0, tag: '' },
      { name: 'ICEBURN BLACK EDITION · Black peach', sub: '150 мг · 2 шт', price: 500, old: 0, tag: '' },
      { name: 'ICEBURN BLACK EDITION · Black energy', sub: '150 мг · 2 шт', price: 500, old: 0, tag: '' },
      { name: 'DRYMOST BLACK TORNADO · Perry perry', sub: '200 мг · 2 шт', price: 600, old: 0, tag: 'Хит' },
      { name: 'DRYMOST BLACK TORNADO · Merry cherry', sub: '200 мг · 2 шт', price: 600, old: 0, tag: 'Хит' },
      { name: 'DRYMOST ARMAGEDDON · Cherry pepper', sub: '200 мг · 1 шт', price: 600, old: 0, tag: '' },
      { name: 'ЗЛАЯ МОНАШКА 120 мг · Клюква малина', sub: '120 мг · 1 шт', price: 500, old: 0, tag: '' }
    ]
  },
  coils: {
    title: 'Испарители',
    items: [
      { name: 'GEEKVAPE 50–58W', sub: 'Испаритель · 3 шт', price: 350, old: 0, tag: '' },
      { name: 'GEEKVAPE 30–38W', sub: 'Испаритель · 12 шт', price: 350, old: 0, tag: '' },
      { name: 'SMOANT 70–90W', sub: 'Испаритель · 3 шт', price: 350, old: 0, tag: '' },
      { name: 'XROS 0,6 Ом', sub: 'Испаритель · 2 шт', price: 350, old: 0, tag: '' }
    ]
  },
  device: {
    title: 'Устройства',
    items: [
      { name: 'XROS 6 — AZURE FLOW', sub: 'POD-система · 1 шт', price: 2500, old: 0, tag: 'New' },
      { name: 'XROS 6 MINI — LEATHER PINK', sub: 'POD-система · 1 шт', price: 2000, old: 0, tag: '' }
    ]
  },
  plates: {
    title: 'Пластинки',
    items: [
      { name: 'LOOP · Манго', sub: 'Пластинки · 1 шт', price: 450, old: 0, tag: '' },
      { name: 'LOOP · Мультифрукт сок', sub: 'Пластинки · 1 шт', price: 450, old: 0, tag: '' },
      { name: 'LOOP · Спрайт', sub: 'Пластинки · 1 шт', price: 450, old: 0, tag: '' }
    ]
  },
  combo: {
    title: 'Комплекты',
    items: [
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Барбарис малина', sub: 'Комплект: под + жижа 70 мг · 2 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Груша виноград', sub: 'Комплект: под + жижа 70 мг · 2 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Кислый апельсин малина', sub: 'Комплект: под + жижа 70 мг · 3 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Сочная дыня', sub: 'Комплект: под + жижа 70 мг · 2 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Кислый киви', sub: 'Комплект: под + жижа 70 мг · 2 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Кислая смородина черника', sub: 'Комплект: под + жижа 70 мг · 2 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO FEELIN 2 PRO + ЧЁРНАЯ ВДОВА · Ежевичный лимонад', sub: 'Комплект: под + жижа 70 мг · 1 шт', price: 800, old: 900, tag: '800 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #3 Ананасовый сироп', sub: 'Комплект: под + жижа 50 мг · 6 шт', price: 450, old: 600, tag: '450 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #4 Смородина', sub: 'Комплект: под + жижа 50 мг · 21 шт', price: 450, old: 600, tag: '450 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #5 Цитрус', sub: 'Комплект: под + жижа 50 мг · 14 шт', price: 450, old: 600, tag: '450 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #6 Чизкейк с карамелью', sub: 'Комплект: под + жижа 50 мг · 3 шт', price: 450, old: 600, tag: '450 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #8 Тархун из детства', sub: 'Комплект: под + жижа 50 мг · 7 шт', price: 450, old: 600, tag: '450 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #9 Сочный манго', sub: 'Комплект: под + жижа 50 мг · 2 шт', price: 450, old: 600, tag: '450 ₽' },
      { name: 'BRUSKO MICOOL / DABBLER + MARVEL · #10 Клюква', sub: 'Комплект: под + жижа 50 мг · 8 шт', price: 450, old: 600, tag: '450 ₽' }
    ]
  }
};

async function call(method, payload) {
  try {
    const res = await fetch(`${API}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) console.error(method, 'failed:', JSON.stringify(data));
    return data;
  } catch (e) {
    console.error(method, 'network error:', e && e.message ? e.message : e);
    return { ok: false, error: e && e.message ? e.message : String(e) };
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

function tagLine(tag) {
  if (!tag) return '';
  if (tag === 'NEW') return ' · <b>NEW</b>';
  if (tag === 'ХИТ') return ' · <b>ХИТ</b>';
  return ' · <b>' + esc(tag) + '</b>';
}

function mainMenu() {
  return {
    inline_keyboard: [
      [{ text: '🛍  Открыть магазин', web_app: { url: webappUrl() } }],
      [
        { text: '🔥  Одноразки', callback_data: 'cat:disposable' },
        { text: '🧪  Жидкости', callback_data: 'cat:liquid' }
      ],
      [
        { text: '💧  Снюс', callback_data: 'cat:snus' },
        { text: '⚙️  Испарители', callback_data: 'cat:coils' }
      ],
      [
        { text: '💨  Устройства', callback_data: 'cat:device' },
        { text: '🍬  Пластинки', callback_data: 'cat:plates' }
      ],
      [
        { text: '🎁  Комплекты', callback_data: 'cat:combo' },
        { text: '🎟  Промокод', callback_data: 'info:promo' }
      ],
      [
        { text: '🚚  Доставка', callback_data: 'info:delivery' },
        { text: '💳  Оплата', callback_data: 'info:pay' }
      ],
      [{ text: 'ℹ️  О магазине', callback_data: 'info:about' }]
    ]
  };
}

function backMenu() {
  return {
    inline_keyboard: [
      [{ text: '🛍  Открыть магазин', web_app: { url: webappUrl() } }],
      [{ text: '◀️  В меню', callback_data: 'menu' }]
    ]
  };
}

function welcomeText(from) {
  const name = from && from.first_name ? esc(from.first_name) : 'друг';
  return [
    '<b>VAPE CLASSIC</b>',
    '<i>вейп-магазин нового формата</i>',
    LINE,
    '',
    `Привет, <b>${name}</b>! 👋`,
    '',
    'У нас <b>500+ вкусов</b>, оригинальные устройства и <b>быстрая доставка</b> по городу.',
    '',
    '📦 Бесплатная доставка от 3 000 ₽',
    '⚡️ Свежие вкусы каждый день',
    '🔞 Только для совершеннолетних',
    '',
    '🎁 Промокод на первый заказ: <code>NewVAPE</code> — скидка 20%',
    '',
    '<i>Выберите раздел ниже или откройте мини-приложение.</i>'
  ].join('\n');
}

function catalogText(key) {
  const cat = CATALOG[key];
  if (!cat) return '';
  const rows = cat.items.map((it) => {
    const price = it.old
      ? `<b>${money(it.price)}</b>  <s>${money(it.old)}</s>`
      : `<b>${money(it.price)}</b>`;
    return `▪️ <b>${esc(it.name)}</b>${tagLine(it.tag)}\n     <i>${esc(it.sub)}</i> · ${price}`;
  });
  return [
    `<b>${esc(cat.title)}</b>`,
    LINE,
    '',
    rows.join('\n\n'),
    '',
    '<i>Полный каталог с фото и корзиной — в мини-приложении.</i>'
  ].join('\n');
}

function catalogKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🛍  Открыть магазин', web_app: { url: webappUrl() } }],
      [
        { text: '🔥 Одноразки', callback_data: 'cat:disposable' },
        { text: '🧪 Жидкости', callback_data: 'cat:liquid' }
      ],
      [
        { text: '💧 Снюс', callback_data: 'cat:snus' },
        { text: '⚙️ Испарители', callback_data: 'cat:coils' }
      ],
      [
        { text: '💨 Устройства', callback_data: 'cat:device' },
        { text: '🍬 Пластинки', callback_data: 'cat:plates' }
      ],
      [
        { text: '🎁 Комплекты', callback_data: 'cat:combo' },
        { text: '◀️ В меню', callback_data: 'menu' }
      ]
    ]
  };
}

const INFO = {
  delivery: [
    '<b>Доставка</b>',
    LINE,
    '',
    '🚀 <b>Быстрая доставка</b> по городу',
    '📦 <b>От 3 000 ₽</b> — бесплатно',
    '🕙 Работаем ежедневно <b>10:00 — 22:00</b>',
    '💬 Самовывоз — <b>ул. Бабича, 17к2</b>',
    '',
    '<i>Курьер свяжется с вами перед выездом.</i>'
  ].join('\n'),
  pay: [
    '<b>Оплата</b>',
    LINE,
    '',
    '💳 Картой онлайн или курьеру',
    '💵 Наличными при получении',
    '📱 Переводом по СБП',
    '',
    '🎁 Промокод <code>NewVAPE</code> — <b>−20%</b> на первый заказ'
  ].join('\n'),
  about: [
    '<b>О магазине</b>',
    LINE,
    '',
    'Vape Classic — вейп-шоп с проверенным ассортиментом:',
    '',
    '✔️ только оригинальные устройства',
    '✔️ 500+ вкусов в наличии',
    '✔️ обмен брака в день обращения',
    '✔️ помощь с выбором 24/7',
    '',
    `🌐 <a href="${webappUrl()}">Мини-приложение</a>`,
    '',
    '<i>Продажа несовершеннолетним запрещена. 18+</i>'
  ].join('\n'),
  promo: [
    '🎁 <b>Промокод на первый заказ</b>',
    LINE,
    '',
    'Ваша скидка <b>−20%</b> по коду:',
    '',
    '<code>NewVAPE</code>',
    '',
    '<i>Введите его при оформлении заказа в мини-приложении.</i>'
  ].join('\n')
};

function orderSummary(order) {
  const rows = (order.items || []).map(
    (it) => `▪️ ${esc(it.name)}\n     ${it.qty} × ${money(it.price)} = <b>${money(it.price * it.qty)}</b>`
  );
  const total = Number(order.total || 0);
  const subtotal = Number(order.subtotal || total);
  const discount = Number(order.discount || 0);
  const ship = total >= 3000 ? 'бесплатно' : '300 ₽';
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
  const d = order.delivery || null;
  const dlvTitle = d ? (d.mode === 'pickup' ? '🏬 Самовывоз' : '🚚 Доставка курьером') : '🚚 Доставка';
  lines.push(`Доставка: <b>${ship}</b>`);
  if (d) {
    lines.push(`${dlvTitle}: <b>${esc(d.place || '—')}</b>`);
    lines.push(`🗓 Дата и время: <b>${esc(d.dateLabel || d.date || '—')}</b> в <b>${esc(d.time || '—')}</b>`);
  }
  lines.push(`Итого: <b>${money(total)}</b>`);
  lines.push('');
  lines.push('<i>Мы свяжемся с вами для подтверждения.</i>');
  return lines.join('\n');
}

function adminOrder(order, from) {
  const user = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'без имени';
  const username = from.username ? '@' + from.username : 'нет';
  const rows = (order.items || []).map(
    (it) => `▪️ ${esc(it.name)}\n     ${it.qty} × ${money(it.price)} = <b>${money(it.price * it.qty)}</b>`
  );
  const total = Number(order.total || 0);
  const subtotal = Number(order.subtotal || total);
  const discount = Number(order.discount || 0);
  const lines = [
    '🛒 <b>НОВЫЙ ЗАКАЗ</b>',
    LINE,
    '',
    `👤 <b>${esc(user)}</b>`,
    `🔗 ${esc(username)}`,
    `🆔 <code>${from.id}</code>`,
    '',
    rows.join('\n\n'),
    '',
    LINE
  ];
  if (discount > 0) {
    lines.push(`🎁 Промокод: <b>${esc(order.promo || '—')}</b> (−${money(discount)})`);
  }
  lines.push(`💵 Товары: <b>${money(subtotal)}</b>`);
  lines.push(`💰 <b>Итого: ${money(total)}</b>`);
  lines.push(`🚚 Доставка: ${total >= 3000 ? 'бесплатно' : '300 ₽'}`);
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
  return {
    inline_keyboard: [
      [{ text: '💬 Написать клиенту', url: `tg://user?id=${userId}` }],
      [{ text: '🛍 Открыть магазин', web_app: { url: webappUrl() } }]
    ]
  };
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

async function handleCallback(q) {
  const chatId = q.message && q.message.chat ? q.message.chat.id : q.from.id;
  const data = q.data || '';
  await call('answerCallbackQuery', { callback_query_id: q.id });

  if (data === 'menu') {
    await call('editMessageText', {
      chat_id: chatId,
      message_id: q.message.message_id,
      text: welcomeText(q.from),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: mainMenu()
    });
    return;
  }

  if (data.startsWith('cat:')) {
    const key = data.slice(4);
    await call('editMessageText', {
      chat_id: chatId,
      message_id: q.message.message_id,
      text: catalogText(key),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: catalogKeyboard()
    });
    return;
  }

  if (data.startsWith('info:')) {
    const key = data.slice(5);
    await call('editMessageText', {
      chat_id: chatId,
      message_id: q.message.message_id,
      text: INFO[key] || INFO.about,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: backMenu()
    });
  }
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
  if (!msg) return;
  const chatId = msg.chat.id;
  const from = msg.from || msg.chat;
  const text = (msg.text || '').trim();

  if (msg.web_app_data) {
    let order = null;
    try {
      order = JSON.parse(msg.web_app_data.data);
    } catch (e) {
      console.error('bad web_app_data', msg.web_app_data.data);
    }
    if (!order || !Array.isArray(order.items)) {
      await send(chatId, '⚠️ Не удалось прочитать заказ. Откройте магазин и попробуйте снова.', mainMenu());
      return;
    }
    const orderIds = order.items
      .map((it) => (it && typeof it.id === 'string' ? it.id : null))
      .filter(Boolean);
    if (orderIds.length) stockMarkSold(orderIds);
    if (ADMIN_CHAT_ID) {
      await call('sendMessage', {
        chat_id: ADMIN_CHAT_ID,
        text: adminOrder(order, from),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: adminKeyboard(from.id)
      });
    }
    await send(chatId, orderSummary(order), {
      inline_keyboard: [
        [{ text: '🛍  Вернуться в магазин', web_app: { url: webappUrl() } }]
      ]
    });
    return;
  }

  if (text === '/start' || text.startsWith('/start ')) {
    await send(chatId, welcomeText(from), mainMenu());
    return;
  }

  if (text === '/catalog' || text === '/shop' || text === 'Каталог') {
    await send(chatId, catalogText('disposable'), catalogKeyboard());
    return;
  }

  if (text === '/help') {
    await send(
      chatId,
      [
        '<b>Помощь</b>',
        LINE,
        '',
        '/start — главное меню',
        '/catalog — каталог',
        '/id — узнать свой chat id',
        '/help — эта справка',
        '',
        '<i>Заказ оформляется в мини-приложении.</i>'
      ].join('\n'),
      mainMenu()
    );
    return;
  }

  if (text === '/id') {
    await send(chatId, `🆔 Ваш chat id: <code>${chatId}</code>`, backMenu());
    return;
  }

  if (text === '/profile' || text === 'Профиль') {
    const uname = from.username ? '@' + esc(from.username) : 'не указан';
    const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'друг';
    await send(
      chatId,
      [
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
      ].join('\n'),
      mainMenu()
    );
    return;
  }

  // promo activation straight in chat
  const promoKey = text.replace(/\s+/g, '').toUpperCase();
  if (promoKey === 'NEWVAPE') {
    await send(
      chatId,
      [
        '✅ <b>Промокод активирован</b>',
        LINE,
        '',
        'Код: <code>NewVAPE</code>',
        'Скидка: <b>−20%</b> на первый заказ',
        '',
        '<i>Применится автоматически при оформлении в мини-приложении.</i>'
      ].join('\n'),
      mainMenu()
    );
    return;
  }

  await send(chatId, 'Откройте магазин кнопкой ниже 👇', mainMenu());
}

/* ---------- shared stock (sold ids) ---------- */

const STOCK_FILE = process.env.STOCK_FILE || path.join(__dirname, 'data', 'stock.json');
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

function startApi() {
  const server = http.createServer((req, res) => {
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

    if (req.method === 'GET' && url === '/api/stock') {
      json(200, { sold: stockLoad() });
      return;
    }

    if (req.method === 'POST' && url === '/api/order') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 256 * 1024) req.destroy();
      });
      req.on('end', () => {
        let payload = null;
        try {
          payload = JSON.parse(body || '{}');
        } catch (e) {}
        const items = payload && Array.isArray(payload.items) ? payload.items : [];
        const ids = items
          .map((it) => (it && typeof it.id === 'string' ? it.id : null))
          .filter(Boolean);
        if (!ids.length) {
          json(400, { ok: false, error: 'no items' });
          return;
        }
        const before = stockLoad();
        const rejected = ids.filter((id) => before.indexOf(id) !== -1);
        if (rejected.length) {
          json(200, { ok: false, sold: before.slice(), rejected: rejected });
          return;
        }
        const sold = stockMarkSold(ids);
        json(200, { ok: true, sold: sold, rejected: [] });
      });
      return;
    }

    json(404, { ok: false, error: 'not found' });
  });

  server.on('error', (e) => console.error('api error:', e.message));
  server.listen(PORT, () => console.log('Stock API on port ' + PORT + (API_URL ? ' (' + API_URL + ')' : '')));
}

async function poll() {
  for (;;) {
    try {
      const data = await call('getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message', 'callback_query']
      });
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          try {
            await handleUpdate(update);
          } catch (e) {
            console.error('handleUpdate error', e);
          }
        }
      }
    } catch (e) {
      console.error('poll error', e.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

(async () => {
  startApi();
  for (;;) {
    const me = await call('getMe', {});
    if (me.ok) {
      console.log('Bot started:', me.result.username);
      break;
    }
    console.error('getMe failed, retry in 5s...');
    await new Promise((r) => setTimeout(r, 5000));
  }

  await call('setMyCommands', {
    commands: [
      { command: 'start', description: 'Главное меню' },
      { command: 'catalog', description: 'Каталог' },
      { command: 'profile', description: 'Профиль и промокоды' },
      { command: 'help', description: 'Помощь' },
      { command: 'id', description: 'Мой chat id' }
    ]
  });

  await poll();
})();
