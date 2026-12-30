const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// Loads src/plugin/index.js with a minimal stand-in for the phone app.
function start(fetch, account) {
  const secure = new Map(account ? [['account', JSON.stringify(account)]] : []);
  const local = new Map();
  const handlers = {};
  global.localStorage = { getItem: (k) => (local.has(k) ? local.get(k) : null), setItem: (k, v) => local.set(k, v), removeItem: (k) => local.delete(k) };
  global.fetch = fetch;
  global.Pebble = {
    secureStorage: {
      getItem: async (k) => (secure.has(k) ? secure.get(k) : null),
      setItem: async (k, v) => { secure.set(k, v); },
      removeItem: async (k) => { secure.delete(k); },
    },
    refreshSources() {},
    registerSourceHandler: (f) => { handlers.source = f; },
    registerActionHandler: (f) => { handlers.action = f; },
    registerConfigHandler: (f) => { handlers.config = f; },
  };
  delete require.cache[require.resolve('../src/plugin/index.js')];
  require('../src/plugin/index.js');
  const read = (item) => new Promise((resolve) => handlers.source({ category: 'tasks', item },
    { data: resolve, error: (code) => resolve({ error: code }) }));
  return {
    read,
    state: async () => (await read('status')).instances[0].properties.state.longText.text,
    invoke: (action, args) => new Promise((resolve) => handlers.action({ action, args },
      { ok: (result) => resolve({ ok: true, ...result }), error: (code, message) => resolve({ ok: false, code, message }) })),
    settings: (message) => new Promise((resolve) => handlers.config(message, resolve)),
    account: () => JSON.parse(secure.get('account') || 'null'),
  };
}

const response = (status, text = '') => ({ status, headers: { get: () => null }, text: async () => text });
const LISTS = '<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>/u/a/</href>' +
  '<propstat><prop><resourcetype><C:calendar/></resourcetype><displayname>A</displayname>' +
  '<C:calendar-home-set><href>/u/</href></C:calendar-home-set></prop><status>HTTP/1.1 200 OK</status></propstat>' +
  '</response></multistatus>';
const passwordOf = (options) => Buffer.from(options.headers.Authorization.slice(6), 'base64').toString().split(':')[1];
const accepting = (password) => async (url, options) =>
  (passwordOf(options) === password ? response(207, LISTS) : response(401));
const ACCOUNT = { url: 'https://cal.example.com/', user: 'u', password: 'right' };

test('reports NOT_CONFIGURED and AUTH through tasks/status', async () => {
  const unconfigured = start(accepting('right'));
  assert.ok((await unconfigured.read('list')).error);
  assert.strictEqual(await unconfigured.state(), 'NOT_CONFIGURED');
  const wrong = start(accepting('right'), { ...ACCOUNT, password: 'wrong' });
  assert.strictEqual((await wrong.read('list')).error, 'AUTH_REQUIRED');
  assert.strictEqual(await wrong.state(), 'AUTH');
});

test('starts over if the credentials change while the lists are loading', async () => {
  let phone;
  let changed = false;
  phone = start(async (url, options) => {
    if (!changed) {
      changed = true;
      await Pebble.secureStorage.setItem('account', JSON.stringify(ACCOUNT));
    }
    return accepting('right')(url, options);
  }, { ...ACCOUNT, password: 'wrong' });
  assert.strictEqual((await phone.read('list')).instances[0].properties.name.longText.text, 'A');
  assert.strictEqual(await phone.state(), 'OK');
  assert.strictEqual(phone.account().password, 'right');
});

test('never hands the password to the settings page', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  for (const message of [{ type: 'load' }, { type: 'save', url: ACCOUNT.url, user: 'u', password: '' }]) {
    assert.ok(!JSON.stringify(await phone.settings(message)).includes('right'));
  }
});

