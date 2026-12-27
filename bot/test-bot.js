process.env.BOT_TOKEN = 'test:token';
process.env.WEBAPP_URL = 'https://lvl536311-afk.github.io/vape-classic/';
process.env.API_URL = 'https://api.example.com';
process.env.ADMIN_CHAT_ID = '999';
process.env.STOCK_FILE = require('path').join(process.env.TEMP, 'kilo', 'stock-bot-test.json');
process.env.ORDERS_FILE = require('path').join(process.env.TEMP, 'kilo', 'orders-bot-test.json');
process.env.SCHEDULE_FILE = require('path').join(process.env.TEMP, 'kilo', 'schedule-bot-test.json');
const fs = require('fs');
try { fs.unlinkSync(process.env.STOCK_FILE); } catch (e) {}
try { fs.unlinkSync(process.env.ORDERS_FILE); } catch (e) {}
try { fs.unlinkSync(process.env.SCHEDULE_FILE); } catch (e) {}

const calls = [];
global.fetch = async (url, opts) => {
  const method = String(url).split('/').pop();
  const body = opts && opts.body ? JSON.parse(opts.body) : {};
  calls.push({ method, body });
  if (method === 'getMe') return { json: async () => ({ ok: true, result: { id: 42, username: 'VapeClassicbot' } }) };
  if (method === 'editMessageText' && body.text && body.text.includes('same')) {
    return { json: async () => ({ ok: false, description: 'Bad Request: message is not modified' }) };
  }
  return { json: async () => ({ ok: true, result: { message_id: 7 } }) };
};

const bot = require('../bot/bot.js');
bot.setBotIdentity(42, 'VapeClassicbot');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); }
}
function last() { return calls[calls.length - 1]; }
function reset() { calls.length = 0; }

