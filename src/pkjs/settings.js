// The user's settings, as src/plugin/settings.js keeps them in localStorage, and what the watch
// needs to know of them.
var keyOf = require('./items').keyOf;

var SETTINGS = 'settings';
var VIBRATIONS = { all: 0, errors: 1, off: 2 }; // matches Vibration in src/c/settings.h
// What "New task" does with the keyboard on; matches KeyboardUse in src/c/settings.h, 0 is off
var KEYBOARD_USES = { voice: 1, keyboard: 2, ask: 3 };
// Lists across all others, off by default: id -> setting. Matches src/plugin/settings.js; the watch
// knows them by the keys in src/c/phone.h and has their names.
var SMART_LISTS = { 'my-day': 'myDay', favorites: 'favorites' };
var SMART_FLAGS = { 'my-day': 1, favorites: 2 }; // match SMART_* in src/c/settings.h
var SYNC_MINUTE = 37; // unless the user chose another. Matches src/plugin/settings.js.
var NO_LIST = 0; // matches NO_LIST in src/c/settings.h

function read() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS)) || {};
  } catch (e) {
    return {};
  }
}

// How many minutes the watch leaves between two updates of the timeline, 0 for none
function syncMinutes(settings) {
  if (settings.timeline !== true || settings.syncEvery === 'off') return 0;
  return Number(settings.syncEvery) || 60;
}

// The minute of the hour in which the watch updates the timeline, in UTC: the watch and sync.js count from
// there, and some time zones are half an hour off
function syncAt(settings, offset) {
  var minute = typeof settings.syncMinute === 'number' ? settings.syncMinute : SYNC_MINUTE;
  if (offset === undefined) offset = new Date().getTimezoneOffset();
  return (((minute + offset) % 60) + 60) % 60;
}

// The id of the list to open at the start, '' for the page with all lists. If there is only one to choose from,
// it is that one. ids: of all lists on the server
function startList(settings, ids) {
  if (settings.startList && (settings.hiddenLists || []).indexOf(settings.startList) < 0) return settings.startList;
  var shown = withoutHidden(ids.map(function (id) { return { id: id }; }), settings);
  return shown.length === 1 && !smartLists(settings).length ? shown[0].id : '';
}

function keyboardUse(settings) {
  return settings.keyboard === true ? KEYBOARD_USES[settings.newTaskInput] || KEYBOARD_USES.voice : 0;
}

function message(settings, ids) {
  var start = startList(settings, ids || []);
  return {
    TOUCH: settings.touch === false ? 0 : 1,
    VIBRATION: VIBRATIONS[settings.vibration] || VIBRATIONS.all,
    SYNC_MINUTES: syncMinutes(settings),
    SYNC_AT: syncAt(settings),
    GROUPS: settings.groupByCategory === true ? 1 : 0,
    KEYBOARD: keyboardUse(settings),
    SMART_LISTS: smartLists(settings).reduce(function (flags, id) { return flags | SMART_FLAGS[id]; }, 0),
    START_LIST: start ? keyOf(start) : NO_LIST,
  };
}

// The ids of the smart lists the user has turned on
function smartLists(settings) {
  return Object.keys(SMART_LISTS).filter(function (id) { return settings[SMART_LISTS[id]] === true; });
}

// The names of the categories not to show, '' for the tasks without one
function hiddenCategories(settings) {
  return (settings.groupByCategory === true && settings.hiddenCategories) || [];
}

// All of them if none would be left: the ones still shown may be gone from the server.
function withoutHidden(lists, settings) {
  var hidden = settings.hiddenLists || [];
  var shown = lists.filter(function (list) { return hidden.indexOf(list.id) < 0; });
  return shown.length ? shown : lists;
}

// Forgets the start list if the server no longer has it. True if it did.
function dropLostStartList(ids) {
  var settings = read();
  if (!settings.startList || SMART_LISTS[settings.startList] || !ids.length || ids.indexOf(settings.startList) >= 0) return false;
  settings.startList = '';
  localStorage.setItem(SETTINGS, JSON.stringify(settings));
  return true;
}

module.exports = {
  read: read, message: message, syncMinutes: syncMinutes, syncAt: syncAt, smartLists: smartLists, hiddenCategories: hiddenCategories, withoutHidden: withoutHidden, dropLostStartList: dropLostStartList,
};
