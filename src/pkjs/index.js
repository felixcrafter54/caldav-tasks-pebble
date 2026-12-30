// Goes between this pbw's own plugin and the watch. Knows nothing about CalDAV.
var Sender = require('./sender');
var items = require('./items');
var shorten = require('./text').shorten;
var themeMessage = require('./theme');
var Tasks = require('./tasks');
var settings = require('./settings');
var groups = require('./groups');
var sync = require('./sync');

var PLUGIN = '8941bea8-f086-4eae-b077-5329813e4ef1'; // this pbw's UUID
var WATCH_STATE = '00000000-0000-0000-0001-000000000007'; // the phone app's own plugin
var LANGUAGE = 'language'; // localStorage: the watch's language, for src/plugin/texts.js and settings.js
var PLATFORM = 'platform'; // localStorage: such as emery, for src/plugin/settings.js
var LIST_IDS = 'listIds'; // localStorage: ids of the lists the watch has
var GROUP_IDS = 'groupIds'; // localStorage: ids of the categories the watch has, see groups.js
var CATEGORIES = 'categories'; // localStorage: id of a list -> names of the categories its open tasks had last
var TASK_IDS = 'taskIds'; // localStorage, with the view added: { listId, ids, listIds } of the tasks the watch has
var MAX_LISTS = 50;
var MAX_TASKS = 200; // matches MAX_ITEMS in src/c/items.h
var MAX_DELIVERED = 200; // the most tasks the plugin delivers; matches MAX_TASKS in src/plugin/index.js
var MAX_TASKS_SMALL = 80; // for watches with 64 KB: three such lists have to fit at once
var MAX_COMPLETED = 50; // root tasks; matches MAX_COMPLETED in src/plugin/index.js
var SAVE_WAIT_MS = 5000;
var FRESH_MS = 10000; // how long the tasks of a list are good for its categories too, without loading them again
var MAX_DATA = 1000; // bytes, has to fit INBOX_BYTES in src/c/phone.c

// Matches View in src/c/phone.h
var LISTS = 0;
var TASKS = 1;
var COMPLETED = 2;
var GROUPS = 3; // the categories of a list

// Matches ErrorCode in src/c/strings.h; the watch has the texts.
var ERRORS = {
  UNKNOWN: 0,
  NOT_CONFIGURED: 1,
  AUTH: 2,
  PERMISSION: 3,
  UNREACHABLE: 4,
  NOT_CALDAV: 5,
  FOREIGN_REDIRECT: 5,
  SERVER: 6,
  TASK_PERMISSION: 7,
  GONE: 8,
  FORBIDDEN: 9,
  CONFLICT: 10,
};

// What the watch can change about a task, by number. Matches TaskField in src/c/items.h.
var FIELDS = ['done', 'favorite', 'myDay'];

var sender = new Sender(function (message, onSuccess, onFailure) {
  Pebble.sendAppMessage(message, function () {
    maybeHidden = false;
    onSuccess();
  }, onFailure);
});
var listSubscription = null;
var statusSubscription = null;
var taskSubscription = null;
var view = LISTS; // what the user is waiting for, or looking at
var openListId = null; // or the id of a category, see groups.js
var loaded = null; // { listId, completed, instances, time } from the plugin, for the subscription there is
var tasks = {}; // by view
tasks[TASKS] = new Tasks(false);
tasks[COMPLETED] = new Tasks(true);
var wantedText = null; // { listKey, taskKey } whose full name the watch waits for
var opening = 0; // counts the lists opened, to ignore answers for an earlier one
var saving = Promise.resolve(); // changes are saved one after the other
var updatingTimeline = false;
var resendPins = false; // whether the phone may have deleted the pins, since the app may be newly installed
var maybeHidden = false; // whether the watch may have started the app only for the timeline
var allLists = null; // as items, the hidden ones too; null if they aren't loaded
var watchSettings = null; // instances of watch/text_setting; null until they are known
var currentSince = 0; // errors from before this time are out of date

function sendItems(target, listKey, list, more) {
  var messages = [{ COUNT: list.length, VIEW: target, LIST: listKey }];
  items.packAll(list, MAX_DATA).forEach(function (chunk) {
    messages.push({ INDEX: chunk.index, DATA: chunk.data });
  });
  messages.push({ DONE: 1, MORE: more ? 1 : 0 });
  sender.send('items' + target, messages);
}

