// What the user chose on the settings page, besides the account. Kept in localStorage, which the
// plugin shares with PebbleKit JS: src/pkjs/settings.js reads it there.
const SETTINGS = 'settings';

const CHOICES = { // the first one is the default
  vibration: ['all', 'errors', 'off'],
  theme: ['watch', 'light', 'dark'],
  newTasks: ['top', 'bottom'],
};

const isListId = (id) => typeof id === 'string' && id.startsWith('/');

// Fills in what is missing or unknown with the defaults.
function complete(settings) {
  const given = settings && typeof settings === 'object' ? settings : {};
  const result = {
    touch: given.touch !== false,
    startList: isListId(given.startList) ? given.startList : '', // '' for the page with all lists
    hiddenLists: Array.isArray(given.hiddenLists) ? given.hiddenLists.filter(isListId) : [],
  };
  if (result.hiddenLists.includes(result.startList)) result.startList = '';
  for (const key of Object.keys(CHOICES)) {
    result[key] = CHOICES[key].includes(given[key]) ? given[key] : CHOICES[key][0];
  }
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

module.exports = { isListId, readSettings, changeSettings };
