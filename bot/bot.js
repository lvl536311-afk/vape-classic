const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const WEBAPP_URL = process.env.WEBAPP_URL;
const SHOP_NAME = process.env.SHOP_NAME || 'Vape Classic';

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

const CATALOG = {
  disposable: {
    title: 'Одноразки',
    items: [
      { name: 'Elf Bar BC10000', sub: '10 000 затяжек', price: 1490, old: 1890, tag: 'ХИТ' },
      { name: 'Lost Mary MO20000 Pro', sub: '20 000 затяжек', price: 1990, old: 0, tag: 'NEW' },
      { name: 'Lost Mary BM5000', sub: '5 000 затяжек', price: 1290, old: 0, tag: 'NEW' },
      { name: 'HQD Ultima 8000', sub: '8 000 затяжек', price: 990, old: 1290, tag: '−23%' }
    ]
  },
  pod: {
    title: 'POD-системы',
    items: [
      { name: 'Voopoo Argus P2', sub: '1100 мА·ч · 30 Вт', price: 2490, old: 2990, tag: 'ХИТ' },
      { name: 'Elf Bar ELFX', sub: '850 мА·ч · 25 Вт', price: 1790, old: 0, tag: '' },
      { name: 'HQD Pro Box', sub: '900 мА·ч · 22 Вт', price: 1590, old: 1990, tag: '−20%' }
    ]
  },
  liquid: {
    title: 'Жидкости',
    items: [
      { name: 'Jam Monster Blueberry', sub: '30 мл · 20 мг', price: 690, old: 0, tag: '' },
      { name: 'Chaser Cherry Bomb', sub: '30 мл · 20 мг', price: 590, old: 750, tag: '−21%' },
      { name: 'BAD Drip More', sub: '60 мл · 3 мг', price: 750, old: 0, tag: '' }
    ]
  },
  other: {
    title: 'Картриджи и расходники',
    items: [
      { name: 'Картридж Elf Bar ELFA', sub: '2 мл · 0.8 Ом', price: 350, old: 0, tag: '' },
      { name: 'Картридж Voopoo V.Thru', sub: '3 мл · 0.7 Ом', price: 390, old: 0, tag: '' },
      { name: 'Испаритель PnP Voopoo', sub: '0.15 Ом · 5 шт', price: 450, old: 0, tag: '' }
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
      [{ text: '🛍  Открыть магазин', web_app: { url: WEBAPP_URL } }],
      [
        { text: '🔥  Популярное', callback_data: 'cat:disposable' },
        { text: '💨  POD-системы', callback_data: 'cat:pod' }
      ],
      [
        { text: '🧪  Жидкости', callback_data: 'cat:liquid' },
        { text: '⚙️  Расходники', callback_data: 'cat:other' }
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
      [{ text: '🛍  Открыть магазин', web_app: { url: WEBAPP_URL } }],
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
      [{ text: '🛍  Открыть магазин', web_app: { url: WEBAPP_URL } }],
      [
        { text: '🔥 Одноразки', callback_data: 'cat:disposable' },
        { text: '💨 POD-системы', callback_data: 'cat:pod' }
      ],
      [
        { text: '🧪 Жидкости', callback_data: 'cat:liquid' },
        { text: '⚙️ Расходники', callback_data: 'cat:other' }
      ],
      [
        { text: '🎁 Промокод', callback_data: 'info:promo' },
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
    `🌐 <a href="${WEBAPP_URL}">Мини-приложение</a>`,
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
      [{ text: '🛍 Открыть магазин', web_app: { url: WEBAPP_URL } }]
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
        [{ text: '🛍  Вернуться в магазин', web_app: { url: WEBAPP_URL } }]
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
