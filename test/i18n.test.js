const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const codes = new Set([...(read('src/plugin/caldav.js') + read('src/plugin/index.js'))
  .matchAll(/'((?:NOT|BAD|INSECURE|MISSING|FOREIGN|TIMELINE)_[A-Z]+|AUTH|PERMISSION|UNREACHABLE|SERVER|UNKNOWN)'/g)].map((m) => m[1]));
const pageTexts = new Function('return ' + /var TEXTS = (\{[\s\S]*?\n    \});/.exec(read('config.html'))[1])();

test('the settings page has the same texts in both languages', () => {
  assert.deepStrictEqual(Object.keys(pageTexts.de), Object.keys(pageTexts.en));
  for (const key of Object.keys(pageTexts.en)) {
    const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort();
    assert.deepStrictEqual(placeholders(pageTexts.de[key]), placeholders(pageTexts.en[key]), key);
  }
});

test('the settings page knows every error code and every data-text', () => {
  assert.ok(codes.size >= 10);
  for (const code of codes) assert.ok(pageTexts.en[code], code);
  for (const [, key] of read('config.html').matchAll(/data-text="(\w+)"/g)) assert.ok(pageTexts.en[key], key);
});

test('the plugin has its texts in both languages', () => {
  const { textOf } = require('../src/plugin/texts');
  for (const name of ['complete', 'completed']) {
    const [en, de] = ['en_US', 'de_DE'].map((language) => { global.localStorage = { getItem: () => language }; return textOf(name); });
    assert.ok(en && de && en !== de);
  }
});

test('the watch has every text in both languages', () => {
  const [enums, strings] = [read('src/c/strings.h'), read('src/c/strings.c')];
  const ids = [...enums.matchAll(/^  ((?:Error|String)\w+)/gm)].map((m) => m[1]).filter((id) => !id.endsWith('Count'));
  assert.ok(ids.length >= 12);
  for (const id of ids) assert.strictEqual(strings.split('[' + id + '] = "').length - 1, 2, id);
});

test('PebbleKit JS and the watch agree on the error codes', () => {
  const js = [.../var ERRORS = \{([\s\S]*?)\}/.exec(read('src/pkjs/index.js'))[1].matchAll(/: (\d+)/g)].map((m) => +m[1]);
  const c = [...read('src/c/strings.h').matchAll(/Error\w+ = (\d+)/g)].map((m) => +m[1]);
  assert.deepStrictEqual([...new Set(js)], c);
});
