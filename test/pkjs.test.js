const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { kuerzen, bytes } = require('../src/pkjs/text');
const Sender = require('../src/pkjs/sender');

test('kürzt UTF-8-sicher', () => {
  assert.strictEqual(kuerzen('Einkauf', 63), 'Einkauf');
  for (const text of ['ä'.repeat(50), '🛒'.repeat(30), 'x'.repeat(100)]) {
    const kurz = kuerzen(text, 63);
    assert.ok(bytes(kurz) <= 63 && Buffer.byteLength(kurz) === bytes(kurz));
    assert.ok(kurz.endsWith('…') && !kurz.includes('\ufffd'));
  }
});

test('sendet erst nach Bestätigung weiter und wiederholt bei Fehlern', async () => {
  const gesendet = [];
  const sender = new Sender((n, ok, fehler) => {
    gesendet.push(n);
    setImmediate(gesendet.length === 2 ? fehler : ok);
  });
  sender.senden([1, 2, 3]);
  assert.deepStrictEqual(gesendet, [1]);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepStrictEqual(gesendet, [1, 2, 2, 3]);
});

test('ein neuer Stand ersetzt den alten, ohne gleichzeitig zu senden', () => {
  const gesendet = [];
  let ok;
  const sender = new Sender((n, erfolg) => { gesendet.push(n); ok = erfolg; });
  sender.senden(['a1', 'a2']);
  sender.senden(['b1', 'b2']);
  assert.deepStrictEqual(gesendet, ['a1']);
  ok(); ok(); ok();
  assert.deepStrictEqual(gesendet, ['a1', 'b1', 'b2']);
});

test('die UUID im Vermittler passt zur package.json', () => {
  const wurzel = path.join(__dirname, '..');
  const { uuid } = JSON.parse(fs.readFileSync(path.join(wurzel, 'package.json'))).pebble;
  assert.ok(fs.readFileSync(path.join(wurzel, 'src/pkjs/index.js'), 'utf8').includes(uuid));
});
