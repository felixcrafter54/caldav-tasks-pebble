// Plugin entry point: connects the Pebble plugin API to the CalDAV code.
// It is started fresh for every request, so all state lives in the phone's storage.
const { CalDavClient, CalDavError, checkAddress, originOf, hostOf, isLocalAddress } = require('./caldav');
const { parseTask, userCategories, isFavorite, isMyDay, openTasks, completedTasks, setDone, MARKS, setMark, newTask, orderOnTop } = require('./vtodo');
const { hasKeyboard, isListId, isSmartList, withoutHidden, readSettings, changeSettings } = require('./settings');
const { isDueToday } = require('./due');
const pins = require('./pins');
const { textOf } = require('./texts');

const ACCOUNT = 'account'; // secureStorage: { url, user, password, home }
const STATUS = 'status'; // localStorage: { code, time }, the last error code or OK, no credentials
const SELECTED = 'selectedList'; // localStorage: id of the list tasks/task serves
const MAX_LISTS = 50;
const MAX_COMPLETED = 50; // root tasks; matches MAX_COMPLETED in src/pkjs/index.js
const TASK_SOURCES = ['tasks/task', 'tasks/completed'];
const MAX_TASKS = 200; // the most instances the Pebble app passes on

async function loadAccount() {
  const raw = await Pebble.secureStorage.getItem(ACCOUNT);
  return raw ? JSON.parse(raw) : null;
}

function saveAccount(account) {
  return Pebble.secureStorage.setItem(ACCOUNT, JSON.stringify(account));
}

function clientFor(account) {
  return new CalDavClient(account, (url, options) => fetch(url, options));
}

function readStatus() {
  try {
    const status = JSON.parse(localStorage.getItem(STATUS) || 'null');
    return status && status.code && status.time ? status : null;
  } catch (e) {
    return null; // written by another version
  }
}

function setStatus(code) {
  const old = readStatus();
  localStorage.setItem(STATUS, JSON.stringify({ code, time: Date.now() }));
  // Every error is announced, even the same one again: someone may have just retried
  if (code !== 'OK' || !old || old.code !== code) Pebble.refreshSources(['tasks/status']);
}

function asError(e) {
  return e instanceof CalDavError ? e : new CalDavError('UNKNOWN', String(e));
}

async function loadLists(account) {
  const { home, lists } = await clientFor(account).loadLists();
  // Don't overwrite credentials that were changed in the meantime
  if (home !== account.home && sameAccount(account, await loadAccount())) {
    await saveAccount(Object.assign({}, account, { home }));
  }
  return lists;
}

function sameAccount(a, b) {
  return a === b || (!!a && !!b && a.url === b.url && a.user === b.user && a.password === b.password);
}

// Runs load(account) for the current account. If the user changes it on the settings page meanwhile,
// starts over: the refresh the page asks for can get lost while this request is running.
async function withAccount(load) {
  for (let attempt = 1; ; attempt++) {
    const account = await loadAccount();
    let result;
    let error;
    try {
      if (!account) throw new CalDavError('NOT_CONFIGURED');
      result = await load(account);
    } catch (e) {
      error = e;
    }
    if (attempt < 3 && !sameAccount(account, await loadAccount())) continue;
    if (error) throw error;
    return result;
  }
}

const asText = (text) => ({ shortText: { text }, longText: { text } });

async function listInstances(limit) {
  const lists = await withAccount(loadLists);
  if (readSettings().timeline) pins.setLists(shownLists(lists));
  return lists.slice(0, limit || MAX_LISTS).map(({ id, name }) => ({
    instanceId: id,
    properties: { name: asText(name) },
  }));
}

const shownLists = (lists) => withoutHidden(lists.slice(0, MAX_LISTS), readSettings());

async function loadTasks(client, listId) {
  return (await client.loadRawTasks(listId)).map(({ ical }) => {
    const task = parseTask(ical);
    return task && Object.assign(task, { ical, listId });
  }).filter(Boolean);
}

// Every list the user didn't hide: [{ list, tasks }]
async function loadAllTasks(account) {
  const lists = shownLists(await loadLists(account));
  const client = clientFor(account);
  return Promise.all(lists.map(async (list) => ({ list, tasks: await loadTasks(client, list.id) })));
}

// The list tasks/task serves: a list, a smart list that is turned on, or null
function selectedList() {
  const id = localStorage.getItem(SELECTED);
  return isListId(id) || isSmartList(id, readSettings()) ? id : null;
}

