const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { truncate, byteLength } = require('../src/pkjs/text');
const Sender = require('../src/pkjs/sender');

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
  sender.send([1, 2, 3]);
  assert.deepStrictEqual(sent, [1]);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepStrictEqual(sent, [1, 2, 2, 3]);
});

test('a newer state replaces the old one without overlapping', () => {
  const sent = [];
  let ok;
  const sender = new Sender((n, onSuccess) => { sent.push(n); ok = onSuccess; });
  sender.send(['a1', 'a2']);
  sender.send(['b1', 'b2']);
  assert.deepStrictEqual(sent, ['a1']);
  ok(); ok(); ok();
  assert.deepStrictEqual(sent, ['a1', 'b1', 'b2']);
});

test('the UUID in PebbleKit JS matches package.json', () => {
  const root = path.join(__dirname, '..');
  const { uuid } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).pebble;
  assert.ok(fs.readFileSync(path.join(root, 'src/pkjs/index.js'), 'utf8').includes(uuid));
});
