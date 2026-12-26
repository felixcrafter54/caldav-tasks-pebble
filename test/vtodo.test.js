const test = require('node:test');
const assert = require('node:assert');
const { parseTask, openTasks } = require('../src/plugin/vtodo');

const ical = (...lines) => ['BEGIN:VCALENDAR', 'BEGIN:VTODO', ...lines, 'END:VTODO', 'END:VCALENDAR', ''].join('\r\n');

test('reads the fields of a task', () => {
  assert.deepStrictEqual(parseTask(ical('UID:a', 'SUMMARY;LANGUAGE=en:Milk\\, eggs\\; \\\\ and\\nmore', 'STATUS:COMPLETED',
    'RELATED-TO;RELTYPE=PARENT:p', 'X-APPLE-SORT-ORDER:3072.0', 'CREATED:20260101T000000Z')), {
    uid: 'a', title: 'Milk, eggs; \\ and\nmore', done: true, parentUid: 'p', order: 3072, created: '20260101T000000Z',
  });
});

test('copes with missing fields', () => {
  const task = parseTask(ical('UID:a'));
  assert.deepStrictEqual([task.title, task.done, task.parentUid, task.order], ['', false, null, null]);
  assert.strictEqual(parseTask(ical('SUMMARY:no uid')), null);
  assert.strictEqual(parseTask('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:e\r\nEND:VEVENT\r\nEND:VCALENDAR'), null);
  assert.strictEqual(parseTask('BEGIN:VTODO\r\nUID:cut off'), null);
});

test('joins folded lines, also inside a character', () => {
  assert.strictEqual(parseTask(ical('UID:a', 'SUMMARY:Shop', ' ping l', '\tist')).title, 'Shopping list');
});

test('ignores the properties of nested components', () => {
  const task = parseTask(ical('BEGIN:VALARM', 'UID:alarm', 'SUMMARY:Alarm', 'STATUS:COMPLETED', 'END:VALARM', 'UID:a', 'SUMMARY:Task'));
  assert.deepStrictEqual([task.uid, task.title, task.done], ['a', 'Task', false]);
});

test('finds colons and semicolons in quoted parameters', () => {
  assert.strictEqual(parseTask(ical('UID:a', 'SUMMARY;ALTREP="http://x/;y:z":Title')).title, 'Title');
});

test('only PARENT or no RELTYPE names the parent', () => {
  const parent = (...lines) => parseTask(ical('UID:a', ...lines)).parentUid;
  assert.strictEqual(parent('RELATED-TO;RELTYPE=CHILD:c', 'RELATED-TO;RELTYPE=PARENT:p'), 'p');
  assert.strictEqual(parent('RELATED-TO:p'), 'p');
  assert.strictEqual(parent('RELATED-TO;RELTYPE=CHILD:c'), null);
  assert.strictEqual(parent('RELATED-TO;RELTYPE=PARENT:'), null);
});

test('sorts tasks, puts subtasks after their parent and drops completed root tasks', () => {
  const t = (uid, extra) => ({ uid, title: uid, done: false, parentUid: null, order: null, created: '', ...extra });
  const result = openTasks([
    t('unsorted'),
    t('b2', { parentUid: 'b', order: 2, done: true }), t('b1', { parentUid: 'b', order: 1 }),
    t('b11', { parentUid: 'b1' }),
    t('b', { order: 20 }), t('a', { order: 3 }),
    t('done', { done: true }), t('done1', { parentUid: 'done' }),
    t('orphan', { parentUid: 'gone', order: 30 }),
  ]);
  assert.deepStrictEqual(result.map((x) => x.uid), ['a', 'b', 'b1', 'b11', 'b2', 'orphan', 'unsorted']);
  assert.strictEqual(result[5].parentUid, null);
});
