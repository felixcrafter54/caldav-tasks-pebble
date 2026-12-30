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
const sync = require('../src/pkjs/sync');
const groups = require('../src/pkjs/groups');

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

const NO_MARKS = { favorite: false, myDay: false, dueToday: false };

test('turns parent ids into indexes', () => {
  const task = (id, parentId, done) => ({
    instanceId: id,
    properties: { name: { longText: { text: id } }, parentId: { longText: { text: parentId } }, done: { boolean: { value: done } } },
  });
  assert.deepStrictEqual(items.withIndexes(items.fromTasks([task('a', '', false), task('b', 'a', true)])), [
    { id: 'a', name: 'a', parent: -1, done: false, ...NO_MARKS }, { id: 'b', name: 'b', parent: 0, done: true, ...NO_MARKS },
  ]);
});

test('packs what a task is marked with', () => {
  const flags = (marks) => items.packAll([{ id: 'a', name: 'a', parent: -1, done: false, ...marks }], 100)[0].data[6];
  assert.deepStrictEqual([{}, { favorite: true }, { myDay: true }, { dueToday: true }].map(flags), [0, 4, 8, 16]);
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
  assert.deepStrictEqual(settings.message({}), { TOUCH: 1, VIBRATION: 0, SYNC_MINUTES: 0, SYNC_AT: settings.syncAt({}), GROUPS: 0, KEYBOARD: 0, SMART_LISTS: 0, START_LIST: 0 });
  assert.deepStrictEqual(settings.message({ touch: false, vibration: 'errors', startList: '/u/a/' }),
    { TOUCH: 0, VIBRATION: 1, SYNC_MINUTES: 0, SYNC_AT: settings.syncAt({}), GROUPS: 0, KEYBOARD: 0, SMART_LISTS: 0, START_LIST: items.keyOf('/u/a/') });
  assert.deepStrictEqual([{ myDay: true }, { favorites: true }, { myDay: true, favorites: true }]
    .map((s) => settings.message(s).SMART_LISTS), [1, 2, 3]);
  // What a short press does only matters with the keyboard on
  assert.deepStrictEqual([{ newTaskInput: 'ask' }, { keyboard: true }, { keyboard: true, newTaskInput: 'voice' },
    { keyboard: true, newTaskInput: 'keyboard' }, { keyboard: true, newTaskInput: 'ask' }]
    .map((s) => settings.message(s).KEYBOARD), [0, 1, 1, 2, 3]);
  // Only with the timeline, then unless turned off
  assert.strictEqual(settings.message({ syncEvery: '15' }).SYNC_MINUTES, 0);
  assert.strictEqual(settings.message({ timeline: true }).SYNC_MINUTES, 60);
  assert.strictEqual(settings.message({ timeline: true, syncEvery: '15' }).SYNC_MINUTES, 15);
  assert.strictEqual(settings.message({ timeline: true, syncEvery: 'off' }).SYNC_MINUTES, 0);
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

test('shows the smart lists only if they are turned on', () => {
  assert.deepStrictEqual(settings.smartLists({}), []);
  assert.deepStrictEqual(settings.smartLists({ myDay: true, favorites: true }), ['my-day', 'favorites']);
  assert.deepStrictEqual(items.fromSmartLists(['my-day']), [{ id: 'my-day', name: '', parent: -1, done: false }]);
  assert.strictEqual(items.packAll(items.fromSmartLists(['my-day']), 1000).length, 1);
  // The server never has them, but they aren't lost
  global.localStorage = { getItem: () => '{"startList":"my-day","myDay":true}', setItem: () => assert.fail() };
  assert.strictEqual(settings.dropLostStartList(['/u/a/']), false);
});

test('the watch and the plugin know the same smart lists', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const listsIn = (file) => /var SMART_LISTS = (.*);|const SMART_LISTS = (.*);/.exec(read(file)).slice(1).join('');
  assert.strictEqual(listsIn('src/pkjs/settings.js'), listsIn('src/plugin/settings.js'));
  const keys = [...read('src/c/phone.h').matchAll(/#define LIST_\w+ (0x\w+)/g)].map((m) => Number(m[1]) | 0);
  assert.deepStrictEqual(keys, ['my-day', 'favorites'].map(items.keyOf));
});

// Runs src/pkjs/index.js with stand-ins for the phone and the watch
function startPkjs(stored, sources, { hidden = false, failing = false } = {}) {
  const local = { listIds: '["/u/a/","/u/b/"]', ...stored };
  const listeners = {};
  const invoked = [];
  const sent = [];
  const subscribed = {};
  global.localStorage = { getItem: (k) => (k in local ? local[k] : null), setItem: (k, v) => { local[k] = v; } };
  global.Pebble = {
    addEventListener: (name, f) => { listeners[name] = f; },
    // A watch that doesn't show the app doesn't answer
    sendAppMessage: (message, ok) => { sent.push(message); if (!hidden) setImmediate(ok); },
    getActiveWatchInfo: () => ({ platform: 'emery', language: 'de_DE' }),
    subscribeToSource: (options) => {
      subscribed[options.item] = options;
      if (sources[options.item]) setImmediate(() => options.onData({ instances: sources[options.item] }));
      return { unsubscribe() {} };
    },
    invokeAction: async ({ action, args }) => { invoked.push([action, args]); return { ok: !failing }; },
  };
  delete require.cache[require.resolve('../src/pkjs/index.js')];
  require('../src/pkjs/index.js');
  // The return from a hidden start is up to the test
  const timer = global.setTimeout;
  let back = () => {};
  global.setTimeout = (f, ms) => { if (ms === sync.RETURN_MS) back = f; else timer(f, ms); };
  listeners.ready();
  global.setTimeout = timer;
  return { back: () => back(), invoked, sent, local, subscribed, message: (payload) => listeners.appmessage({ payload }), settled: () => new Promise((r) => setTimeout(r, 60)) };
}
const listInstance = (id) => ({ instanceId: id, properties: { name: { longText: { text: id } } } });
const taskIn = (id, listId, smartList) => ({
  instanceId: id,
  properties: { name: { longText: { text: id } }, listId: { longText: { text: listId } }, parentId: { longText: { text: '' } },
    done: { boolean: { value: false } }, ...(smartList && { smartList: { longText: { text: smartList } } }) },
});
const LISTS = [listInstance('/u/a/'), listInstance('/u/b/')];

test('with everything off the watch gets only the lists, and the plugin no extra calls', async () => {
  const app = startPkjs({}, { list: LISTS });
  await app.settled();
  assert.deepStrictEqual(app.invoked, []);
  assert.strictEqual(app.sent.find((m) => m.COUNT !== undefined).COUNT, 2);
});

test('updates the timeline once per list that is shown', async () => {
  const app = startPkjs({ settings: '{"timeline":true,"hiddenLists":["/u/b/"]}' }, { list: [...LISTS, listInstance('/u/c/')] });
  await app.settled();
  assert.deepStrictEqual(app.invoked, [['update_timeline', {}], ['update_timeline', {}]]);
});

test('has the pins sent again after a start from the phone, whenever the watch says so', async () => {
  const on = { settings: '{"timeline":true,"hiddenLists":["/u/b/"]}' };
  const [plain, resend] = [['update_timeline', {}], ['update_timeline', { resend: true }]];
  const lists = [...LISTS, listInstance('/u/c/')];
  const early = startPkjs(on, { list: lists });
  early.message({ FROM_PHONE: 1 });
  await early.settled();
  assert.deepStrictEqual(early.invoked, [resend, plain]);
  const late = startPkjs(on, { list: lists });
  await late.settled();
  late.message({ FROM_PHONE: 1 });
  await late.settled();
  assert.deepStrictEqual(late.invoked, [plain, plain, resend, plain]);
  const off = startPkjs({}, { list: lists });
  off.message({ FROM_PHONE: 1 });
  await off.settled();
  assert.deepStrictEqual(off.invoked, []);
});

const AT = settings.syncAt({}) * 60000; // the minute the watch starts the app in, on 1 January 1970
const RETURN = ['launch_previous_app', {}];
const UPDATE = ['update_timeline', {}];

test('knows when the watch starts the app by itself', () => {
  const every = (minutes) => (m) => sync.isTime((37 + 8 * 60 + m) * 60000, minutes, 37);
  assert.deepStrictEqual([-2, -1, 0, 5, 7, 8, 30].map(every(60)), [false, true, true, true, true, false, false]);
  assert.deepStrictEqual([0, 8, 15, 30, 60].map(every(15)), [true, false, true, true, true]);
  assert.deepStrictEqual([0, 60, 120, 240].map(every(240)), [true, false, false, true]);
  // Turned off, but the watch may not know yet
  assert.deepStrictEqual([0, 8, 15].map(every(0)), [true, false, true]);
  assert.deepStrictEqual([5, 37].map((m) => sync.isTime(m * 60000, 60, 5)), [true, false]);
});

test('updates in the minute the user chose, wherever they are', () => {
  assert.strictEqual(settings.syncAt({}, 0), 37);
  assert.strictEqual(settings.syncAt({ syncMinute: 0 }, -120), 0); // Berlin in summer
  assert.strictEqual(settings.syncAt({ syncMinute: 10 }, -330), 40); // India
  assert.strictEqual(settings.syncAt({ syncMinute: 50 }, 210), 20); // Newfoundland
  const read = (file) => /SYNC_(?:MINUTE =|AT) (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'))[1];
  assert.strictEqual(read('src/plugin/settings.js'), read('src/pkjs/settings.js'));
  assert.strictEqual(read('src/c/settings.c'), read('src/pkjs/settings.js'));
});

test('goes back to the previous app shortly before a hidden start ends', async (t) => {
  const now = t.mock.method(Date, 'now', () => AT);
  const on = { settings: '{"timeline":true}' };
  const run = async (stored, sources, options, after = sync.RETURN_MS) => {
    now.mock.mockImplementation(() => AT);
    const app = startPkjs(stored, sources, { hidden: true, ...options });
    await app.settled();
    assert.ok(!app.invoked.some(([action]) => action === RETURN[0])); // the watch would take it for a crash
    now.mock.mockImplementation(() => AT + after);
    app.back();
    return app.invoked;
  };
  assert.deepStrictEqual(await run(on, { list: LISTS }), [UPDATE, UPDATE, RETURN]);
  // After a failure too, or if it was turned off meanwhile
  assert.deepStrictEqual(await run(on, { list: LISTS }, { failing: true }), [UPDATE, RETURN]);
  assert.deepStrictEqual(await run({}, { list: LISTS }), [RETURN]);
  // Too late: the previous app would be this one
  assert.deepStrictEqual(await run(on, { list: LISTS }, {}, sync.RETURN_LATEST_MS + 1), [UPDATE, UPDATE]);
  const wait = Number(/WAIT_MS (\d+)/.exec(fs.readFileSync(path.join(__dirname, '../src/c/sync.c'), 'utf8'))[1]);
  assert.ok(sync.RETURN_MS > wait - 3000 && sync.RETURN_LATEST_MS <= wait - 2000);
});

test('never leaves an app the user has opened', async (t) => {
  const on = { settings: '{"timeline":true}' };
  const now = t.mock.method(Date, 'now', () => AT);
  const shown = startPkjs(on, { list: LISTS });
  await shown.settled();
  shown.back();
  assert.deepStrictEqual(shown.invoked, [UPDATE, UPDATE]);
  // Bad reception, but not at the time
  now.mock.mockImplementation(() => AT + 20 * 60000);
  const unreachable = startPkjs(on, { list: LISTS }, { hidden: true });
  await unreachable.settled();
  unreachable.back();
  assert.deepStrictEqual(unreachable.invoked, [UPDATE, UPDATE]);
});

test('notes the language of the watch for the plugin', () => {
  assert.strictEqual(startPkjs({}, {}).local.language, 'de_DE');
});

test('a task in a smart list is changed in the list it belongs to', async () => {
  const app = startPkjs({ settings: '{"myDay":true}' }, { list: LISTS, task: [taskIn('t1', '/u/a/', 'my-day'), taskIn('t2', '/u/b/', 'my-day')] });
  await app.settled();
  const list = items.keyOf('my-day');
  app.message({ OPEN_LIST: list, VIEW: 1 });
  await app.settled();
  assert.strictEqual(app.sent.filter((m) => m.LIST === list && m.COUNT !== undefined)[0].COUNT, 2);
  app.message({ TASK: items.keyOf('t2'), LIST: list, FIELD: 0, VALUE: 1 });
  app.message({ TASK: items.keyOf('t2'), LIST: list, FIELD: 2, VALUE: 0 });
  app.message({ ADD_TASK: 'Sub', LIST: list, PARENT: items.keyOf('t2'), REQUEST: 1, TIME: 2 });
  app.message({ ADD_TASK: 'Root', LIST: list, REQUEST: 2, TIME: 2 });
  await app.settled();
  assert.deepStrictEqual(app.invoked, [['select_list', { listId: 'my-day' }], ['set_done', { uid: 't2', done: true, listId: '/u/b/' }],
    ['set_mark', { uid: 't2', mark: 'myDay', on: false, listId: '/u/b/' }],
    ['add_task', { title: 'Sub', uid: '2-1@caldav-tasks', listId: '/u/b/', parentUid: 't2' }]]);
  assert.deepStrictEqual(app.sent.filter((m) => m.FIELD !== undefined).map((m) => [m.FIELD, m.VALUE, m.ERROR]), [[0, 1, undefined], [2, 0, undefined]]);
  assert.strictEqual(app.sent.find((m) => m.REQUEST === 2).ERROR, 8);
});

test('ignores the tasks of another list that another app selected', async () => {
  const app = startPkjs({ settings: '{"myDay":true}' }, { list: LISTS, task: [taskIn('t1', '/u/a/', 'my-day')] });
  await app.settled();
  app.message({ OPEN_LIST: items.keyOf('/u/a/'), VIEW: 1 });
  await app.settled();
  assert.ok(!app.sent.some((m) => m.VIEW === 1 && m.COUNT !== undefined));
});

const inCategories = (id, names, parentId = '') => {
  const task = taskIn(id, '/u/a/');
  task.properties.parentId.longText.text = parentId;
  if (names.length) task.properties.categories = { longText: { text: names.join('\n') } };
  return task;
};
const TASKS = [inCategories('milk', ['Shopping']), inCategories('oat', [], 'milk'), inCategories('slides', ['Work', 'Home']), inCategories('call', [])];
const GROUPED = { settings: '{"groupByCategory":true}' };
const [LIST, SHOPPING, OTHERS] = ['/u/a/', '/u/a/\nShopping', '/u/a/\n'].map(items.keyOf);
// The names in the last complete set of items for this view
function received(app, view) {
  const start = app.sent.findLastIndex((m) => m.VIEW === view && m.COUNT !== undefined);
  if (start < 0) return null;
  const names = [];
  for (const { DATA } of app.sent.slice(start + 1, app.sent.findIndex((m, i) => i > start && m.DONE))) {
    for (let at = 0; at < DATA.length; at += 8 + DATA[at + 7]) names.push(Buffer.from(DATA.slice(at + 8, at + 8 + DATA[at + 7])).toString());
  }
  return names;
}

test('sorts the tasks of a list by category', () => {
  const tasks = items.fromTasks(TASKS);
  const names = (id, hidden = []) => groups.filter(tasks, id, hidden).map((task) => task.id);
  assert.deepStrictEqual(names('/u/a/\nShopping'), ['milk', 'oat']); // with its subtask
  assert.deepStrictEqual(names('/u/a/\nHome'), ['slides']);
  assert.deepStrictEqual(names('/u/a/\n'), ['call']);
  assert.deepStrictEqual(names('/u/a/'), ['milk', 'oat', 'slides', 'call']);
  assert.deepStrictEqual(names('/u/a/', ['Shopping', 'Work']), ['slides', 'call']); // it is in Home too
  const rows = (hidden, of = tasks) => groups.rows(of, '/u/a/', hidden).map((row) => [row.id, row.name]);
  assert.deepStrictEqual(rows(['Work']), [['/u/a/', null], ['/u/a/\nHome', 'Home'], ['/u/a/\nShopping', 'Shopping'], ['/u/a/\n', null]]);
  assert.deepStrictEqual(rows(['Shopping', 'Work', 'Home']), []);
  assert.deepStrictEqual(rows([], tasks.slice(3)), []);
  // Without the tasks that have no category
  assert.deepStrictEqual(names('/u/a/', ['']), ['milk', 'oat', 'slides']);
  assert.deepStrictEqual(rows(['Work', '']).map(([id]) => id), ['/u/a/', '/u/a/\nHome', '/u/a/\nShopping']);
  assert.deepStrictEqual(rows(['Work', 'Home', '']), []); // a single one is no choice
  assert.deepStrictEqual(rows([], tasks.slice(0, 2)), []);
});

test('offers the categories of a list and opens one of them without loading it again', async () => {
  const app = startPkjs(GROUPED, { list: LISTS, task: TASKS });
  await app.settled();
  app.message({ OPEN_LIST: LIST, VIEW: 3 });
  await app.settled();
  assert.deepStrictEqual(received(app, 3), ['', 'Home', 'Shopping', 'Work', '']); // the watch has the other names
  app.message({ OPEN_LIST: SHOPPING, VIEW: 1 });
  await app.settled();
  assert.deepStrictEqual(received(app, 1), ['milk', 'oat']);
  assert.deepStrictEqual(app.invoked, [['select_list', { listId: '/u/a/' }]]);
  // What is completed there is gone from the categories
  app.message({ TASK: items.keyOf('milk'), LIST: SHOPPING, FIELD: 0, VALUE: 1 });
  app.message({ OPEN_LIST: LIST, VIEW: 3 });
  await app.settled();
  assert.deepStrictEqual(received(app, 3), ['', 'Home', 'Work', '']);
  assert.deepStrictEqual(app.invoked[1], ['set_done', { uid: 'milk', done: true, listId: '/u/a/' }]);
});

test('a new task gets the category it was added in', async () => {
  const app = startPkjs(GROUPED, { list: LISTS, task: TASKS });
  await app.settled();
  app.message({ OPEN_LIST: LIST, VIEW: 3 });
  await app.settled();
  app.message({ OPEN_LIST: SHOPPING, VIEW: 1 });
  await app.settled();
  app.message({ ADD_TASK: 'Tea', LIST: SHOPPING, REQUEST: 1, TIME: 2 });
  app.message({ ADD_TASK: 'Sub', LIST: SHOPPING, PARENT: items.keyOf('milk'), REQUEST: 2, TIME: 2 });
  app.message({ ADD_TASK: 'Any', LIST: OTHERS, REQUEST: 3, TIME: 2 });
  await app.settled();
  assert.deepStrictEqual(app.invoked.slice(1).map(([, args]) => args), [
    { title: 'Tea', uid: '2-1@caldav-tasks', listId: '/u/a/', category: 'Shopping' },
    { title: 'Sub', uid: '2-2@caldav-tasks', listId: '/u/a/', parentUid: 'milk' },
    { title: 'Any', uid: '2-3@caldav-tasks', listId: '/u/a/' }]);
});

test('sends no categories for a list without any, and hides none while they are off', async () => {
  const plain = startPkjs(GROUPED, { list: LISTS, task: [inCategories('call', [])] });
  await plain.settled();
  plain.message({ OPEN_LIST: LIST, VIEW: 3 });
  await plain.settled();
  assert.deepStrictEqual(received(plain, 3), []);
  const off = startPkjs({ settings: '{"hiddenCategories":["Shopping"]}' }, { list: LISTS, task: TASKS });
  await off.settled();
  off.message({ OPEN_LIST: LIST, VIEW: 1 });
  await off.settled();
  assert.deepStrictEqual(received(off, 1), ['milk', 'oat', 'slides', 'call']);
});

test('opens the only list at the start', async () => {
  const start = (chosen, ids = ['/u/a/', '/u/b/']) => settings.message(chosen, ids).START_LIST;
  assert.strictEqual(start({}), 0);
  assert.strictEqual(start({}, ['/u/a/']), LIST);
  assert.strictEqual(start({ hiddenLists: ['/u/b/'] }), LIST);
  assert.strictEqual(start({ hiddenLists: ['/u/b/'], startList: '/u/b/' }), LIST);
  assert.strictEqual(start({ hiddenLists: ['/u/a/', '/u/b/'] }), 0); // then all are shown
  assert.strictEqual(start({ hiddenLists: ['/u/b/'], myDay: true }), 0); // My Day is there to choose too
  // The watch learns of it once the lists are known
  const app = startPkjs({ listIds: '[]' }, { list: LISTS.slice(0, 1) });
  await app.settled();
  assert.deepStrictEqual(app.sent.filter((m) => m.START_LIST !== undefined).map((m) => m.START_LIST), [0, LIST]);
});

test('shows only one category, and gives it to new tasks', async () => {
  const chosen = { settings: '{"groupByCategory":true,"hiddenCategories":["Home","Work",""]}' };
  const app = startPkjs(chosen, { list: LISTS, task: TASKS });
  await app.settled();
  app.message({ OPEN_LIST: LIST, VIEW: 3 });
  await app.settled();
  assert.deepStrictEqual(received(app, 3), []); // so the watch opens the tasks
  app.message({ OPEN_LIST: LIST, VIEW: 1 });
  await app.settled();
  assert.deepStrictEqual(received(app, 1), ['milk', 'oat']);
  app.message({ ADD_TASK: 'Tea', LIST: LIST, REQUEST: 1, TIME: 2 });
  await app.settled();
  assert.strictEqual(app.invoked.at(-1)[1].category, 'Shopping');
  // The same once everything there is done
  app.subscribed.task.onData({ instances: [inCategories('call', [])] });
  app.message({ ADD_TASK: 'Rice', LIST: LIST, REQUEST: 2, TIME: 2 });
  await app.settled();
  assert.deepStrictEqual(received(app, 1), []);
  assert.strictEqual(app.invoked.at(-1)[1].category, 'Shopping');
  // A list that never had a category isn't empty
  const plain = startPkjs(chosen, { list: LISTS, task: [inCategories('call', [])] });
  await plain.settled();
  plain.message({ OPEN_LIST: LIST, VIEW: 1 });
  await plain.settled();
  assert.deepStrictEqual(received(plain, 1), ['call']);
  plain.message({ ADD_TASK: 'Tea', LIST: LIST, REQUEST: 1, TIME: 2 });
  await plain.settled();
  assert.ok(!('category' in plain.invoked.at(-1)[1]));
});
