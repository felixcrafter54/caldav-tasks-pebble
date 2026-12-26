// The user's settings, as src/plugin/settings.js keeps them in localStorage, and what the watch
// needs to know of them.
var keyOf = require('./items').keyOf;

var SETTINGS = 'settings';
var VIBRATIONS = { all: 0, errors: 1, off: 2 }; // matches Vibration in src/c/settings.h
var NO_LIST = 0; // matches NO_LIST in src/c/settings.h

function read() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS)) || {};
  } catch (e) {
    return {};
  }
}

function message(settings) {
  var hidden = (settings.hiddenLists || []).indexOf(settings.startList) >= 0;
  return {
    TOUCH: settings.touch === false ? 0 : 1,
    VIBRATION: VIBRATIONS[settings.vibration] || VIBRATIONS.all,
    START_LIST: settings.startList && !hidden ? keyOf(settings.startList) : NO_LIST,
  };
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
  if (!settings.startList || !ids.length || ids.indexOf(settings.startList) >= 0) return false;
  settings.startList = '';
  localStorage.setItem(SETTINGS, JSON.stringify(settings));
  return true;
}

module.exports = {
  read: read, message: message, withoutHidden: withoutHidden, dropLostStartList: dropLostStartList,
};
