// My Day, favorites and the timeline: the plugin from its settings to the requests and pins.
const test = require('node:test');
const assert = require('node:assert');

const MINUTE = 60000;
const todo = (uid, ...lines) => ['BEGIN:VCALENDAR', 'BEGIN:VTODO', 'UID:' + uid, 'SUMMARY:Task ' + uid, ...lines,
  'END:VTODO', 'END:VCALENDAR', ''].join('\r\n');
const inMinutes = (minutes) => 'DUE:' + new Date(Date.now() + minutes * MINUTE).toISOString().replace(/[-:]|\.\d+/g, '');

// A phone with a server: lists is { path: { uid: ical } }
function start(t, lists, { permission = 'granted', now } = {}) {
  if (now) t.mock.timers.enable({ apis: ['Date'], now });
  const secure = { account: JSON.stringify({ url: 'https://cal.example.com/', user: 'u', password: 'p', home: 'https://cal.example.com/u/' }) };
  const local = {};
  const handlers = {};
  const phone = { lists, permission, requests: [], calls: [], pins: new Map(), broken: null };
  const answer = (status, text = '') => ({ status, headers: { get: () => null }, text: async () => text });
  const multistatus = (responses) => answer(207, '<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">' +
    responses.map(([href, prop]) => `<response><href>${href}</href><propstat><prop>${prop}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`).join('') +
    '</multistatus>');
  global.localStorage = { getItem: (k) => (k in local ? local[k] : null), setItem: (k, v) => { local[k] = v; }, removeItem: (k) => { delete local[k]; } };
  global.fetch = async (url, { method, body }) => {
    const path = url.replace('https://cal.example.com', '');
    phone.requests.push(method + ' ' + path);
    if (path === phone.broken) return answer(500);
    if (method === 'GET') return answer(200);
    if (method === 'PROPFIND') {
      return multistatus(Object.keys(lists).map((id) => [id, `<resourcetype><C:calendar/></resourcetype><displayname>Name of ${id}</displayname>`]));
    }
    if (method === 'PUT') {
      const [, list, uid] = /^(.*\/)([^/]*)\.ics$/.exec(path);
      lists[list][uid] = body;
      return answer(204);
    }
    return multistatus(Object.entries(lists[path]).map(([uid, ical]) => [`${path}${uid}.ics`, `<getetag>"1"</getetag><C:calendar-data>${ical}</C:calendar-data>`]));
  };
  global.Pebble = {
    secureStorage: { getItem: async (k) => secure[k] || null, setItem: async (k, v) => { secure[k] = v; }, removeItem: async (k) => { delete secure[k]; } },
    permissions: { query: async () => phone.permission },
    insertTimelinePin: (pin) => {
      phone.calls.push('insert');
      if (phone.permission === 'granted') phone.pins.set(pin.id, pin);
    },
    deleteTimelinePin: (id) => { phone.calls.push('delete'); assert.ok(phone.pins.delete(id)); },
    refreshSources() {},
    registerSourceHandler: (f) => { handlers.source = f; },
    registerActionHandler: (f) => { handlers.action = f; },
    registerConfigHandler: (f) => { handlers.config = f; },
  };
  delete require.cache[require.resolve('../src/plugin/index.js')];
  require('../src/plugin/index.js');
  phone.read = (item) => new Promise((resolve) => handlers.source({ category: 'tasks', item },
    { data: resolve, error: (code) => resolve({ error: code }) }));
  phone.uids = async (item = 'task') => (await phone.read(item)).instances.map((i) => i.instanceId);
  phone.invoke = (action, args) => new Promise((resolve) => handlers.action({ action, args },
    { ok: (result) => resolve({ ok: true, ...result }), error: (code, message) => resolve({ ok: false, code, message }) }));
  phone.configure = (message) => new Promise((resolve) => handlers.config(message, resolve));
  phone.set = (settings) => phone.configure({ type: 'settings', settings });
  phone.titles = () => [...phone.pins.values()].map((pin) => pin.layout.title.replace('Task ', '')).sort();
  return phone;
}

