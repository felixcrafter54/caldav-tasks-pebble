const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { truncate, shorten, byteLength } = require('../src/pkjs/text');
const Sender = require('../src/pkjs/sender');
const items = require('../src/pkjs/items');
const themeMessage = require('../src/pkjs/theme');
const Tasks = require('../src/pkjs/tasks');
const settings = require('../src/pkjs/settings');

test('truncates without breaking UTF-8', () => {
  assert.strictEqual(truncate('Shopping', 63), 'Shopping');
  for (const text of ['ä'.repeat(50), '🛒'.repeat(30), 'x'.repeat(100)]) {
    const short = truncate(text, 63);
    assert.ok(byteLength(short) <= 63 && Buffer.byteLength(short) === byteLength(short));
    assert.ok(short.endsWith('…') && !short.includes('\ufffd'));
  }
});

test('waits for each acknowledgement and retries on failure', async () => {
  const sent = [];
  const sender = new Sender((n, ok, fail) => {
    sent.push(n);
    setImmediate(sent.length === 2 ? fail : ok);
  });
  sender.send('a', [1, 2, 3]);
  assert.deepStrictEqual(sent, [1]);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepStrictEqual(sent, [1, 2, 2, 3]);
});

test('a newer state replaces the old one without overlapping', () => {
  const sent = [];
  let ok;
  const sender = new Sender((n, onSuccess) => { sent.push(n); ok = onSuccess; });
  sender.send('items', ['a1', 'a2']);
  sender.send('theme', ['t']);
  sender.send('items', ['b1', 'b2']);
  assert.deepStrictEqual(sent, ['a1']);
  ok(); ok(); ok(); ok();
  assert.deepStrictEqual(sent, ['a1', 't', 'b1', 'b2']);
});

test('packs items for the watch, whole ones only', () => {
  const [chunk] = items.packAll([{ id: 'x', name: 'Käse', parent: -1, done: true }], 1000);
  const key = Buffer.alloc(4);
  key.writeInt32LE(items.keyOf('x'));
  assert.deepStrictEqual(chunk, { index: 0, data: [...key, 255, 255, 1, 5, ...Buffer.from('Käse')] });

  const many = Array.from({ length: 200 }, (_, i) => ({ id: 'id' + i, name: '🛒 ä%'.repeat(i), parent: i - 1, done: false }));
  const chunks = items.packAll(many, 1000);
  let count = 0;
  for (const { index, data } of chunks) {
    assert.ok(data.length <= 1000);
    assert.strictEqual(index, count);
    for (let at = 0; at < data.length; at += 8 + data[at + 7], count++) {
      assert.ok(data[at + 7] <= 100);
      assert.ok(!Buffer.from(data.slice(at + 8, at + 8 + data[at + 7])).toString().includes('\ufffd'));
      assert.strictEqual(Buffer.from(data).readInt16LE(at + 4), count - 1);
    }
  }
  assert.strictEqual(count, 200);
});

test('marks names that are shortened, and keeps line breaks in the full ones', () => {
  const flags = (name) => items.packAll([{ id: 'x', name, parent: -1, done: true }], 1000)[0].data[6];
  assert.strictEqual(flags('short '), 1);
  assert.strictEqual(flags('x'.repeat(101)), 3);
  assert.strictEqual(flags('two\nlines'), 3);
  assert.strictEqual(shorten(' two\nlines ', 100), 'two\nlines');
  assert.ok(byteLength(shorten('ä\n'.repeat(500), 1000)) <= 1000);
});

test('turns parent ids into indexes', () => {
  const task = (id, parentId, done) => ({
    instanceId: id,
    properties: { name: { longText: { text: id } }, parentId: { longText: { text: parentId } }, done: { boolean: { value: done } } },
  });
  assert.deepStrictEqual(items.withIndexes(items.fromTasks([task('a', '', false), task('b', 'a', true)])), [
    { id: 'a', name: 'a', parent: -1, done: false }, { id: 'b', name: 'b', parent: 0, done: true },
  ]);
});

test('reads dark mode and accent color from the watch settings', () => {
  const setting = (instanceId, text) => ({ instanceId, properties: { value: { shortText: { text } } } });
  assert.deepStrictEqual(themeMessage([setting('darkMode', 'Schedule'), setting('darkModeSchedule', '20:30-06:15'),
    setting('themeHighlightColor', 'Sunset Orange')]), { DARK_MODE: 2, DARK_START: 1230, DARK_END: 375, ACCENT: 0xf5 });
  assert.deepStrictEqual(themeMessage([]), { DARK_MODE: 0, DARK_START: 1140, DARK_END: 420, ACCENT: 0xcb });
  // The user's own choice outweighs the watch's
  assert.strictEqual(themeMessage([setting('darkMode', 'On')], 'light').DARK_MODE, 0);
  assert.strictEqual(themeMessage([], 'dark').DARK_MODE, 1);
  assert.strictEqual(themeMessage([setting('darkMode', 'On')], 'watch').DARK_MODE, 1);
});

test('tells the watch the settings, and the defaults if there are none', () => {
  assert.deepStrictEqual(settings.message({}), { TOUCH: 1, VIBRATION: 0, START_LIST: 0 });
  assert.deepStrictEqual(settings.message({ touch: false, vibration: 'errors', startList: '/u/a/' }),
    { TOUCH: 0, VIBRATION: 1, START_LIST: items.keyOf('/u/a/') });
  assert.strictEqual(settings.message({ startList: '/u/a/', hiddenLists: ['/u/a/'] }).START_LIST, 0);
});

test('leaves out hidden lists, but never all of them', () => {
  const lists = [{ id: 'a' }, { id: 'b' }];
  assert.deepStrictEqual(settings.withoutHidden(lists, {}), lists);
  assert.deepStrictEqual(settings.withoutHidden(lists, { hiddenLists: ['a', 'gone'] }), [{ id: 'b' }]);
  assert.deepStrictEqual(settings.withoutHidden(lists, { hiddenLists: ['a', 'b'] }), lists);
});

test('forgets a start list the server no longer has', () => {
  let stored = JSON.stringify({ startList: '/u/a/', touch: false });
  global.localStorage = { getItem: () => stored, setItem: (key, value) => { stored = value; } };
  assert.strictEqual(settings.dropLostStartList(['/u/a/']), false);
  assert.strictEqual(settings.dropLostStartList([]), false);
  assert.strictEqual(settings.dropLostStartList(['/u/b/']), true);
  assert.deepStrictEqual(settings.read(), { startList: '', touch: false });
});

test('the UUID in PebbleKit JS matches package.json', () => {
  const root = path.join(__dirname, '..');
  const { uuid } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).pebble;
  assert.ok(fs.readFileSync(path.join(root, 'src/pkjs/index.js'), 'utf8').includes(uuid));
});