function sendError(code) {
  sender.send('items' + view, [{
    ERROR: ERRORS[code] || ERRORS.UNKNOWN, VIEW: view, LIST: openListId ? items.keyOf(openListId) : 0,
  }]);
}

function onLists(instances) {
  if (view === LISTS) currentSince = Date.now();
  var ids = instances.map(function (i) { return i.instanceId; });
  var before = localStorage.getItem(LIST_IDS);
  localStorage.setItem(LIST_IDS, JSON.stringify(ids));
  // The list to open at the start may be another one now
  if (settings.dropLostStartList(ids) || before !== JSON.stringify(ids)) sendSettings();
  allLists = items.fromLists(instances.slice(0, MAX_LISTS));
  sendLists();
  updateTimeline();
}

function sendLists() {
  if (!allLists) return;
  var chosen = settings.read();
  var smart = allLists.length ? items.fromSmartLists(settings.smartLists(chosen)) : [];
  sendItems(LISTS, 0, smart.concat(settings.withoutHidden(allLists, chosen)), false);
}

// Has the plugin bring the pins in the timeline up to date, list by list: it does one thing at a
// time, so what the user does on the watch meanwhile gets its turn in between.
function updateTimeline() {
  var chosen = settings.read();
  if (updatingTimeline || chosen.timeline !== true) return;
  var left = settings.withoutHidden(allLists, chosen).length;
  updatingTimeline = true;
  function next(result) {
    if (!result.ok || left-- <= 0) {
      updatingTimeline = false;
      if (result.ok && resendPins && allLists) updateTimeline(); // learned meanwhile
      return;
    }
    var args = resendPins ? { resend: true } : {};
    resendPins = false;
    Pebble.invokeAction({ plugin: PLUGIN, action: 'update_timeline', args: args }).then(next, function () { next({ ok: false }); });
  }
  next({ ok: true });
}

// Goes back to the app that was open before a hidden start. The watch gives an app three seconds to end then,
// and ours can't notice the request, so it has to come shortly before it ends by itself. Any later, and
// the previous app would be ours. Needs a permission; without it, the watch goes back where it was.
function goBackLater() {
  var started = Date.now();
  setTimeout(function () {
    if (!maybeHidden || Date.now() - started > sync.RETURN_LATEST_MS) return;
    maybeHidden = false;
    Pebble.invokeAction({ plugin: WATCH_STATE, action: 'launch_previous_app', args: {} }).catch(function () {});
  }, sync.RETURN_MS);
}

function sendSettings() {
  sender.send('settings', [settings.message(settings.read(), JSON.parse(localStorage.getItem(LIST_IDS) || '[]'))]);
}

// How many tasks to have the plugin deliver. All it can if some are left out here.
function taskLimit() {
  return settings.read().groupByCategory === true ? MAX_DELIVERED : MAX_TASKS;
}

function isFull(instances) {
  var roots = instances.filter(function (i) { return !i.properties.parentId.longText.text; });
  return instances.length >= taskLimit() || (view === COMPLETED && roots.length >= MAX_COMPLETED);
}

function onTasks(listId, instances) {
  // Another app may have selected another list in the meantime
  if (instances.length && items.selectionOf(instances[0]) !== listId) return;
  currentSince = Date.now();
  loaded = { listId: listId, completed: view === COMPLETED, instances: instances, time: Date.now() };
  showLoaded();
}

function readCategories() {
  return JSON.parse(localStorage.getItem(CATEGORIES) || '{}');
}

// Keeps the names for when all tasks with a category are done: the list still is one with categories then
function keepCategories(listId, delivered) {
  var names = groups.names(delivered);
  if (!names.length) return;
  var known = readCategories();
  known[listId] = names;
  localStorage.setItem(CATEGORIES, JSON.stringify(known));
}

// The categories hidden in this list. A list that has none at all shows its tasks in any case, and a smart list
// has the tasks of all categories.
function hiddenIn(listId) {
  if (listId[0] !== '/') return [];
  var hidden = settings.hiddenCategories(settings.read());
  return readCategories()[listId] ? hidden : hidden.filter(Boolean);
}