const marked = () => ({
  '/u/a/': {
    fav: todo('fav', 'PRIORITY:1'), old: todo('old', 'CATEGORIES:FAVORITE', 'STATUS:COMPLETED'), sub: todo('sub', 'RELATED-TO:fav', 'STATUS:COMPLETED'),
    plain: todo('plain'), day: todo('day', 'CATEGORIES:MYDAY-2026-07-05'),
  },
  '/u/b/': { both: todo('both', 'CATEGORIES:FAVORITE,MYDAY-2026-07-05'), late: todo('late', 'CATEGORIES:MYDAY-2026-07-04', 'DUE;VALUE=DATE:20260704'),
    due: todo('due', 'DUE;VALUE=DATE:20260705'), next: todo('next', 'DUE;VALUE=DATE:20260706') },
});

test('everything is off by default: no smart lists, no pins, no extra requests', async (t) => {
  const phone = start(t, { '/u/a/': { t: todo('t', inMinutes(60)) }, '/u/b/': {} });
  await phone.read('list');
  for (const listId of ['my-day', 'favorites']) assert.strictEqual((await phone.invoke('select_list', { listId })).code, 'INVALID_ARGS');
  await phone.invoke('select_list', { listId: '/u/a/' });
  assert.strictEqual((await phone.read('task')).instances[0].properties.smartList, undefined);
  assert.strictEqual((await phone.invoke('update_timeline', {})).ok, true);
  await phone.invoke('set_done', { uid: 't', done: true, listId: '/u/a/' });
  await phone.set({ theme: 'dark' });
  assert.deepStrictEqual(phone.requests, ['PROPFIND /u/', 'REPORT /u/a/', 'REPORT /u/a/', 'PUT /u/a/t.ics']);
  assert.deepStrictEqual(phone.calls, []);
  assert.strictEqual(localStorage.getItem('pins'), null);
});

test('serves the favorites and My Day of all lists that are shown', async (t) => {
  const phone = start(t, marked(), { now: new Date(2026, 6, 5, 23, 59) });
  await phone.set({ myDay: true, favorites: true });
  assert.strictEqual((await phone.invoke('select_list', { listId: 'favorites' })).ok, true);
  const { instances } = await phone.read('task');
  assert.deepStrictEqual(instances.map((i) => [i.instanceId, i.properties.listId.longText.text, i.properties.smartList.longText.text]),
    [['both', '/u/b/', 'favorites'], ['fav', '/u/a/', 'favorites'], ['sub', '/u/a/', 'favorites']]);
  assert.deepStrictEqual(await phone.uids('completed'), ['old']);
  await phone.invoke('select_list', { listId: 'my-day' });
  assert.deepStrictEqual(await phone.uids(), ['both', 'day', 'due']);
  await phone.set({ hiddenLists: ['/u/b/'] });
  assert.deepStrictEqual(await phone.uids(), ['day']);
  assert.deepStrictEqual(phone.calls, []);
  // Only a list of the server can take a new task
  assert.strictEqual((await phone.invoke('add_task', { title: 'x' })).code, 'INVALID_ARGS');
  t.mock.timers.setTime(new Date(2026, 6, 6, 0, 0).getTime());
  assert.deepStrictEqual(await phone.uids(), []);
  await phone.set({ hiddenLists: [] });
  assert.deepStrictEqual(await phone.uids(), ['next']);
  // Turned off again, nothing is selected
  await phone.set({ myDay: false });
  phone.requests.length = 0;
  assert.deepStrictEqual(await phone.uids(), []);
  assert.deepStrictEqual(phone.requests, []);
});

test('a smart list can open at the start as long as it is on', async (t) => {
  const phone = start(t, {});
  assert.strictEqual((await phone.set({ startList: 'my-day' })).settings.startList, '');
  assert.strictEqual((await phone.set({ startList: 'my-day', myDay: true })).settings.startList, 'my-day');
  assert.strictEqual((await phone.set({ myDay: false })).settings.startList, '');
});

