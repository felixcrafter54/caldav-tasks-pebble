// Turns the watch's own settings (source watch/text_setting) into a message for the watchapp,
// because the C SDK doesn't tell an app about dark mode or the accent color.

// The accent colors the watch offers, by the names the Pebble app gives them, as GColor8 (ARGB 2222).
var ACCENTS = {
  'Sunset Orange': 0xf5,
  'Chrome Yellow': 0xf8,
  'Yellow': 0xfc,
  'Green': 0xcc,
  'Cyan': 0xcf,
  'Vivid Cerulean': 0xcb,
  'Baby Blue Eyes': 0xeb,
  'Lavender Indigo': 0xe7,
  'Shocking Pink (Crayola)': 0xf7,
  'Brilliant Rose': 0xf6,
};
var DEFAULT_ACCENT = ACCENTS['Vivid Cerulean'];
var MODES = { Off: 0, On: 1, Schedule: 2 }; // matches DarkMode in src/c/theme.h
var CHOICES = { light: MODES.Off, dark: MODES.On };

function minutes(time) {
  var parts = time.split(':');
  return Number(parts[0]) * 60 + Number(parts[1]);
}

// choice: 'light' or 'dark' if the user doesn't want the watch's dark mode
function themeMessage(instances, choice) {
  var values = {};
  instances.forEach(function (instance) {
    var value = instance.properties.value;
    if (value && value.shortText) values[instance.instanceId] = value.shortText.text;
  });
  var schedule = /^(\d\d?:\d\d)-(\d\d?:\d\d)$/.exec(values.darkModeSchedule || '') || [null, '19:00', '7:00'];
  return {
    DARK_MODE: CHOICES[choice] !== undefined ? CHOICES[choice] : MODES[values.darkMode] || MODES.Off,
    DARK_START: minutes(schedule[1]),
    DARK_END: minutes(schedule[2]),
    ACCENT: ACCENTS[values.themeHighlightColor] || DEFAULT_ACCENT,
  };
}

module.exports = themeMessage;