// Sends the watch what it has open of the tasks that are loaded.
function showLoaded() {
  var instances = loaded.instances;
  var delivered = items.fromTasks(instances);
  if (!loaded.completed && loaded.listId[0] === '/') keepCategories(loaded.listId, delivered);
  var hidden = hiddenIn(loaded.listId);
  if (view === GROUPS) {
    tasks[TASKS].open(); // without those completed on the watch
    tasks[TASKS].update(delivered, Date.now());
    var rows = groups.rows(tasks[TASKS].shown, loaded.listId, hidden).slice(0, MAX_TASKS);
    localStorage.setItem(GROUP_IDS, JSON.stringify(rows.map(function (row) { return row.id; })));
    sendItems(GROUPS, items.keyOf(openListId), rows, false);
    return;
  }
  var shown = tasks[view].update(groups.filter(delivered, openListId, hidden), Date.now());
  sendWantedText();
  if (!shown) return;
  var full = isFull(instances) || shown.length > MAX_TASKS;
  shown = shown.slice(0, MAX_TASKS);
  localStorage.setItem(TASK_IDS + view, JSON.stringify({
    listId: openListId,
    ids: shown.map(function (t) { return t.id; }),
    listIds: shown.map(function (t) { return t.listId; }), // they differ in a smart list
  }));
  sendItems(view, items.keyOf(openListId), items.withIndexes(shown), full);
}

// Sends the full name of the task the watch asked for, once its list is loaded.
function sendWantedText() {
  if (!wantedText || !openListId || view === GROUPS || items.keyOf(openListId) !== wantedText.listKey) return;
  var task = (tasks[view].shown || []).filter(function (t) { return items.keyOf(t.id) === wantedText.taskKey; })[0];
  if (!task) return;
  sender.send('text', [{ TASK: wantedText.taskKey, TEXT: shorten(task.name, MAX_DATA) }]);
  wantedText = null;
}

// The plugin reports errors through tasks/status: the other subscriptions stay silent on them.
function onStatus(instance) {
  if (!instance || !instance.properties.state || !instance.properties.time) return;
  var code = instance.properties.state.longText.text;
  if (code === 'OK' || instance.properties.time.numericValue.value < currentSince) return;
  loaded = null;
  if (code === 'NOT_CONFIGURED') { // these were of the account
    localStorage.setItem(LIST_IDS, '[]');
    localStorage.setItem(CATEGORIES, '{}');
  }
  allLists = null; // a changed setting must not bring them back in place of the error
  sendError(code);
}

function onSubscriptionError(error) {
  console.log('Subscription: ' + error.code);
  sendError(error.code === 'PERMISSION_DENIED' ? 'TASK_PERMISSION' : 'UNKNOWN');
}

function subscribe(item, limit, onInstances) {
  return Pebble.subscribeToSource({
    category: 'tasks',
    item: item,
    plugin: PLUGIN,
    limit: limit,
    onData: function (data) { onInstances(data.instances); },
    onError: onSubscriptionError,
  });
}

function closeList() {
  if (taskSubscription) taskSubscription.unsubscribe();
  taskSubscription = null;
  openListId = null;
  loaded = null;
  opening++;
}

function loadLists() {
  view = LISTS;
  closeList();
  currentSince = Date.now();
  if (listSubscription) listSubscription.unsubscribe();
  if (statusSubscription) statusSubscription.unsubscribe();
  listSubscription = subscribe('list', MAX_LISTS, onLists);
  statusSubscription = subscribe('status', 1, function (instances) { onStatus(instances[0]); });
}

function subscribeToTasks(listId) {
  if (taskSubscription) taskSubscription.unsubscribe();
  taskSubscription = subscribe(view === COMPLETED ? 'completed' : 'task', taskLimit(), function (instances) { onTasks(listId, instances); });
}

// Resolves once the changes made so far are saved, or after a while: what is read then has them.
function whenSaved() {
  return Promise.race([saving, new Promise(function (resolve) { setTimeout(resolve, SAVE_WAIT_MS); })]);
}