test('reuses the stored password only for the same user and server', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  const save = (extra) => phone.settings({ type: 'save', url: ACCOUNT.url, user: 'u', password: '', ...extra });
  assert.strictEqual((await save({ url: 'https://other.example.com/' })).code, 'MISSING_PASSWORD');
  assert.strictEqual((await save({ user: 'v' })).code, 'MISSING_PASSWORD');
  assert.ok((await save({})).steps.every((step) => step.ok));
  assert.deepStrictEqual(phone.account(), { ...ACCOUNT, home: 'https://cal.example.com/u/' });
});

test('connects over http only after the user agreed, and asks for the password again', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  const save = (extra) => phone.settings({ type: 'save', url: 'http://cal.example.com/', user: 'u', password: 'right', ...extra });
  assert.strictEqual((await save({})).code, 'INSECURE_ADDRESS');
  assert.deepStrictEqual(phone.account(), ACCOUNT);
  assert.strictEqual((await save({ allowHttp: true, password: '' })).code, 'MISSING_PASSWORD');
  assert.ok((await save({ allowHttp: true })).steps.every((step) => step.ok));
  assert.strictEqual(phone.account().home, 'http://cal.example.com/u/');
});

test('signing out deletes the credentials', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  assert.strictEqual((await phone.settings({ type: 'signOut' })).configured, false);
  assert.strictEqual(phone.account(), null);
  assert.ok((await phone.read('task')).error);
  assert.strictEqual(await phone.state(), 'NOT_CONFIGURED');
});

test('serves the tasks of the selected list', async () => {
  const todo = (uid, extra) => `<response><href>/u/a/${uid}.ics</href><propstat><prop><getetag>"1"</getetag>` +
    `<C:calendar-data>BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:${uid}\nSUMMARY:Task ${uid}\n${extra}END:VTODO\nEND:VCALENDAR</C:calendar-data>` +
    '</prop><status>HTTP/1.1 200 OK</status></propstat></response>';
  const requested = [];
  const phone = start(async (url, options) => {
    requested.push(options.method + ' ' + url);
    return response(207, '<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">' +
      todo('b', 'RELATED-TO:a\nSTATUS:COMPLETED\n') + todo('a', 'X-APPLE-SORT-ORDER:5\n') + '</multistatus>');
  }, ACCOUNT);
  assert.deepStrictEqual((await phone.read('task')).instances, []);
  assert.strictEqual((await phone.invoke('select_list', { listId: 'https://evil.example.com/' })).ok, false);
  assert.deepStrictEqual(await phone.invoke('select_list', { listId: '/u/a/' }), { ok: true, refreshed: ['tasks/task', 'tasks/completed'] });
  const { instances } = await phone.read('task');
  assert.deepStrictEqual(requested, ['REPORT https://cal.example.com/u/a/']);
  assert.deepStrictEqual(instances.map((i) => [i.instanceId, i.properties.name.longText.text, i.properties.done.boolean.value,
    i.properties.parentId.longText.text]), [['a', 'Task a', false, ''], ['b', 'Task b', true, 'a']]);
  assert.strictEqual(instances[0].properties.order.numericValue.value, 5);
  assert.deepStrictEqual((await phone.read('completed')).instances, []);
  assert.strictEqual(instances[1].properties.order, undefined);
});

test('completes a task and passes on why it failed', async () => {
  const requests = [];
  let status = 204;
  const phone = start(async (url, options) => {
    requests.push(options);
    if (options.method === 'PUT') return response(status);
    return response(207, '<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>/u/a/t.ics</href>' +
      '<propstat><prop><getetag>"1"</getetag><C:calendar-data>BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:t\nEND:VTODO\nEND:VCALENDAR</C:calendar-data>' +
      '</prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>');
  }, ACCOUNT);
  localStorage.setItem('language', 'en_US');
  assert.deepStrictEqual(await phone.invoke('set_done', { uid: 't', done: true, listId: '/u/a/' }), { ok: true, refreshed: ['tasks/task', 'tasks/completed'], text: 'Completed' });
  assert.ok(requests[1].body.includes('STATUS:COMPLETED'));
  status = 403;
  assert.strictEqual((await phone.invoke('set_done', { uid: 't', done: true, listId: '/u/a/' })).message, 'FORBIDDEN');
  for (const args of [{ uid: 't', done: true }, { uid: '', done: true, listId: '/u/a/' }, { uid: 't', done: 'no', listId: '/u/a/' }]) {
    assert.strictEqual((await phone.invoke('set_done', args)).code, 'INVALID_ARGS');
  }
});

