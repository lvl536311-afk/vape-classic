#!/usr/bin/env node
/* Генерирует bot/catalog.js из каталога мини-приложения (index.html).
   node bot/sync-catalog.js          — перезаписать catalog.js
   node bot/sync-catalog.js --check  — только проверить, что каталоги совпадают */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const OUT = path.join(__dirname, 'catalog.js');

const CATEGORIES = [
  { key: 'disposable', title: 'Одноразки', emoji: '🔥' },
  { key: 'liquid', title: 'Жидкости', emoji: '🧪' },
  { key: 'snus', title: 'Снюс', emoji: '💧' },
  { key: 'coils', title: 'Испарители', emoji: '⚙️' },
  { key: 'device', title: 'Устройства', emoji: '💨' },
  { key: 'plates', title: 'Пластинки', emoji: '🍬' },
  { key: 'combo', title: 'Комплекты', emoji: '🎁' }
];

function readProducts() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const start = html.indexOf('var PRODUCTS = [');
  if (start < 0) throw new Error('PRODUCTS not found in index.html');
  const end = html.indexOf('\n  ];', start);
  if (end < 0) throw new Error('PRODUCTS end not found in index.html');
  const src = html.slice(start + 'var PRODUCTS = '.length, end + 4);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext('PRODUCTS = ' + src, ctx);
  return ctx.PRODUCTS;
}

function build() {
  const products = readProducts();
  const catalog = {};
  for (const cat of CATEGORIES) catalog[cat.key] = [];
  for (const p of products) {
    if (!catalog[p.cat]) throw new Error('unknown category: ' + p.cat);
    catalog[p.cat].push({
      id: p.id,
      name: p.name,
      brand: p.brand || '',
      line: p.line || '',
      sub: p.sub || '',
      price: Number(p.price) || 0,
      old: Number(p.old) || 0,
      tag: p.badge || '',
      flavors: Array.isArray(p.flavors) ? p.flavors : []
    });
  }
  return { CATEGORIES, CATALOG: catalog };
}

function render(data) {
  return [
    '/* Сгенерировано bot/sync-catalog.js из index.html — не редактируйте вручную. */',
    'module.exports = ' + JSON.stringify(data, null, 2) + ';',
    ''
  ].join('\n');
}

function main() {
  const data = build();
  const text = render(data);
  const check = process.argv.includes('--check');

  if (check) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== text) {
      console.error('catalog.js устарел: запустите node bot/sync-catalog.js');
      process.exit(1);
    }
    console.log('catalog.js актуален (' + Object.values(data.CATALOG).flat().length + ' товаров)');
    return;
  }

  fs.writeFileSync(OUT, text, 'utf8');
  const total = Object.values(data.CATALOG).flat().length;
  console.log('catalog.js обновлён: ' + total + ' товаров, ' + data.CATEGORIES.length + ' категорий');
}

main();