// key: of a list or a category. target: TASKS, COMPLETED or, for a list, GROUPS
function openList(key, target) {
  var id = findList(key);
  var listId = id && groups.listOf(id);
  // From the categories to the tasks and back, there is something to show at once
  var known = settings.read().groupByCategory === true && loaded && loaded.listId === listId && loaded.completed === (target === COMPLETED) ? loaded : null;
  view = target;
  if (target !== GROUPS) tasks[target].open();
  if (known && Date.now() - known.time < FRESH_MS) {
    openListId = id;
    showLoaded();
    return;
  }
  closeList();
  currentSince = Date.now();
  if (!id) {
    sender.send('items' + target, [{ ERROR: ERRORS.UNKNOWN, VIEW: target, LIST: key }]);
    return;
  }
  openListId = id;
  if (known) {
    loaded = known;
    showLoaded();
  }
  var current = opening;
  whenSaved().then(function () {
    return Pebble.invokeAction({ plugin: PLUGIN, action: 'select_list', args: { listId: listId } });
  }).then(function (result) {
    if (opening !== current) return; // left it, or opened it again, meanwhile
    if (result.ok) {
      subscribeToTasks(listId);
    } else {
      onSubscriptionError(result);
    }
  });
}

// Which of our errors a failed action stands for. The plugin puts its own code in the message.
function errorOf(result) {
  if (ERRORS[result.message] !== undefined) return result.message;
  return { PERMISSION_DENIED: 'TASK_PERMISSION', TIMEOUT: 'UNREACHABLE' }[result.code] || 'UNKNOWN';
}

// Saves a change from the watch and answers whether it worked.
function changeTask(listKey, taskKey, fieldNumber, value) {
  var field = FIELDS[fieldNumber];
  var known = findTask(listKey, taskKey);

  function answer(error) {
    var message = { TASK: taskKey, LIST: listKey, FIELD: fieldNumber, VALUE: value ? 1 : 0 };
    if (error) message.ERROR = ERRORS[error];
    sender.send('change' + fieldNumber + ' ' + taskKey, [message]);
  }
  if (!known) {
    answer('GONE');
    return;
  }

  var uid = known.uid;
  tasks[TASKS].change(uid, field, value);
  tasks[COMPLETED].change(uid, field, value);
  var saved = field === 'done' ? save('set_done', { uid: uid, done: value, listId: known.listId })
    : save('set_mark', { uid: uid, mark: field, on: value, listId: known.listId });
  saved.then(function (result) {
    tasks[TASKS].settle(uid, field, value, result.ok, Date.now());
    tasks[COMPLETED].settle(uid, field, value, result.ok, Date.now());
    answer(result.ok ? null : errorOf(result));
    // Whatever went wrong, show what is really on the server
    if (!result.ok && openListId === known.openIn && taskSubscription) subscribeToTasks(groups.listOf(openListId));
  });
}

// Adds a task the user dictated and answers whether it worked. The watch may send it again if an
// answer got lost, so its UID follows from what the watch sends.
function addTask(payload) {
  var listKey = payload.LIST | 0;
  var listId = findList(listKey);
  var parent = payload.PARENT === undefined ? null : findTask(listKey, payload.PARENT | 0);
  var uid = payload.TIME + '-' + (payload.REQUEST >>> 0).toString(16) + '@caldav-tasks';

  function answer(error) {
    var message = { REQUEST: payload.REQUEST, TASK: items.keyOf(uid) };
    if (error) message.ERROR = ERRORS[error];
    sender.send('added', [message]);
  }
  var category = listId && groups.categoryOf(listId);
  listId = parent ? parent.listId : listId && groups.listOf(listId);
  // A smart list only takes subtasks, which go where their parent is
  if (!listId || listId[0] !== '/' || (payload.PARENT !== undefined && !parent)) {
    answer('GONE');
    return;
  }
  if (!parent && category === null) category = groups.only(readCategories()[listId] || [], hiddenIn(listId));
  // The watch cuts off long texts, possibly in the middle of a character
  var args = { title: payload.ADD_TASK.replace(/\ufffd+$/, ''), uid: uid, listId: listId };
  if (parent) args.parentUid = parent.uid;
  else if (category) args.category = category; // else it wouldn't show up where it was added
  save('add_task', args).then(function (result) { answer(result.ok ? null : errorOf(result)); });
}