test('adds root tasks on top and subtasks at the end', async () => {
  const requests = [];
  const phone = start(async (url, options) => {
    requests.push(options);
    if (options.method === 'PUT') return response(201);
    return response(207, '<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>/u/a/t.ics</href>' +
      '<propstat><prop><C:calendar-data>BEGIN:VTODO\nUID:t\nX-APPLE-SORT-ORDER:1024\nEND:VTODO</C:calendar-data>' +
      '</prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>');
  }, ACCOUNT);
  assert.strictEqual((await phone.invoke('add_task', { title: ' Milk ', uid: 'n1', listId: '/u/a/' })).ok, true);
  assert.match(requests[1].body, /UID:n1\r\n[\s\S]*SUMMARY:Milk\r\n[\s\S]*X-APPLE-SORT-ORDER:0\r\n/);
  assert.strictEqual((await phone.invoke('add_task', { title: 'Oat', parentUid: 't', listId: '/u/a/' })).ok, true);
  assert.match(requests[2].body, /RELATED-TO;RELTYPE=PARENT:t\r\n/);
  for (const args of [{ title: ' ', listId: '/u/a/' }, { title: 'x', uid: '../x', listId: '/u/a/' }, { title: 'x' }]) {
    assert.strictEqual((await phone.invoke('add_task', args)).code, 'INVALID_ARGS');
  }
});

test('adds root tasks at the end if the user wants that', async () => {
  const requests = [];
  const phone = start(async (url, options) => { requests.push(options); return response(201); }, ACCOUNT);
  await phone.settings({ type: 'settings', settings: { newTasks: 'bottom' } });
  assert.strictEqual((await phone.invoke('add_task', { title: 'Milk', listId: '/u/a/' })).ok, true);
  assert.deepStrictEqual(requests.map((r) => r.method), ['PUT']);
  assert.doesNotMatch(requests[0].body, /X-APPLE-SORT-ORDER/);
});

test('keeps the settings, with defaults for what is missing or unknown', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  const defaults = { touch: true, startList: '', hiddenLists: [], vibration: 'all', theme: 'watch', newTasks: 'top',
    myDay: false, favorites: false, timeline: false, groupByCategory: false, hiddenCategories: [], reminders: true, syncEvery: '60', syncMinute: 37,
    keyboard: false, newTaskInput: 'voice' };
  assert.deepStrictEqual((await phone.settings({ type: 'load' })).settings, defaults);
  await phone.settings({ type: 'settings', settings: { touch: false, startList: '/u/a/', theme: 'pink' } });
  const { settings } = await phone.settings({ type: 'settings', settings: { vibration: 'errors', hiddenLists: ['/u/b/', 5] } });
  assert.deepStrictEqual(settings, { ...defaults, touch: false, startList: '/u/a/', vibration: 'errors', hiddenLists: ['/u/b/'] });
  assert.deepStrictEqual((await phone.settings({ type: 'load' })).settings, settings);
  // Only a minute of the hour
  for (const [given, kept] of [[0, 0], [59, 59], [60, 37], [-1, 37], ['5', 37]]) {
    assert.strictEqual((await phone.settings({ type: 'settings', settings: { syncMinute: given } })).settings.syncMinute, kept);
  }
  // A hidden list can't be the start list
  const hiding = await phone.settings({ type: 'settings', settings: { hiddenLists: ['/u/a/', '/u/b/'] } });
  assert.strictEqual(hiding.settings.startList, '');
  await phone.settings({ type: 'settings', settings });
  // Signing out forgets what belongs to the account, not the rest
  assert.deepStrictEqual((await phone.settings({ type: 'signOut' })).settings, { ...settings, startList: '', hiddenLists: [] });
  localStorage.setItem('settings', '{');
  assert.deepStrictEqual((await phone.settings({ type: 'load' })).settings, defaults);
});

