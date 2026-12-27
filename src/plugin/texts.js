// The only texts the plugin has: what the phone puts on the watch for it, without the app in between.
const TEXTS = {
  en: { complete: 'Complete', completed: 'Completed' },
  de: { complete: 'Erledigen', completed: 'Erledigt' },
};

const LANGUAGE = 'language'; // localStorage: the watch's language, noted by PebbleKit JS

// The watch's language, or the phone's until the app was opened once
function textOf(name) {
  let language = localStorage.getItem(LANGUAGE);
  try {
    language = language || Intl.DateTimeFormat().resolvedOptions().locale;
  } catch (e) { /* no Intl: English */ }
  return TEXTS[/^de/i.test(language || '') ? 'de' : 'en'][name];
}

module.exports = { textOf };