function matcherOf(id) {
  const now = new Date();
  return { 'my-day': (task) => isMyDay(task, now) || isDueToday(task.ical, now), favorites: isFavorite }[id];
}

// select(tasks, matches): which tasks to serve, in which order
async function taskInstances(select, limit) {
  const selected = selectedList();
  if (!selected) {
    // Signing out also forgets the list: that isn't the same as a list without tasks
    if (!await loadAccount()) throw new CalDavError('NOT_CONFIGURED');
    return [];
  }
  const smart = !isListId(selected);
  const groups = await withAccount(async (account) => (smart ? loadAllTasks(account)
    : [{ list: { id: selected }, tasks: await loadTasks(clientFor(account), selected) }]));
  // These are at hand, so their pins cost no request
  await updatePins(groups);
  const now = new Date();
  const { myDay } = readSettings();
  const tasks = select(groups.flatMap((group) => group.tasks), smart ? matcherOf(selected) : undefined);
  return tasks.slice(0, limit || MAX_TASKS).map((task) => {
    const properties = {
      name: asText(task.title),
      done: { boolean: { value: task.done } },
      parentId: { longText: { text: task.parentUid || '' } },
      listId: { longText: { text: task.listId } },
    };
    // Only where they are true, to keep this short
    const marks = { favorite: isFavorite(task), myDay: isMyDay(task, now), dueToday: myDay && isDueToday(task.ical, now) };
    for (const mark of Object.keys(marks)) if (marks[mark]) properties[mark] = { boolean: { value: true } };
    const categories = userCategories(task);
    if (categories.length) properties.categories = { longText: { text: categories.join('\n') } };
    if (smart) properties.smartList = { longText: { text: selected } };
    if (task.order !== null) properties.order = { numericValue: { value: task.order } };
    return { instanceId: task.uid, properties };
  });
}

// Brings the pins of these lists up to date, if the user wants pins. Returns whether the phone lets us.
async function updatePins(groups) {
  if (!readSettings().timeline) return true;
  const permission = await pins.permission();
  // Turned off or signed out while the tasks were loading
  if (!readSettings().timeline || !await loadAccount()) return true;
  let allowed = true;
  for (const { list, tasks } of groups) allowed = pins.update(list.id, openTasks(tasks), permission, readSettings().reminders, new Date()) && allowed;
  return allowed;
}

// All pins at once, for the settings page. Returns a code: OK, TIMELINE_PERMISSION or an error's.
async function updateAllPins() {
  try {
    const groups = await withAccount(loadAllTasks);
    pins.setLists(groups.map((group) => group.list));
    return await updatePins(groups) ? 'OK' : 'TIMELINE_PERMISSION';
  } catch (e) {
    return asError(e).code;
  }
}

