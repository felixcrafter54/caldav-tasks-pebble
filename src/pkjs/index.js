// Goes between this pbw's own plugin and the watch. Knows nothing about CalDAV.
var Sender = require('./sender');
var truncate = require('./text').truncate;

var PLUGIN = '8941bea8-f086-4eae-b077-5329813e4ef1'; // this pbw's UUID
var MAX_LISTS = 50;
var MAX_NAME = 63; // bytes, matches NAME_BYTES in src/c/main.c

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
  READ_PERMISSION: 7,
};

var sender = new Sender(function (message, onSuccess, onFailure) {
  Pebble.sendAppMessage(message, onSuccess, onFailure);
});
var listSubscription = null;
var statusSubscription = null;
var listsShown = false;
var listsReceivedAt = 0;

function sendLists(instances) {
  var lists = instances.slice(0, MAX_LISTS);
  var messages = [{ COUNT: lists.length }];
  lists.forEach(function (instance, i) {
    var name = instance.properties.name || {};
    messages.push({ INDEX: i, NAME: truncate((name.longText || name.shortText || {}).text || '?', MAX_NAME) });
  });
  messages.push({ DONE: 1 });
  sender.send(messages);
  listsShown = true;
}

function sendError(code) {
  sender.send([{ ERROR: ERRORS[code] || ERRORS.UNKNOWN }]);
  listsShown = false;
}

// The plugin reports errors through tasks/status: a tasks/list subscription stays silent on them.
function onStatus(instance) {
  var state = instance && instance.properties.state;
  var code = state ? state.longText.text : 'OK';
  if (code === 'OK') return;
  // An error from before the lists arrived is out of date.
  if (instance.properties.time && instance.properties.time.numericValue.value <= listsReceivedAt) return;
  // A short outage shouldn't push away lists that are already on screen.
  if (listsShown && (code === 'UNREACHABLE' || code === 'SERVER')) return;
  sendError(code);
}

function onSubscriptionError(error) {
  console.log('Subscription: ' + error.code);
  if (error.code === 'PERMISSION_DENIED') sendError('READ_PERMISSION');
  else if (!listsShown) sendError('UNKNOWN');
}

function subscribe(item, onData) {
  return Pebble.subscribeToSource({
    category: 'tasks', item: item, plugin: PLUGIN, limit: MAX_LISTS, onData: onData, onError: onSubscriptionError,
  });
}

function load() {
  if (listSubscription) listSubscription.unsubscribe();
  if (statusSubscription) statusSubscription.unsubscribe();
  listSubscription = subscribe('list', function (data) {
    listsReceivedAt = Date.now();
    sendLists(data.instances);
  });
  statusSubscription = subscribe('status', function (data) { onStatus(data.instances[0]); });
}

Pebble.addEventListener('ready', load);

Pebble.addEventListener('appmessage', function (event) {
  if (event.payload.RELOAD) {
    listsShown = false;
    load();
  }
});
