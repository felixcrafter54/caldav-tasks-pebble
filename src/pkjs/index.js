// Goes between this pbw's own plugin and the watch. Knows nothing about CalDAV.
var Sender = require('./sender');
var items = require('./items');
var themeMessage = require('./theme');
var Tasks = require('./tasks');

var PLUGIN = '8941bea8-f086-4eae-b077-5329813e4ef1'; // this pbw's UUID
var LIST_IDS = 'listIds'; // localStorage: ids of the lists the watch has
var TASK_IDS = 'taskIds'; // localStorage: { listId, ids } of the tasks the watch has
var MAX_LISTS = 50;
var MAX_TASKS = 200; // matches MAX_ITEMS in src/c/items.h
var MAX_DATA = 1000; // bytes, has to fit INBOX_BYTES in src/c/phone.c

// Matches View in src/c/phone.h
var LISTS = 0;
var TASKS = 1;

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

var sender = new Sender(function (message, onSuccess, onFailure) {
  Pebble.sendAppMessage(message, onSuccess, onFailure);
});
var listSubscription = null;
var statusSubscription = null;
var taskSubscription = null;
var view = LISTS; // what the user is waiting for, or looking at
var openListId = null;
var tasks = new Tasks();
var saving = Promise.resolve(); // changes are saved one after the other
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
  localStorage.setItem(LIST_IDS, JSON.stringify(instances.map(function (i) { return i.instanceId; })));
  sendItems(LISTS, 0, items.fromLists(instances.slice(0, MAX_LISTS)), false);
}

function onTasks(listId, instances) {
  // Another app may have selected another list in the meantime
  if (instances.length && instances[0].properties.listId.longText.text !== listId) return;
  currentSince = Date.now();
  var shown = tasks.update(items.fromTasks(instances), Date.now());
  if (!shown) return;
  shown = shown.slice(0, MAX_TASKS);
  localStorage.setItem(TASK_IDS, JSON.stringify({ listId: listId, ids: shown.map(function (t) { return t.id; }) }));
  sendItems(TASKS, items.keyOf(listId), items.withIndexes(shown), instances.length >= MAX_TASKS);
}

// The plugin reports errors through tasks/status: the other subscriptions stay silent on them.
function onStatus(instance) {
  if (!instance || !instance.properties.state || !instance.properties.time) return;
  var code = instance.properties.state.longText.text;
  if (code === 'OK' || instance.properties.time.numericValue.value < currentSince) return;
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
  taskSubscription = subscribe('task', MAX_TASKS, function (instances) { onTasks(listId, instances); });
}

function openList(key) {
  view = TASKS;
  closeList();
  tasks.open();
  currentSince = Date.now();
  var listId = JSON.parse(localStorage.getItem(LIST_IDS) || '[]').filter(function (id) {
    return items.keyOf(id) === key;
  })[0];
  if (!listId) {
    sender.send('items' + TASKS, [{ ERROR: ERRORS.UNKNOWN, VIEW: TASKS, LIST: key }]);
    return;
  }
  openListId = listId;
  Pebble.invokeAction({ plugin: PLUGIN, action: 'select_list', args: { listId: listId } }).then(function (result) {
    if (openListId !== listId || taskSubscription) return; // left it, or opened it again, meanwhile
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
function setDone(listKey, taskKey, done) {
  var known = JSON.parse(localStorage.getItem(TASK_IDS) || '{"ids":[]}');
  var listId = known.listId;
  var uid = known.ids.filter(function (id) { return items.keyOf(id) === taskKey; })[0];

  function answer(error) {
    var message = { TASK: taskKey, LIST: listKey, SET_DONE: done ? 1 : 0 };
    if (error) message.ERROR = ERRORS[error];
    sender.send('change' + taskKey, [message]);
  }
  if (!uid || items.keyOf(listId) !== listKey) {
    answer('GONE');
    return;
  }

  tasks.change(uid, done);
  saving = saving.then(function () {
    return Pebble.invokeAction({ plugin: PLUGIN, action: 'set_done', args: { uid: uid, done: done, listId: listId } });
  }).catch(function () {
    return { ok: false, code: 'UNKNOWN' };
  }).then(function (result) {
    tasks.settle(uid, done, result.ok, Date.now());
    answer(result.ok ? null : errorOf(result));
    // Whatever went wrong, show what is really on the server
    if (!result.ok && openListId === listId && taskSubscription) subscribeToTasks(listId);
  });
}

function followTheme() {
  Pebble.subscribeToSource({
    category: 'watch',
    item: 'text_setting',
    onData: function (data) { sender.send('theme', [themeMessage(data.instances)]); },
    // Without the permission the watch keeps its default colors
    onError: function (error) { console.log('Theme: ' + error.code); },
  });
}

Pebble.addEventListener('ready', function () {
  sender.send('ready', [{ READY: 1 }]);
  followTheme();
  loadLists();
});

Pebble.addEventListener('appmessage', function (event) {
  var payload = event.payload;
  if (payload.TASK !== undefined) setDone(payload.LIST | 0, payload.TASK | 0, !!payload.SET_DONE);
  else if (payload.OPEN_LIST !== undefined) openList(payload.OPEN_LIST | 0);
  else if (payload.RELOAD) loadLists();
});