test('offers the keyboard only for a Pebble Time 2 in English', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  const offered = async () => (await phone.settings({ type: 'load' })).hasKeyboard;
  assert.strictEqual(await offered(), false); // the app wasn't opened yet
  for (const [platform, language, expected] of [['emery', 'en_US', true], ['emery', 'de_DE', false], ['gabbro', 'en_US', false], ['flint', 'en_US', false]]) {
    localStorage.setItem('platform', platform);
    localStorage.setItem('language', language);
    assert.strictEqual(await offered(), expected, platform + ' ' + language);
  }
});

test('gives the settings page the lists to choose from', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  assert.deepStrictEqual(await phone.settings({ type: 'lists' }), { lists: [{ id: '/u/a/', name: 'A' }] });
  assert.strictEqual((await start(accepting('right')).settings({ type: 'lists' })).code, 'NOT_CONFIGURED');
});

test('copes with a status written by another version', async () => {
  const phone = start(accepting('right'), ACCOUNT);
  localStorage.setItem('status', 'AUTH');
  assert.strictEqual((await phone.read('list')).instances.length, 1);
  assert.strictEqual(await phone.state(), 'OK');
});

test('uses no timers, which the phone refuses to plugins', () => {
  const folder = path.join(__dirname, '../src/plugin');
  for (const file of fs.readdirSync(folder)) {
    assert.doesNotMatch(fs.readFileSync(path.join(folder, file), 'utf8'), /\b(set|clear)(Timeout|Interval)\(/, file);
  }
});

test('names the permission that is missing, and tests the saved account again', async () => {
  let granted = [];
  const denied = Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
  const phone = start(async (url, options) => {
    if (!granted.includes('LocalNetwork')) throw denied;
    return accepting('right')(url, options);
  });
  const allow = (...permissions) => { granted = permissions; };
  global.Pebble.permissions = { query: async (name) => (granted.includes(name) ? 'granted' : 'prompt') };
  const missing = async () => (await phone.settings({ type: 'permission' })).missing;
  assert.strictEqual(await missing(), null); // there is no account
  assert.strictEqual((await phone.settings({ type: 'test' })).code, 'NOT_CONFIGURED');
  const saved = await phone.settings({ type: 'save', url: 'http://192.168.1.5:5232', allowHttp: true, user: 'u', password: 'right' });
  assert.deepStrictEqual(saved.steps.map((step) => step.code), ['PERMISSION', 'PERMISSION']);
  assert.strictEqual(await missing(), 'LOCAL_NETWORK');
  allow('LocalNetwork');
  assert.strictEqual(await missing(), null);
  const again = await phone.settings({ type: 'test' });
  assert.ok(again.steps.slice(0, 2).every((step) => step.ok));
  assert.strictEqual(again.lists.length, 1);
  // A public name needs the internet, and the local network if it stands for a server at home
  await phone.settings({ type: 'save', url: 'https://cal.example.com', user: 'u', password: 'right' });
  allow();
  assert.strictEqual(await missing(), 'INTERNET');
  allow('Internet/cal.example.com');
  assert.strictEqual(await missing(), 'LOCAL_NETWORK');
  global.Pebble.permissions.query = async () => { throw new Error('unknown'); };
  assert.strictEqual(await missing(), null);
});

test('tells addresses in the local network', () => {
  const { isLocalAddress } = require('../src/plugin/caldav');
  for (const host of ['10.0.0.2', '192.168.1.5:5232', '172.16.0.1', '[fe80::1]:80', 'nas', 'nas.local']) assert.ok(isLocalAddress('http://' + host + '/'), host);
  for (const host of ['cal.example.com', '172.32.0.1', '8.8.8.8', '10.example.com', '[2001:db8::1]']) assert.ok(!isLocalAddress('https://' + host + '/'), host);
});