function findList(key) {
  var chosen = settings.read();
  // The start list may be one the watch was never sent
  return JSON.parse(localStorage.getItem(LIST_IDS) || '[]').concat(settings.smartLists(chosen), chosen.startList || [],
    JSON.parse(localStorage.getItem(GROUP_IDS) || '[]'), openListId || []).filter(function (id) {
    return items.keyOf(id) === key;
  })[0];
}

// A task the watch has, by its key: { listId, uid, openIn }, null if there is none. openIn is the list,
// category or smart list it is shown in, listId the list it belongs to.
function findTask(listKey, taskKey) {
  var found = null;
  [TASKS, COMPLETED].forEach(function (target) {
    var known = JSON.parse(localStorage.getItem(TASK_IDS + target) || 'null');
    if (found || !known || items.keyOf(known.listId) !== listKey) return;
    known.ids.forEach(function (id, i) {
      if (found || items.keyOf(id) !== taskKey) return;
      // An earlier version didn't store listIds
      found = { listId: (known.listIds && known.listIds[i]) || groups.listOf(known.listId), uid: id, openIn: known.listId };
    });
  });
  return found;
}

// Invokes an action of the plugin after all earlier ones. Always resolves, to { ok, code, message }.
function save(action, args) {
  saving = saving.then(function () {
    return Pebble.invokeAction({ plugin: PLUGIN, action: action, args: args });
  }).catch(function () {
    return { ok: false, code: 'UNKNOWN' };
  });
  return saving;
}

function followTheme() {
  Pebble.subscribeToSource({
    category: 'watch',
    item: 'text_setting',
    onData: function (data) {
      watchSettings = data.instances;
      sendTheme();
    },
    onError: function (error) {
      console.log('Theme: ' + error.code);
      if (watchSettings) return;
      // Without the permission: the default colors, light or dark as the user chose
      watchSettings = [];
      if (error.code === 'PERMISSION_DENIED' || (settings.read().theme || 'watch') !== 'watch') sendTheme();
    },
  });
}

function sendTheme() {
  if (watchSettings) sender.send('theme', [themeMessage(watchSettings, settings.read().theme)]);
}

Pebble.addEventListener('ready', function () {
  var watch = Pebble.getActiveWatchInfo && Pebble.getActiveWatchInfo();
  if (watch && watch.platform === 'flint') MAX_TASKS = MAX_TASKS_SMALL;
  if (watch && watch.language) localStorage.setItem(LANGUAGE, watch.language);
  if (watch && watch.platform) localStorage.setItem(PLATFORM, watch.platform);
  var chosen = settings.read();
  maybeHidden = sync.isTime(Date.now(), settings.syncMinutes(chosen), settings.syncAt(chosen));
  if (maybeHidden) goBackLater();
  sender.send('ready', [{ READY: 1 }]);
  sendSettings();
  followTheme();
  loadLists();
});

Pebble.addEventListener('appmessage', function (event) {
  var payload = event.payload;
  maybeHidden = false;
  if (payload.FROM_PHONE) {
    resendPins = true;
    if (allLists) updateTimeline();
  } else if (payload.GET_TEXT !== undefined) {
    wantedText = { listKey: payload.LIST | 0, taskKey: payload.GET_TEXT | 0 };
    sendWantedText();
  } else if (payload.ADD_TASK !== undefined) addTask(payload);
  else if (payload.TASK !== undefined) changeTask(payload.LIST | 0, payload.TASK | 0, payload.FIELD | 0, !!payload.VALUE);
  else if (payload.OPEN_LIST !== undefined) openList(payload.OPEN_LIST | 0, payload.VIEW === COMPLETED || payload.VIEW === GROUPS ? payload.VIEW : TASKS);
  else if (payload.RELOAD) loadLists();
});

// The settings page has changed the settings, which the plugin has stored by now.
Pebble.addEventListener('configmessage', function (event) {
  sendSettings();
  sendTheme();
  sendLists();
  if (loaded && view !== LISTS) showLoaded(); // without the categories hidden now
  event.respond({ ok: true });
});