test('pins the open tasks with a due date when turned on, and removes them when turned off', async (t) => {
  const phone = start(t, {
    '/u/a/': {
      timed: todo('timed', inMinutes(60)), none: todo('none'), done: todo('done', inMinutes(60), 'STATUS:COMPLETED'),
      cancelled: todo('cancelled', inMinutes(60), 'STATUS:CANCELLED'), ago: todo('ago', inMinutes(-5 * 24 * 60)),
      parent: todo('parent'), sub: todo('sub', 'RELATED-TO:parent', inMinutes(90)),
    },
    '/u/b/': { day: todo('day', 'DUE;VALUE=DATE:20991231') },
  });
  assert.strictEqual((await phone.set({ timeline: true })).timeline, 'OK');
  assert.deepStrictEqual(phone.titles(), ['day', 'sub', 'timed']);
  const day = [...phone.pins.values()].find((pin) => pin.layout.title === 'Task day');
  assert.ok(day.id.length <= 64);
  assert.deepStrictEqual([day.time, day.duration, day.layout.type, day.layout.locationName], [new Date(2099, 11, 31).toISOString(), 1440, 'calendarPin', 'Name of /u/b/']);
  // Unchanged pins aren't sent again
  phone.calls.length = 0;
  await phone.set({ timeline: true });
  assert.deepStrictEqual(phone.calls, []);
  await phone.set({ hiddenLists: ['/u/b/'] });
  assert.deepStrictEqual(phone.titles(), ['sub', 'timed']);
  await phone.set({ timeline: false });
  assert.deepStrictEqual(phone.titles(), []);
});

const pinOf = (phone, uid) => [...phone.pins.values()].find((pin) => pin.layout.title === 'Task ' + uid);

test('reminds of tasks with a time, unless that is turned off or over', async (t) => {
  const phone = start(t, { '/u/a/': { soon: todo('soon', 'DUE:20260705T100000Z'), day: todo('day', 'DUE;VALUE=DATE:20260706'), over: todo('over', 'DUE:20260705T080000Z') } },
    { now: Date.UTC(2026, 6, 5, 9) });
  await phone.set({ timeline: true });
  assert.deepStrictEqual(pinOf(phone, 'soon').reminders.map((r) => [r.time, r.layout.type, r.layout.title]),
    [['2026-07-05T10:00:00.000Z', 'genericReminder', 'Task soon']]);
  assert.strictEqual(pinOf(phone, 'day').reminders, undefined);
  assert.strictEqual(pinOf(phone, 'over').reminders, undefined);
  // That the time is over doesn't send the pin again: the user may have removed it
  phone.calls.length = 0;
  t.mock.timers.setTime(Date.UTC(2026, 6, 5, 11));
  await phone.invoke('update_timeline', {});
  assert.deepStrictEqual(phone.calls, []);
  t.mock.timers.setTime(Date.UTC(2026, 6, 5, 9));
  await phone.set({ reminders: false });
  assert.strictEqual(pinOf(phone, 'soon').reminders, undefined);
});

test('a pin can complete its task on the server, but not a repeating one', async (t) => {
  const phone = start(t, { '/u/a/': { one: todo('one', inMinutes(60)), all: todo('all', 'DUE;VALUE=DATE:20991231'), weekly: todo('weekly', inMinutes(60), 'RRULE:FREQ=WEEKLY') } });
  localStorage.setItem('language', 'de_DE');
  await phone.set({ timeline: true });
  assert.strictEqual(pinOf(phone, 'weekly').actions, undefined);
  assert.strictEqual(pinOf(phone, 'all').actions.length, 1);
  const [{ title, type, action, args }] = pinOf(phone, 'one').actions;
  assert.deepStrictEqual([title, type], ['Erledigen', 'pluginAction']);
  // Another list may be selected by then
  const result = await phone.invoke(action, args);
  assert.deepStrictEqual([result.ok, result.text], [true, 'Erledigt']);
  assert.match(phone.lists['/u/a/'].one, /STATUS:COMPLETED/);
  assert.deepStrictEqual(phone.titles(), ['all', 'weekly']);
});

test('the pins follow the language of the watch', async (t) => {
  const phone = start(t, { '/u/a/': { x: todo('x', inMinutes(60)) } });
  localStorage.setItem('language', 'en_US');
  await phone.set({ timeline: true });
  assert.strictEqual(pinOf(phone, 'x').actions[0].title, 'Complete');
  localStorage.setItem('language', 'de_DE');
  await phone.set({ timeline: true });
  assert.strictEqual(pinOf(phone, 'x').actions[0].title, 'Erledigen');
  assert.strictEqual(phone.pins.size, 1);
});