(async () => {
  ok('catalog 18', bot.productCount() === 18, bot.productCount());
  ok('webapp url has api', bot.webappUrl().includes('api=https'), bot.webappUrl());

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1, first_name: 'Ann' }, text: '/start' } });
  const welcome = calls.find((c) => c.body.text && c.body.text.includes('VAPE CLASSIC'));
  ok('/start sends message', !!welcome);
  const kb = welcome.body.reply_markup.inline_keyboard;
  ok('/start has shop button', kb[0][0].web_app.url.includes('api=https'));
  const catBtns = kb.flat().filter((b) => b.callback_data && b.callback_data.startsWith('cat:'));
  ok('/start has 7 categories', catBtns.length === 7, catBtns.length);
  const replyKb = calls.find((c) => c.body.reply_markup && c.body.reply_markup.keyboard);
  ok('/start sends shop reply keyboard', !!replyKb && replyKb.body.reply_markup.keyboard[0][0].web_app.url.includes('api=https'), JSON.stringify(replyKb && replyKb.body.reply_markup));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/start@OtherBot' } });
  ok('foreign /start@ ignored', calls.length === 0, calls.length);

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/start@VapeClassicbot' } });
  ok('own /start@ handled', last().method === 'sendMessage');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c1', from: { id: 1 }, message: { message_id: 5, chat: { id: 1, type: 'private' } }, data: 'cat:liquid' } });
  ok('callback answers first', calls[0].method === 'answerCallbackQuery');
  ok('cat edits message', last().method === 'editMessageText' && last().body.text.includes('Жидкости'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c2', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'cat:nope' } });
  ok('bad cat answered with alert', calls[0].body.text && calls[0].body.show_alert !== true);
  ok('bad cat falls back to menu', last().body.text.includes('VAPE CLASSIC'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c3', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'item:p3' } });
  ok('item opens', last().body.text.includes('MONSTER') && last().body.reply_markup.inline_keyboard[1][0].callback_data === 'cat:liquid');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c4', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'stale' } });
  ok('stale callback answered with hint', calls[0].body.text && calls[0].body.show_alert !== true);

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c5', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'info:delivery' } });
  ok('info delivery', last().body.text.includes('Бабича'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c6', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'menu' } });
  ok('menu returns welcome', last().body.text.includes('Привет'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: 'привет' } });
  ok('free text -> shop hint', last().body.text.includes('Откройте магазин'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: 'newvape' } });
  ok('promo text', last().body.text.includes('NewVAPE'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/unknown' } });
  ok('unknown cmd -> help', last().body.text.includes('Помощь'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: -100, type: 'group' }, from: { id: 3 }, text: 'привет всем' } });
  ok('group chatter ignored', calls.length === 0, calls.length);

  reset();
  await bot.handleUpdate({ message: { chat: { id: -100, type: 'group' }, from: { id: 3 }, text: '/start@VapeClassicbot' } });
  ok('group /start@bot handled', last().method === 'sendMessage');
  ok('group /start has no reply keyboard', !calls.some((c) => c.body.reply_markup && c.body.reply_markup.keyboard));

  reset();
  await bot.handleUpdate({
    message: {
      chat: { id: 1, type: 'private' },
      from: { id: 1, first_name: 'Ann', username: 'ann' },
      web_app_data: { data: JSON.stringify({ total: 1600, subtotal: 1800, discount: 200, promo: 'NewVAPE', delivery: { mode: 'delivery', place: 'Ярославль, ул. Мира 5', dateLabel: '20 декабря, воскресенье', time: '12:30' }, items: [{ id: 'p1', name: 'SQUIZ! 25000', qty: 2, price: 900 }] }) }
    }
  });
  const adminMsg = calls.find((c) => c.body.chat_id === '999');
  ok('order -> admin', !!adminMsg && adminMsg.body.text.includes('НОВЫЙ ЗАКАЗ'));
  ok('order -> client summary', calls.some((c) => c.body.chat_id === 1 && c.body.text && c.body.text.includes('Заказ #')), calls.map((c) => c.body.text && c.body.text.slice(0, 40)));
  ok('order delivery 100 for <3000', calls.some((c) => c.body.text && c.body.text.includes('Доставка: <b>100 ₽</b>')));
  ok('order marks stock', JSON.parse(fs.readFileSync(process.env.STOCK_FILE, 'utf8')).sold.includes('p1'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, web_app_data: { data: 'not json' } } });
  ok('bad order data -> warning', last().body.text.includes('Не удалось прочитать заказ'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, web_app_data: { data: JSON.stringify({ items: [] }) } } });
  ok('empty order -> warning', last().body.text.includes('Не удалось прочитать заказ'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c7', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'cat:disposable' } });
  ok('sold item hidden in catalog', !last().body.text.includes('Blueberry raspberry lemon'), last().body.text.slice(0, 200));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c8', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'item:p1' } });
  ok('sold item alert', calls[0].body.show_alert === true && calls[0].body.text.includes('продан'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c9', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'menu' } });
  ok('menu after stock still ok', last().body.text.includes('VAPE CLASSIC'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/id' } });
  ok('/id', last().body.text.includes('<code>1</code>'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/catalog' } });
  ok('/catalog', last().body.text.includes('Одноразки'));

  const apiOrder = {
    type: 'order',
    total: 1200,
    subtotal: 1200,
    discount: 0,
    ship: 0,
    delivery: { mode: 'pickup', place: 'Самовывоз', date: '21 декабря', time: '18:00' },
    items: [{ id: 'p2', name: 'API order item', qty: 1, price: 1200 }],
    user: { id: 777, name: 'Bob Buyer', username: 'bob' }
  };
  reset();
  await bot.notifyAdminOrder(apiOrder, { id: 777, first_name: 'Bob Buyer', username: 'bob' });
  const apiAdminMsg = calls.find((c) => c.body.chat_id === '999');
  ok('api order -> admin', !!apiAdminMsg && apiAdminMsg.body.text.includes('API order item'));
  ok('api order admin keyboard has client link', apiAdminMsg.body.reply_markup.inline_keyboard[0][0].url === 'tg://user?id=777');

  reset();
  await bot.handleUpdate({
    message: {
      chat: { id: 777, type: 'private' },
      from: { id: 777, first_name: 'Bob Buyer', username: 'bob' },
      web_app_data: { data: JSON.stringify(apiOrder) }
    }
  });
  ok('duplicate order notifies admin once', !calls.some((c) => c.body.chat_id === '999'), JSON.stringify(calls.map((c) => c.method)));
  ok('duplicate order still sends client summary', calls.some((c) => c.body.chat_id === 777 && c.body.text && c.body.text.includes('Заказ #')));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/orders' } });
  const ordersKb = last().body.reply_markup.inline_keyboard;
  ok('/orders lists order', ordersKb[0][0].callback_data === 'orderinfo:1001', JSON.stringify(ordersKb[0][0]));

  reset();
  await bot.handleUpdate({
    message: {
      chat: { id: 1, type: 'private' },
      from: { id: 1, first_name: 'Ann', username: 'ann' },
      web_app_data: { data: JSON.stringify({ payment: 'transfer', subtotal: 900, discount: 0, ship: 0, total: 900, delivery: { mode: 'pickup', place: 'Vape Classic · Бабича, ул. Бабича, 17к2', dateLabel: '21 декабря, понедельник', time: '10:00' }, items: [{ id: 'p2', name: 'SQUIZ! 25000 · Blueberry', qty: 1, price: 900 }] }) }
    }
  });
  const transferId = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.slice(-1)[0].id;
  ok('transfer order -> waiting payment', JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.slice(-1)[0].status === 'awaiting_payment');
  const clientTransfer = calls.filter((c) => c.body.chat_id === 1 && c.body.text && c.body.text.includes('Заказ #'));
  ok('transfer order -> single client message', clientTransfer.length === 1, clientTransfer.length);
  ok('transfer order -> message has pay details', clientTransfer.length === 1 && clientTransfer[0].body.text.includes('Оплата переводом') && clientTransfer[0].body.text.includes('Получатель') && clientTransfer[0].body.text.includes('Телефон'), clientTransfer[0] && clientTransfer[0].body.text);
  ok('transfer order -> payinfo button', calls.some((c) => c.body.chat_id === 1 && c.body.reply_markup && JSON.stringify(c.body.reply_markup).includes('payinfo:' + transferId)));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1, first_name: 'Ann' }, photo: [{ file_id: 'small' }, { file_id: 'big-file-id' }] } });
  const adminProof = calls.find((c) => c.method === 'sendPhoto' && c.body.chat_id === '999');
  ok('proof -> admin photo', !!adminProof && adminProof.body.photo === 'big-file-id', JSON.stringify(calls.map((c) => c.method)));
  ok('proof -> status payment_review', JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.slice(-1)[0].status === 'payment_review');
  ok('proof -> client ack', calls.some((c) => c.body.chat_id === 1 && c.body.text && c.body.text.includes('Скриншот получен')));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c10', from: { id: 1 }, message: { message_id: 6, chat: { id: 1 } }, data: 'payok:' + transferId } });
  ok('non-admin cannot payok', calls[0].body.show_alert === true && JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.find((o) => o.id === transferId).status === 'payment_review');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c11', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'payok:' + transferId } });
  ok('admin payok sets paid', JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.find((o) => o.id === transferId).status === 'paid');
  ok('admin payok notifies client', calls.some((c) => c.body.chat_id === 1 && c.body.text && c.body.text.includes('оплачен')));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c12', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'cancelsure:1001' } });
  ok('cancelsure asks confirm', last().method === 'sendMessage' && JSON.stringify(last().body.reply_markup).includes('cancel:1001'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c13', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'cancel:1001' } });
  const afterCancel = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.find((o) => o.id === '1001');
  ok('cancel sets cancelled', afterCancel.status === 'cancelled');
  ok('cancel releases stock', !JSON.parse(fs.readFileSync(process.env.STOCK_FILE, 'utf8')).sold.includes('p1'));
  ok('cancel notifies admin', calls.some((c) => c.body.chat_id === '999' && c.body.text && c.body.text.includes('Клиент отменил')));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'c14', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'cancel:' + transferId } });
  ok('paid order cannot be cancelled', calls[0].body.show_alert === true && calls[0].body.text.includes('менеджер'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'b1', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'deliver:' + transferId } });
  ok('non-admin cannot deliver', calls[0].body.show_alert === true && JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.find((o) => o.id === transferId).status === 'paid');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'b2', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'deliver:' + transferId } });
  const deliveredRec = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.find((o) => o.id === transferId);
  ok('admin marks delivered', deliveredRec.status === 'delivered');
  const bonusMsg = calls.find((c) => c.body.chat_id === 1 && c.body.reply_markup && JSON.stringify(c.body.reply_markup).includes('bonus=' + transferId));
  ok('delivery sends bonus link', !!bonusMsg && JSON.stringify(bonusMsg.body.reply_markup).includes('b=45'), bonusMsg && JSON.stringify(bonusMsg.body.reply_markup));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'b3', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'deliver:1001' } });
  ok('cancelled order cannot be delivered', calls[0].body.show_alert === true && calls[0].body.text.includes('отменён'));

  reset();
  await bot.notifyAdminOrder(
    { total: 850, subtotal: 900, discount: 0, ship: 0, bonusUsed: 100, phone: '+79092799943', delivery: { mode: 'pickup' }, items: [{ id: 'p4', name: 'Bonus item', qty: 1, price: 900 }], user: { id: 778, name: 'Bonus Buyer' } },
    { id: 778, first_name: 'Bonus Buyer' }
  );
  const bonusAdmin = calls.find((c) => c.body.chat_id === '999');
  ok('admin card shows bonuses', !!bonusAdmin && bonusAdmin.body.text.includes('Бонусами') && bonusAdmin.body.text.includes('40 ₽'), bonusAdmin && bonusAdmin.body.text);
  ok('admin card shows phone', !!bonusAdmin && bonusAdmin.body.text.includes('+7 (909) 279-99-43'), bonusAdmin && bonusAdmin.body.text);

  reset();
  await bot.handleUpdate({
    message: {
      chat: { id: 1, type: 'private' },
      from: { id: 1, first_name: 'Ann', username: 'ann' },
      web_app_data: { data: JSON.stringify({ payment: 'transfer', subtotal: 900, discount: 0, ship: 0, total: 900, delivery: { mode: 'pickup', place: 'Vape Classic · Бабича, ул. Бабича, 17к2', dateLabel: '21 декабря, понедельник', time: '10:00' }, items: [{ id: 'p5', name: 'Тест · вкус', qty: 1, price: 900 }] }) }
    }
  });
  const retryId = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.slice(-1)[0].id;
  reset();
  await bot.handleUpdate({ callback_query: { id: 'c15', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'payno:' + retryId } });
  ok('payno -> client gets details again', calls.some((c) => c.body.chat_id === 1 && c.body.text && c.body.text.includes('оплата не подтверждена') && c.body.text.includes('Оплата переводом')));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: '/vapeadm1' } });
  ok('non-admin admin command denied', last().body.text.includes('только администратору'));

  reset();
  await bot.handleUpdate({ message: { chat: { id: 999, type: 'private' }, from: { id: 999 }, text: '/vapeadm1' } });
  const admPanel = last();
  const admRows = admPanel.body.reply_markup.inline_keyboard;
  ok('admin panel opened', admPanel.body.text.includes('Админ-панель') && admRows.length === 10, admRows.length);
  const dayCb = admRows[0][0].callback_data;
  const dayKey = dayCb.slice('adm:day:'.length);
  ok('admin panel lists 7 days', /^adm:day:\d{4}-\d{2}-\d{2}$/.test(dayCb) && admRows.filter((r) => r[0].callback_data.startsWith('adm:day:')).length === 7);
  ok('admin panel orders button', admRows[7][0].callback_data === 'adm:orders');
  ok('admin panel courier button', admRows[8][0].callback_data === 'adm:courier');
  ok('admin panel refresh button', admRows[9][0].callback_data === 'adm:refresh');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a1', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'adm:refresh' } });
  ok('non-admin adm callback denied', calls[0].body.show_alert === true && calls[0].body.text.includes('Только для администратора'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a2', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: dayCb } });
  ok('admin day view opens', last().method === 'editMessageText' && last().body.text.includes('Свободно: <b>25</b>'));
  const dayKb = last().body.reply_markup.inline_keyboard;
  ok('admin day keyboard has 25 slots', dayKb.flat().filter((b) => b.callback_data.startsWith('adm:slot:')).length === 25);
  ok('admin day keyboard bulk buttons', dayKb.some((r) => r.some((b) => b.callback_data === 'adm:close:' + dayKey)) && dayKb.some((r) => r.some((b) => b.callback_data === 'adm:open:' + dayKey)));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a3', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:slot:' + dayKey + ':10:00' } });
  ok('admin closes slot', calls[0].body.text.includes('Закрыто: 10:00') && last().body.text.includes('Закрыто вручную: <b>1</b>'));
  ok('closed slot saved', JSON.parse(fs.readFileSync(process.env.SCHEDULE_FILE, 'utf8')).days[dayKey].slots['10:00'].state === 'blocked');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a4', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:slot:' + dayKey + ':10:00' } });
  ok('admin reopens slot', calls[0].body.text.includes('Открыто: 10:00') && last().body.text.includes('Закрыто вручную: <b>0</b>'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a5', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:close:' + dayKey } });
  ok('admin closes whole day', calls[0].body.text.includes('День закрыт') && last().body.text.includes('Свободно: <b>0</b>') && last().body.text.includes('Закрыто вручную: <b>25</b>'));

  reset();
  await bot.handleUpdate({
    message: {
      chat: { id: 1, type: 'private' },
      from: { id: 1, first_name: 'Ann' },
      web_app_data: { data: JSON.stringify({ total: 900, subtotal: 900, discount: 0, ship: 0, delivery: { mode: 'pickup', place: 'Vape Classic', date: dayKey, dateLabel: 'day', time: '12:30' }, items: [{ id: 'p3', name: 'Slot item', qty: 1, price: 900 }] }) }
    }
  });
  const slotOrders = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders;
  const slotOrder = slotOrders[slotOrders.length - 1];
  const schedAfterOrder = JSON.parse(fs.readFileSync(process.env.SCHEDULE_FILE, 'utf8')).days[dayKey].slots['12:30'];
  ok('order takes slot even on closed day', schedAfterOrder && schedAfterOrder.state === 'taken' && schedAfterOrder.orderId === slotOrder.id);

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a6', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:slot:' + dayKey + ':12:30' } });
  ok('taken slot not toggled by admin', calls[0].body.show_alert === true && calls[0].body.text.includes('занят заказом') && JSON.parse(fs.readFileSync(process.env.SCHEDULE_FILE, 'utf8')).days[dayKey].slots['12:30'].state === 'taken');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a7', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:open:' + dayKey } });
  ok('reopen day keeps taken slot', last().body.text.includes('Свободно: <b>24</b>') && last().body.text.includes('Занято заказами: <b>1</b>'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a8', from: { id: 1 }, message: { message_id: 5, chat: { id: 1 } }, data: 'cancel:' + slotOrder.id } });
  ok('cancel releases taken slot', JSON.parse(fs.readFileSync(process.env.SCHEDULE_FILE, 'utf8')).days[dayKey].slots['12:30'] === undefined, JSON.stringify(JSON.parse(fs.readFileSync(process.env.SCHEDULE_FILE, 'utf8')).days[dayKey].slots));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'a9', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:day:2000-01-01' } });
  ok('past day rejected', calls[0].body.show_alert === true && calls[0].body.text.includes('День уже прошёл'));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'o1', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:orders' } });
  const ordRows = last().body.reply_markup.inline_keyboard;
  ok('orders panel lists orders', ordRows.some((r) => r[0].callback_data === 'adm:order:' + transferId), JSON.stringify(ordRows.map((r) => r[0].callback_data)));
  ok('orders panel back button', ordRows[ordRows.length - 1][0].callback_data === 'adm:refresh');

  reset();
  await bot.handleUpdate({ callback_query: { id: 'o2', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:order:' + transferId } });
  ok('order card opens in panel', last().body.text.includes('Заказ #' + transferId));
  ok('delivered order has undo button', JSON.stringify(last().body.reply_markup).includes('undeliver:' + transferId));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'o3', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'undeliver:' + transferId } });
  ok('admin can undo delivery', JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.find((o) => o.id === transferId).status === 'paid');

  reset();
  await bot.handleUpdate({
    message: {
      chat: { id: 1, type: 'private' },
      from: { id: 1, first_name: 'Ann', username: 'ann' },
      web_app_data: { data: JSON.stringify({ subtotal: 900, discount: 0, ship: 0, total: 900, phone: '89092799943', delivery: { mode: 'delivery', place: 'Ярославль, ул. Лескова, 14', date: dayKey, dateLabel: 'day', time: '14:30' }, items: [{ id: 'p6', name: 'COURIER ITEM', qty: 1, price: 900 }] }) }
    }
  });
  const courierText = bot.courierScheduleText(dayKey);
  ok('courier route has order', courierText.includes('COURIER ITEM') && courierText.includes('@ann'), courierText);
  ok('courier route has phone', courierText.includes('+7 (909) 279-99-43'), courierText);
  ok('courier route has address and time', courierText.includes('Лескова') && courierText.includes('14:30'), courierText);

  reset();
  await bot.handleUpdate({ callback_query: { id: 'cr1', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:courier' } });
  ok('courier day picker', JSON.stringify(last().body.reply_markup).includes('adm:courier:' + dayKey));

  reset();
  await bot.handleUpdate({ callback_query: { id: 'cr2', from: { id: 999 }, message: { message_id: 9, chat: { id: 999 } }, data: 'adm:courier:' + dayKey } });
  ok('courier route sent', last().method === 'sendMessage' && last().body.text.includes('заказы на') && last().body.text.includes('COURIER ITEM'), JSON.stringify(last().body).slice(0, 300));

  reset();
  const ordersBeforeBig = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.length;
  await bot.handleUpdate({
    message: {
      chat: { id: 1, type: 'private' },
      from: { id: 1 },
      web_app_data: { data: JSON.stringify({ subtotal: 600, total: 600, items: ['p7', 'p8', 'p9', 'p10', 'p11', 'p12'].map((id) => ({ id, name: 'item ' + id, qty: 1, price: 100 })) }) }
    }
  });
  const ordersAfterBig = JSON.parse(fs.readFileSync(process.env.ORDERS_FILE, 'utf8')).orders.length;
  ok('order over 5 items rejected', last().body.text.includes('максимум') && ordersAfterBig === ordersBeforeBig, last().body.text);
  ok('big order not sent to admin', !calls.some((c) => c.body.chat_id === '999'));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
