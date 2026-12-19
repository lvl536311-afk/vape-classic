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

async function call(method, payload) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) {
    console.error(method, 'failed:', JSON.stringify(data));
  }
  return data;
}

function money(n) {
  return Number(n || 0).toLocaleString('ru-RU') + ' \u20BD';
}

function mainKeyboard() {
  return {
    inline_keyboard: [
      [{ text: 'Открыть магазин', web_app: { url: WEBAPP_URL } }]
    ]
  };
}

function formatOrder(order, from) {
  const user = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'без имени';
  const username = from.username ? '@' + from.username : 'нет';
  const lines = [];
  lines.push(`Новый заказ в ${SHOP_NAME}`);
  lines.push('');
  lines.push(`Клиент: ${user}`);
  lines.push(`Username: ${username}`);
  lines.push(`ID: ${from.id}`);
  lines.push('');
  lines.push('Состав:');
  (order.items || []).forEach((it) => {
    lines.push(`- ${it.name} x${it.qty} = ${money(it.price * it.qty)}`);
  });
  lines.push('');
  lines.push(`Итого: ${money(order.total)}`);
  return lines.join('\n');
}

async function handleUpdate(update) {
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
      await call('sendMessage', { chat_id: chatId, text: 'Не удалось прочитать заказ. Попробуйте снова.' });
      return;
    }
    const summary = formatOrder(order, from);
    if (ADMIN_CHAT_ID) {
      await call('sendMessage', { chat_id: ADMIN_CHAT_ID, text: summary });
    }
    await call('sendMessage', {
      chat_id: chatId,
      text: `Заказ принят!\n\n${summary}\n\nМы свяжемся с вами для подтверждения.`
    });
    return;
  }

  if (text === '/start' || text.startsWith('/start ')) {
    await call('sendMessage', {
      chat_id: chatId,
      text: `Добро пожаловать в ${SHOP_NAME}!\n\nНажмите кнопку ниже, чтобы открыть каталог и оформить заказ.`,
      reply_markup: mainKeyboard()
    });
    return;
  }

  if (text === '/catalog' || text === '/shop') {
    await call('sendMessage', {
      chat_id: chatId,
      text: 'Каталог:',
      reply_markup: mainKeyboard()
    });
    return;
  }

  if (text === '/id') {
    await call('sendMessage', { chat_id: chatId, text: `Ваш chat id: ${chatId}` });
    return;
  }

  if (text === '/help') {
    await call('sendMessage', {
      chat_id: chatId,
      text: 'Команды:\n/start — открыть магазин\n/catalog — каталог\n/id — узнать chat id\n/help — помощь'
    });
    return;
  }

  await call('sendMessage', {
    chat_id: chatId,
    text: 'Откройте каталог кнопкой ниже.',
    reply_markup: mainKeyboard()
  });
}

async function poll() {
  for (;;) {
    try {
      const data = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] });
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
  const me = await call('getMe', {});
  if (me.ok) console.log('Bot started:', me.result.username);
  await call('setMyCommands', {
    commands: [
      { command: 'start', description: 'Открыть магазин' },
      { command: 'catalog', description: 'Каталог' },
      { command: 'help', description: 'Помощь' },
      { command: 'id', description: 'Мой chat id' }
    ]
  });
  await poll();
})();
