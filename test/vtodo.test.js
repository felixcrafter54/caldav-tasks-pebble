const test = require('node:test');
const assert = require('node:assert');
const { parseTask, isFavorite, isMyDay, openTasks, completedTasks, setDone, setMark, newTask, orderOnTop } = require('../src/plugin/vtodo');

const ical = (...lines) => ['BEGIN:VCALENDAR', 'BEGIN:VTODO', ...lines, 'END:VTODO', 'END:VCALENDAR', ''].join('\r\n');

test('reads the fields of a task', () => {
  assert.deepStrictEqual(parseTask(ical('UID:a', 'SUMMARY;LANGUAGE=en:Milk\\, eggs\\; \\\\ and\\nmore', 'STATUS:COMPLETED',
    'RELATED-TO;RELTYPE=PARENT:p', 'X-APPLE-SORT-ORDER:3072.0', 'CREATED:20260101T000000Z')), {
    uid: 'a', title: 'Milk, eggs; \\ and\nmore', done: true, cancelled: false, parentUid: 'p', order: 3072, created: '20260101T000000Z',
    completed: '', categories: [], priority: 0,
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

const NOW = new Date('2026-07-05T14:30:09.500Z');
// As from a server, with everything that must survive a change
const ORIGINAL = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin', 'LAST-MODIFIED:20200101T000000Z',
  'END:VTIMEZONE', 'BEGIN:VTODO', 'UID:a', 'DTSTAMP:20260101T000000Z', 'SUMMARY:Folded ti', ' tle\\, with ä', 'STATUS:NEEDS-ACTION',
  'SEQUENCE:4', 'X-APPLE-SORT-ORDER:3072.0', 'CATEGORIES:FAVORITE,MYDAY-2026-07-05', 'RELATED-TO;RELTYPE=PARENT:p',
  'X-UNKNOWN;P="a:b":kept', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'STATUS:NEEDS-ACTION', 'END:VALARM', 'END:VTODO', 'END:VCALENDAR', ''];

test('completing changes only the lines it has to', () => {
  const lines = setDone(ORIGINAL.join('\r\n'), true, NOW).split('\r\n');
  const expected = ORIGINAL.slice();
  expected[8] = 'DTSTAMP:20260705T143009Z';
  expected[11] = 'STATUS:COMPLETED';
  expected[12] = 'SEQUENCE:5';
  expected.splice(17, 0, 'PERCENT-COMPLETE:100', 'COMPLETED:20260705T143009Z', 'LAST-MODIFIED:20260705T143009Z');
  assert.deepStrictEqual(lines, expected);
});

test('reopening removes what completing added', () => {
  const done = setDone(ORIGINAL.join('\r\n'), true, NOW);
  const open = setDone(done, false, NOW);
  assert.ok(open.includes('STATUS:NEEDS-ACTION\r\nSEQUENCE:6'));
  assert.doesNotMatch(open, /PERCENT-COMPLETE|COMPLETED/);
  assert.strictEqual(parseTask(open).done, false);
});

test('a task that is already in the wanted state stays as it is', () => {
  const text = ORIGINAL.join('\r\n');
  assert.strictEqual(setDone(text, false, NOW), text);
  const done = setDone(text, true, NOW);
  assert.strictEqual(setDone(done, true, new Date()), done);
});

test('copes with missing properties and bare line feeds', () => {
  const text = setDone('BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:a\nSUMMARY:x\n y\nEND:VTODO\nEND:VCALENDAR\n', true, NOW);
  assert.ok(text.includes('SUMMARY:x\r\n y\r\nSTATUS:COMPLETED\r\n') && text.includes('\r\nSEQUENCE:1\r\n'));
  assert.doesNotMatch(text, /[^\r]\n/);
  assert.strictEqual(setDone('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', true, NOW), null);
});

test('finds the root tasks completed last, with their subtasks', () => {
  const t = (uid, completed, parentUid = null, done = true) =>
    ({ uid, title: uid, done, parentUid, order: null, created: '', completed });
  const tasks = [t('old', '20250101T000000Z'), t('new', '20260101T000000Z'), t('new1', '', 'new', false),
    t('middle', '20250601T000000Z'), t('open', '', null, false), t('step', '20260301T000000Z', 'open'), t('unknown', '')];
  const uids = (limit) => completedTasks(tasks, limit).map((x) => x.uid);
  assert.deepStrictEqual(uids(50), ['new', 'new1', 'middle', 'old', 'unknown']);
  assert.deepStrictEqual(uids(2), ['new', 'new1', 'middle']);
  assert.strictEqual(parseTask(ical('UID:a', 'LAST-MODIFIED:20260101T000000Z')).completed, '20260101T000000Z');
});

test('writes new tasks that read back the same', () => {
  const title = 'Käse, Brot; \\ und 🛒 '.repeat(12).trim() + '\nzweite Zeile';
  const text = newTask({ uid: '1-a@caldav-tasks', title, parentUid: 'p,1', order: null }, NOW);
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.doesNotMatch(text, /\ufffd|X-APPLE-SORT-ORDER/);
  assert.ok(text.endsWith('END:VCALENDAR\r\n') && text.includes('DTSTAMP:20260705T143009Z'));
  const task = parseTask(text);
  assert.deepStrictEqual([task.uid, task.title, task.done, task.parentUid], ['1-a@caldav-tasks', title, false, 'p,1']);
  assert.strictEqual(parseTask(newTask({ uid: 'a', title: 'x', parentUid: null, order: -5 }, NOW)).order, -5);
});

test('puts new root tasks above the others', () => {
  const t = (order, parentUid = null) => ({ order, parentUid });
  assert.strictEqual(orderOnTop([t(3072), t(1024.4), t(null), t(-9999, 'p')]), 0);
  assert.strictEqual(orderOnTop([t(null)]), 0);
  assert.strictEqual(orderOnTop([t(-1024)]), -2048);
});

test('finds the favorites, as a high priority or by the old category', () => {
  const favorite = (...lines) => isFavorite(parseTask(ical('UID:a', ...lines)));
  assert.deepStrictEqual([1, 4, 5, 9, 0].map((priority) => favorite('PRIORITY:' + priority)), [true, true, false, false, false]);
  assert.strictEqual(favorite('CATEGORIES:Home,FAVORITE'), true);
  assert.strictEqual(favorite('CATEGORIES:Home', 'CATEGORIES:x\\,y,FAVO', ' RITE'), true);
  assert.strictEqual(favorite('CATEGORIES:NOT FAVORITE,a\\,FAVORITE'), false);
  assert.strictEqual(favorite(), false);
});

test('My Day is over at midnight on the phone', () => {
  const myDay = (category, now) => isMyDay(parseTask(ical('UID:a', 'CATEGORIES:Home,' + category)), now);
  assert.strictEqual(myDay('MYDAY-2026-07-05', new Date(2026, 6, 5, 0, 0, 0)), true);
  assert.strictEqual(myDay('FELIX-MYDAY-2026-07-05', new Date(2026, 6, 5, 23, 59, 59)), true);
  assert.strictEqual(myDay('MYDAY-2026-07-05', new Date(2026, 6, 6, 0, 0, 0)), false);
  assert.strictEqual(myDay('MYDAY-2026-07-05', new Date(2026, 6, 4, 23, 59, 59)), false);
  assert.strictEqual(myDay('MYDAY', new Date(2026, 6, 5)), false);
});

test('completing a task keeps its markers, priority and due date', () => {
  const lines = ['CATEGORIES:Home,FAVORITE,MYDAY-2026-', ' 07-05', 'PRIORITY:1', 'DUE;TZID=Europe/Berlin:20260710T090000', 'X-OTHER;A=b:c'];
  const changed = setDone(ical('UID:a', ...lines), true, NOW);
  assert.ok(changed.includes('\r\n' + lines.join('\r\n') + '\r\n'));
});

test('marks a favorite and My Day as TickDone does, and leaves the rest alone', () => {
  const now = new Date(2026, 6, 5, 12);
  const todo = (...lines) => ['BEGIN:VTODO', 'UID:u', ...lines, 'END:VTODO', ''].join('\r\n');
  const change = (mark, on, ...lines) => setMark(todo(...lines), mark, on, now).split('\r\n')
    .filter((line) => line && !/^(BEGIN|END|UID|SEQUENCE|DTSTAMP|LAST-MODIFIED)/.test(line));
  assert.deepStrictEqual(change('favorite', true, 'PRIORITY:7', 'CATEGORIES:Home'), ['PRIORITY:1', 'CATEGORIES:Home']);
  assert.deepStrictEqual(change('favorite', false, 'PRIORITY:2', 'CATEGORIES:Home,FAVORITE'), ['CATEGORIES:Home']);
  assert.deepStrictEqual(change('favorite', false, 'PRIORITY:7', 'CATEGORIES:FAVORITE'), ['PRIORITY:7']);
  assert.deepStrictEqual(change('myDay', true), ['CATEGORIES:MYDAY-2026-07-05']);
  assert.deepStrictEqual(change('myDay', true, 'CATEGORIES:a\\,b,MYDAY-2026-07-04', 'CATEGORIES:FELIX-MYDAY-2026-07-01,c'),
    ['CATEGORIES:a\\,b,c,MYDAY-2026-07-05']);
  assert.deepStrictEqual(change('myDay', false, 'CATEGORIES:FELIX-MYDAY-2026-07-05'), []);
  const same = todo('PRIORITY:3', 'CATEGORIES:MYDAY-2026-07-05');
  for (const mark of ['favorite', 'myDay']) assert.strictEqual(setMark(same, mark, true, now), same);
  const long = setMark(todo('CATEGORIES:' + 'x'.repeat(60)), 'myDay', true, now);
  assert.ok(long.split('\r\n').every((line) => line.length <= 75));
  assert.ok(isMyDay(parseTask(long), now));
  assert.match(long, /SEQUENCE:1/);
  assert.strictEqual(setMark('BEGIN:VEVENT', 'myDay', true, now), null);
});
