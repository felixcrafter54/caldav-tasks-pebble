// What the user chose on the settings page, besides the account. Kept in localStorage, which the
// plugin shares with PebbleKit JS: src/pkjs/settings.js reads it there.
const SETTINGS = 'settings';

const CHOICES = { // the first one is the default
  vibration: ['all', 'errors', 'off'],
  theme: ['watch', 'light', 'dark'],
  newTasks: ['top', 'bottom'],
  newTaskInput: ['voice', 'keyboard', 'ask'], // for a short press; only matters with the keyboard
  syncEvery: ['60', '15', '30', '120', '240', 'off'], // minutes; only matters with the timeline
};

const SYNC_MINUTE = 37; // of the hour, in which to update. Matches src/pkjs/settings.js.

const SWITCHES = ['myDay', 'favorites', 'timeline', 'groupByCategory', 'keyboard']; // off unless the user turns them on
const DEFAULT_ON = ['touch', 'reminders']; // the last one only matters with the timeline

// Lists across all others: the id to select one by -> its setting. Matches src/pkjs/settings.js.
const SMART_LISTS = { 'my-day': 'myDay', favorites: 'favorites' };

const isListId = (id) => typeof id === 'string' && id.startsWith('/');

// Whether this is the id of a smart list the user has turned on
function isSmartList(id, settings) {
  return Object.keys(SMART_LISTS).includes(id) && settings[SMART_LISTS[id]];
}

// Whether the watch has the touch keyboard, as keyboard_is_available() in src/c/keyboard.c decides it. PebbleKit JS
// notes both when the app starts, so before that it isn't offered.
function hasKeyboard() {
  return localStorage.getItem('platform') === 'emery' && /^en/i.test(localStorage.getItem('language') || '');
}

// Fills in what is missing or unknown with the defaults.
function complete(settings) {
  const given = settings && typeof settings === 'object' ? settings : {};
  const result = {
    startList: '', // for the page with all lists
    hiddenLists: Array.isArray(given.hiddenLists) ? given.hiddenLists.filter(isListId) : [],
    // By name, in all lists, '' for the tasks without a category. Only matters with groupByCategory.
    hiddenCategories: Array.isArray(given.hiddenCategories) ? given.hiddenCategories.filter((name) => typeof name === 'string') : [],
  };
  for (const key of SWITCHES) result[key] = given[key] === true;
  for (const key of DEFAULT_ON) result[key] = given[key] !== false;
  if ((isListId(given.startList) && !result.hiddenLists.includes(given.startList)) || isSmartList(given.startList, result)) {
    result.startList = given.startList;
  }
  for (const key of Object.keys(CHOICES)) {
    result[key] = CHOICES[key].includes(given[key]) ? given[key] : CHOICES[key][0];
  }
  result.syncMinute = Number.isInteger(given.syncMinute) && given.syncMinute >= 0 && given.syncMinute < 60 ? given.syncMinute : SYNC_MINUTE;
  return result;
}

function readSettings() {
  try {
    return complete(JSON.parse(localStorage.getItem(SETTINGS) || 'null'));
  } catch (e) {
    return complete(null);
  }
}

// Changes only the settings given. Returns all of them.
function changeSettings(changes) {
  const settings = complete(Object.assign(readSettings(), changes));
  localStorage.setItem(SETTINGS, JSON.stringify(settings));
  return settings;
}

// The lists the user didn't hide. All of them if none would be left, as on the watch.
function withoutHidden(lists, settings) {
  const shown = lists.filter((list) => !settings.hiddenLists.includes(list.id));
  return shown.length ? shown : lists;
}

module.exports = { hasKeyboard, isListId, isSmartList, withoutHidden, readSettings, changeSettings };