test('keeps the pins up to date while the app is used', async (t) => {
  const phone = start(t, { '/u/a/': { x: todo('x', inMinutes(60)), y: todo('y', inMinutes(60)) }, '/u/b/': { z: todo('z', inMinutes(60)) } });
  await phone.set({ timeline: true });
  const [idOfX] = [...phone.pins].find(([, pin]) => pin.layout.title === 'Task x');
  const timeOfX = () => [...phone.pins.values()].find((pin) => pin.layout.title === 'Task x').time;
  await phone.invoke('select_list', { listId: '/u/a/' });

  // Completed on the watch: gone without another request
  phone.requests.length = 0;
  await phone.invoke('set_done', { uid: 'x', done: true, listId: '/u/a/' });
  assert.deepStrictEqual(phone.requests, ['REPORT /u/a/', 'PUT /u/a/x.ics']);
  assert.deepStrictEqual(phone.titles(), ['y', 'z']);
  // Reopened: back when the list is read, under a new id
  await phone.invoke('set_done', { uid: 'x', done: false, listId: '/u/a/' });
  await phone.read('task');
  assert.deepStrictEqual(phone.titles(), ['x', 'y', 'z']);
  assert.ok(!phone.pins.has(idOfX));
  // Changed and deleted elsewhere
  const before = timeOfX();
  phone.lists['/u/a/'].x = todo('x', inMinutes(120));
  delete phone.lists['/u/a/'].y;
  await phone.read('task');
  assert.deepStrictEqual(phone.titles(), ['x', 'z']);
  assert.notStrictEqual(timeOfX(), before);
  // The list is gone from the server
  delete phone.lists['/u/b/'];
  await phone.read('list');
  assert.deepStrictEqual(phone.titles(), ['x']);
});

test('update_timeline takes the lists in turn, one request each, even past a broken one', async (t) => {
  const phone = start(t, { '/u/a/': {}, '/u/b/': {}, '/u/c/': {} }, { now: Date.UTC(2026, 6, 5) });
  await phone.set({ timeline: true });
  phone.lists['/u/c/'].t = todo('t', 'DUE:20260706T100000Z');
  phone.requests.length = 0;
  phone.broken = '/u/b/';
  const results = [];
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(1000);
    results.push((await phone.invoke('update_timeline', {})).ok);
  }
  assert.deepStrictEqual(phone.requests, ['REPORT /u/a/', 'REPORT /u/b/', 'REPORT /u/c/', 'REPORT /u/a/']);
  assert.deepStrictEqual(results, [true, false, true, true]);
  assert.deepStrictEqual(phone.titles(), ['t']);
});

test('sends every pin again on request, list by list, under the same ids', async (t) => {
  const phone = start(t, { '/u/a/': { x: todo('x', 'DUE:20260706T100000Z') }, '/u/b/': { y: todo('y', 'DUE:20260706T100000Z') } }, { now: Date.UTC(2026, 6, 5) });
  await phone.set({ timeline: true });
  const ids = [...phone.pins.keys()].sort();
  phone.pins.clear(); // the app was removed and is back, with its localStorage
  phone.broken = '/u/a/';
  t.mock.timers.tick(1000);
  assert.strictEqual((await phone.invoke('update_timeline', { resend: true })).ok, false);
  t.mock.timers.tick(1000);
  await phone.invoke('update_timeline', {});
  assert.deepStrictEqual(phone.titles(), ['y']);
  phone.broken = null;
  t.mock.timers.tick(1000);
  await phone.invoke('update_timeline', {});
  assert.deepStrictEqual([...phone.pins.keys()].sort(), ids);
  // Once is enough
  phone.calls.length = 0;
  for (let i = 0; i < 2; i++) await phone.invoke('update_timeline', {});
  assert.deepStrictEqual(phone.calls, []);
});

test('a server that does not answer leaves the pins alone', async (t) => {
  const phone = start(t, { '/u/a/': { x: todo('x', inMinutes(60)) } });
  await phone.set({ timeline: true });
  phone.broken = '/u/a/';
  assert.strictEqual((await phone.set({ timeline: true })).timeline, 'SERVER');
  assert.deepStrictEqual(phone.titles(), ['x']);
});

test('asks for the permission once and adds the pins when it is there', async (t) => {
  const phone = start(t, { '/u/a/': { x: todo('x', inMinutes(60)), y: todo('y', inMinutes(60)) } }, { permission: 'prompt' });
  assert.strictEqual((await phone.set({ timeline: true })).timeline, 'TIMELINE_PERMISSION');
  assert.deepStrictEqual(phone.calls, ['insert']);
  phone.permission = 'denied';
  await phone.invoke('update_timeline', {});
  assert.deepStrictEqual(phone.calls, ['insert']);
  phone.permission = 'granted';
  await phone.invoke('update_timeline', {});
  assert.deepStrictEqual(phone.titles(), ['x', 'y']);
});