// The names of all categories, for the settings page. Those of completed tasks too: they may be used again.
async function categoryNames() {
  const groups = await withAccount(loadAllTasks);
  const names = groups.flatMap(({ tasks }) => tasks.filter((task) => !task.parentUid).flatMap(userCategories));
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

const openInstances = (limit) => taskInstances(openTasks, limit);
const completedInstances = (limit) => taskInstances((tasks, matches) => completedTasks(tasks, MAX_COMPLETED, matches), limit);

async function serve(loadInstances, request, respond) {
  try {
    const instances = await loadInstances(request.limit);
    setStatus('OK');
    respond.data({ instances });
  } catch (e) {
    const error = asError(e);
    // A source error doesn't reliably reach the subscriber, so tasks/status carries the reason.
    setStatus(error.code);
    respond.error(error.code === 'AUTH' ? 'AUTH_REQUIRED' : 'PLUGIN_UNAVAILABLE', error.message);
  }
}

function serveStatus(respond) {
  const status = readStatus();
  respond.data({
    instances: status ? [{
      instanceId: 'status',
      properties: { state: { longText: { text: status.code } }, time: { numericValue: { value: status.time } } },
    }] : [],
  });
}

Pebble.registerSourceHandler((request, respond) => {
  if (request.category === 'tasks' && request.item === 'list') return serve(listInstances, request, respond);
  if (request.category === 'tasks' && request.item === 'task') return serve(openInstances, request, respond);
  if (request.category === 'tasks' && request.item === 'completed') return serve(completedInstances, request, respond);
  if (request.category === 'tasks' && request.item === 'status') return serveStatus(respond);
  return respond.error('PLUGIN_UNAVAILABLE');
});

function selectList({ listId }, respond) {
  if (!isListId(listId) && !isSmartList(listId, readSettings())) return respond.error('INVALID_ARGS', 'listId');
  localStorage.setItem(SELECTED, listId);
  return respond.ok({ refreshed: TASK_SOURCES });
}

async function setTaskDone({ uid, done, listId = localStorage.getItem(SELECTED) }, respond) {
  if (!isListId(listId)) return respond.error('INVALID_ARGS', 'listId');
  if (typeof uid !== 'string' || !uid) return respond.error('INVALID_ARGS', 'uid');
  if (typeof done !== 'boolean') return respond.error('INVALID_ARGS', 'done');
  // A pin's action comes here too: then the watch shows the text
  return save(respond, async (client) => {
    await client.changeTask(listId, uid, (ical) => setDone(ical, done, new Date()));
    if (done) pins.remove(listId, uid);
  }, TASK_SOURCES, done ? { text: textOf('completed') } : {});
}

async function setTaskMark({ uid, mark, on, listId = localStorage.getItem(SELECTED) }, respond) {
  if (!isListId(listId)) return respond.error('INVALID_ARGS', 'listId');
  if (typeof uid !== 'string' || !uid) return respond.error('INVALID_ARGS', 'uid');
  if (!Object.keys(MARKS).includes(mark)) return respond.error('INVALID_ARGS', 'mark');
  if (typeof on !== 'boolean') return respond.error('INVALID_ARGS', 'on');
  return save(respond, (client) => client.changeTask(listId, uid, (ical) => setMark(ical, mark, on, new Date())));
}

// Updates the pins of one list, the one it has been longest for. A single list each time, because
// everything else the user does has to wait for it. resend: send all pins again, those of the other lists
// when it is their turn.
async function updateTimeline({ resend }, respond) {
  if (resend === true && readSettings().timeline) pins.resend();
  const listId = readSettings().timeline ? pins.nextList() : null;
  if (!listId) return respond.ok();
  return save(respond, async (client) => {
    await updatePins([{ list: { id: listId }, tasks: await loadTasks(client, listId) }]);
  }, []);
}

// Invoking it again with the same uid doesn't add the task twice.
async function addTask({ title, uid, parentUid = null, category = null, listId = localStorage.getItem(SELECTED) }, respond) {
  if (!isListId(listId)) return respond.error('INVALID_ARGS', 'listId');
  if (typeof title !== 'string' || !title.trim()) return respond.error('INVALID_ARGS', 'title');
  if (parentUid !== null && (typeof parentUid !== 'string' || !parentUid)) return respond.error('INVALID_ARGS', 'parentUid');
  if (category !== null && (typeof category !== 'string' || !category.trim())) return respond.error('INVALID_ARGS', 'category');
  if (uid === undefined) uid = Date.now() + '-' + Math.random().toString(16).slice(2, 10) + '@caldav-tasks';
  if (typeof uid !== 'string' || !/^[\w.@-]{1,100}$/.test(uid)) return respond.error('INVALID_ARGS', 'uid');
  return save(respond, async (client) => {
    // Without an order a task comes after all others: subtasks always, root tasks if the user wants that
    const order = parentUid || readSettings().newTasks === 'bottom' ? null
      : orderOnTop((await client.loadRawTasks(listId)).map((task) => parseTask(task.ical)).filter(Boolean));
    await client.createTask(listId, uid, newTask({ uid, title: title.trim(), parentUid, order, category: category && category.trim() }, new Date()));
  });
}

async function save(respond, work, refreshed = TASK_SOURCES, result = {}) {
  try {
    const account = await loadAccount();
    if (!account) throw new CalDavError('NOT_CONFIGURED');
    await work(clientFor(account));
    return respond.ok(Object.assign({ refreshed }, result));
  } catch (e) {
    // The message is the code alone, for the caller to act on
    const { code } = asError(e);
    return respond.error(code === 'AUTH' ? 'AUTH_REQUIRED' : 'UNKNOWN', code);
  }
}

Pebble.registerActionHandler((request, respond) => {
  const args = request.args || {};
  if (request.action === 'select_list') return selectList(args, respond);
  if (request.action === 'set_done') return setTaskDone(args, respond);
  if (request.action === 'set_mark') return setTaskMark(args, respond);
  if (request.action === 'add_task') return addTask(args, respond);
  if (request.action === 'update_timeline') return updateTimeline(args, respond);
  return respond.error('INVALID_REQUEST');
});

// Checks step by step what the phone allows. Only reads, changes nothing on the server.
async function testConnection(account) {
  const steps = [];
  const step = async (id, work) => {
    try {
      steps.push(Object.assign({ id, ok: true }, await work()));
      return true;
    } catch (e) {
      const { code, detail } = asError(e);
      steps.push({ id, ok: false, code, detail });
      return false;
    }
  };

  const client = clientFor(account);
  let lists = [];
  // If GET works but PROPFIND doesn't, the method is the problem, not the server.
  await step('GET', async () => {
    try {
      return { detail: 'HTTP ' + (await client.request('GET', account.url)).status };
    } catch (e) {
      // A refusal is an answer too: the server is reachable.
      if (['AUTH', 'SERVER', 'FOREIGN_REDIRECT'].includes(e.code)) return { detail: e.detail };
      throw e;
    }
  });
  const found = await step('PROPFIND', async () => {
    lists = await loadLists(account);
    return { count: lists.length };
  });
  if (found && lists.length) {
    await step('REPORT', async () => {
      // Up to the first list with tasks, so that reading their contents is checked as well.
      for (const list of lists.slice(0, 5)) {
        const tasks = await client.loadRawTasks(list.id);
        if (tasks.length) return { count: tasks.length, list: list.name };
      }
      return { count: 0 };
    });
  }
  return { steps, lists };
}

async function saveSettings(message) {
  const old = await loadAccount();
  const url = checkAddress(message.url, message.allowHttp);
  const user = String(message.user || '').trim();
  if (!user) throw new CalDavError('MISSING_USER');
  let password = String(message.password || '');
  if (!password) {
    // Reuse the stored password only for the same user on the same server.
    if (!old || old.user !== user || originOf(old.url) !== originOf(url)) {
      throw new CalDavError('MISSING_PASSWORD');
    }
    password = old.password;
  }
  const account = { url, user, password };
  if (old && old.url === url && old.user === user && old.home) account.home = old.home;
  await saveAccount(account);
  if (old && (old.url !== url || old.user !== user)) pins.clear(); // they were of another account
}

// The permission still needed to reach the server, by what the settings page calls it. null if there is none, or if
// it can't be told.
async function missingPermission(account) {
  if (!account) return null;
  const isGranted = async (permission) => {
    try {
      return await Pebble.permissions.query(permission) === 'granted';
    } catch (e) {
      return true;
    }
  };
  if (!isLocalAddress(account.url) && !await isGranted('Internet/' + hostOf(account.url))) return 'INTERNET';
  // A public name may stand for a server at home as well
  return await isGranted('LocalNetwork') ? null : 'LOCAL_NETWORK';
}

// Tests the account that is saved, and updates what depends on it.
async function testAccount() {
  const result = await testConnection(await loadAccount());
  if (readSettings().timeline && result.lists.length) result.timeline = await updateAllPins();
  Pebble.refreshSources(['tasks/list', ...TASK_SOURCES]);
  return Object.assign(viewOf(await loadAccount()), result);
}

async function saveChoices(changes) {
  const settings = changeSettings(changes);
  if (!settings.timeline) pins.clear();
  else if (['timeline', 'reminders', 'hiddenLists'].some((key) => key in changes)) return { settings, timeline: await updateAllPins() };
  return { settings };
}

function viewOf(account) {
  // The password never leaves secure storage; the page only learns that there is one.
  return Object.assign({ hasKeyboard: hasKeyboard() }, account
    ? { url: account.url, user: account.user, configured: true }
    : { url: '', user: '', configured: false });
}

async function handleSettings(message) {
  switch (message && message.type) {
    case 'load':
      return Object.assign(viewOf(await loadAccount()), { settings: readSettings() });
    case 'lists':
      return { lists: await withAccount(loadLists) };
    case 'categories':
      return { categories: await categoryNames() };
    case 'settings':
      return saveChoices(message.settings || {});
    case 'save':
      await saveSettings(message);
      return testAccount();
    case 'test':
      if (!await loadAccount()) throw new CalDavError('NOT_CONFIGURED');
      return testAccount();
    case 'permission':
      return { missing: await missingPermission(await loadAccount()) };
    case 'signOut':
      await Pebble.secureStorage.removeItem(ACCOUNT);
      localStorage.removeItem(SELECTED);
      pins.clear();
      changeSettings({ startList: '', hiddenLists: [], hiddenCategories: [] }); // they were of this account
      Pebble.refreshSources(['tasks/list', ...TASK_SOURCES]);
      return Object.assign(viewOf(null), { settings: readSettings() });
    default:
      throw new CalDavError('UNKNOWN', 'unknown message');
  }
}

Pebble.registerConfigHandler((message, respond) => {
  handleSettings(message).then(respond, (e) => {
    const { code, detail } = asError(e);
    respond({ code, detail });
  });
});