test('signing out or in as someone else removes the pins', async (t) => {
  const phone = start(t, { '/u/a/': { x: todo('x', inMinutes(60)) } });
  await phone.set({ timeline: true });
  assert.deepStrictEqual(phone.titles(), ['x']);
  await phone.configure({ type: 'signOut' });
  assert.deepStrictEqual(phone.titles(), []);
  assert.strictEqual((await phone.invoke('update_timeline', {})).ok, true);
  assert.deepStrictEqual(phone.titles(), []);

  const other = start(t, { '/u/a/': { x: todo('x', inMinutes(60)) } });
  await other.set({ timeline: true });
  // The stand-in server doesn't let this user find any lists
  await other.configure({ type: 'save', url: 'https://cal.example.com/', user: 'v', password: 'p' });
  assert.deepStrictEqual(other.titles(), []);
});

test('marks tasks, and says which are marked', async (t) => {
  const phone = start(t, marked(), { now: new Date(2026, 6, 5, 12) });
  await phone.set({ myDay: true });
  const marks = async (listId) => {
    await phone.invoke('select_list', { listId });
    return Object.fromEntries((await phone.read('task')).instances.map((i) =>
      [i.instanceId, ['favorite', 'myDay', 'dueToday'].filter((name) => i.properties[name]).join()]));
  };
  assert.deepStrictEqual(await marks('/u/b/'), { both: 'favorite,myDay', due: 'dueToday', late: '', next: '' });
  const set = (args) => phone.invoke('set_mark', { listId: '/u/b/', ...args });
  assert.strictEqual((await set({ uid: 'next', mark: 'myDay', on: true })).ok, true);
  assert.strictEqual((await set({ uid: 'both', mark: 'favorite', on: false })).ok, true);
  assert.deepStrictEqual(await marks('/u/b/'), { both: 'myDay', due: 'dueToday', late: '', next: 'myDay' });
  assert.ok((await marks('my-day')).next.includes('myDay'));
  for (const wrong of [{ mark: 'done' }, { mark: 'toString' }, { on: 1 }, { uid: '' }]) {
    assert.strictEqual((await set({ uid: 'next', mark: 'myDay', on: true, ...wrong })).code, 'INVALID_ARGS');
  }
});

test('delivers the categories, without the marks among them', async (t) => {
  const phone = start(t, { '/u/a/': { a: todo('a', 'CATEGORIES:Work,FAVORITE,MYDAY-2026-01-01', 'CATEGORIES:At\\, home,Work'), b: todo('b') },
    '/u/b/': { c: todo('c', 'CATEGORIES:Errands', 'STATUS:COMPLETED'), d: todo('d', 'CATEGORIES:Hidden', 'RELATED-TO:c') } });
  await phone.invoke('select_list', { listId: '/u/a/' });
  const { instances } = await phone.read('task');
  const of = (uid) => instances.find((i) => i.instanceId === uid).properties.categories;
  assert.strictEqual(of('a').longText.text, 'Work\nAt, home');
  assert.strictEqual(of('b'), undefined);
  assert.deepStrictEqual((await phone.configure({ type: 'categories' })).categories, ['At, home', 'Errands', 'Work']);
});

test('adds a task with a category', async (t) => {
  const phone = start(t, { '/u/a/': {} });
  assert.ok((await phone.invoke('add_task', { title: 'Milk', listId: '/u/a/', uid: 'm', category: 'Food, drinks' })).ok);
  assert.match(phone.lists['/u/a/'].m, /\r\nCATEGORIES:Food\\, drinks\r\n/);
  assert.strictEqual((await phone.invoke('add_task', { title: 'Milk', listId: '/u/a/', category: ' ' })).ok, false);
  await phone.invoke('add_task', { title: 'Tea', listId: '/u/a/', uid: 't' });
  assert.ok(!phone.lists['/u/a/'].t.includes('CATEGORIES'));
});

test('signing out forgets the hidden categories', async (t) => {
  const phone = start(t, { '/u/a/': {} });
  await phone.set({ groupByCategory: true, hiddenCategories: ['Work', 3, ''] });
  assert.deepStrictEqual((await phone.configure({ type: 'load' })).settings.hiddenCategories, ['Work', '']); // '' stands for no category
  assert.deepStrictEqual((await phone.configure({ type: 'signOut' })).settings.hiddenCategories, []);
});
