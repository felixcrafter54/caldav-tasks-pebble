#include <pebble.h>
#include "strings.h"

typedef enum { LanguageEnglish, LanguageGerman, LanguageCount } Language;

static const char *const STRINGS[LanguageCount][StringCount] = {
  [LanguageEnglish] = {
    [StringLoading] = "Loading…",
    [StringNoLists] = "No task lists found.",
    [StringNoTasks] = "No open tasks.",
    [StringNoCompleted] = "No completed tasks.",
    [StringShowCompleted] = "Show completed",
    [StringMore] = "More on the server",
    [StringComplete] = "Complete",
    [StringReopen] = "Mark as open",
    [StringNotSaved] = "Not saved.",
    [StringNewTask] = "New task",
    [StringNewSubtask] = "New subtask",
    [StringSaving] = "Saving…",
    [StringTryAgain] = "Select: try again",
    [StringNoDictation] = "Voice input is not available.",
    [StringNoAnswer] = "The phone does not answer. Select: try again",
    [StringNoPhone] = "No connection to the phone. Select: try again",
    [StringNoAnswerShort] = "The phone does not answer.",
    [StringNoPhoneShort] = "No connection to the phone.",
    [StringMyDay] = "My Day",
    [StringFavorites] = "Favorites",
    [StringFavorite] = "Favorite",
    [StringAllTasks] = "All",
    [StringNoCategory] = "No category",
    [StringVoice] = "Voice",
    [StringKeyboard] = "Keyboard",
    [StringHoldForVoice] = "Hold for voice",
    [StringHoldForKeyboard] = "Hold for keyboard",
  },
  [LanguageGerman] = {
    [StringLoading] = "Lade …",
    [StringNoLists] = "Keine Aufgabenlisten gefunden.",
    [StringNoTasks] = "Keine offenen Aufgaben.",
    [StringNoCompleted] = "Keine erledigten Aufgaben.",
    [StringShowCompleted] = "Erledigte anzeigen",
    [StringMore] = "Weitere auf dem Server",
    [StringComplete] = "Erledigen",
    [StringReopen] = "Als offen markieren",
    [StringNotSaved] = "Nicht gespeichert.",
    [StringNewTask] = "Neue Aufgabe",
    [StringNewSubtask] = "Neue Unteraufgabe",
    [StringSaving] = "Speichere …",
    [StringTryAgain] = "Select: erneut versuchen",
    [StringNoDictation] = "Spracheingabe ist nicht verfügbar.",
    [StringNoAnswer] = "Das Handy antwortet nicht. Select: erneut versuchen",
    [StringNoPhone] = "Keine Verbindung zum Handy. Select: erneut versuchen",
    [StringNoAnswerShort] = "Das Handy antwortet nicht.",
    [StringNoPhoneShort] = "Keine Verbindung zum Handy.",
    [StringMyDay] = "Mein Tag",
    [StringFavorites] = "Favoriten",
    [StringFavorite] = "Favorit",
    [StringAllTasks] = "Alle",
    [StringNoCategory] = "Ohne Kategorie",
    [StringVoice] = "Sprache",
    [StringKeyboard] = "Tastatur",
    [StringHoldForVoice] = "Halten: Sprache",
    [StringHoldForKeyboard] = "Halten: Tastatur",
  },
};

static const char *const ERRORS[LanguageCount][ErrorCount] = {
  [LanguageEnglish] = {
    [ErrorUnknown] = "Could not load.",
    [ErrorNotConfigured] = "Please set up CalDAV Tasks on your phone.",
    [ErrorAuth] = "Sign-in failed: wrong user or password.",
    [ErrorPermission] = "Please allow CalDAV Tasks to use the network on your phone.",
    [ErrorUnreachable] = "Server not reachable.",
    [ErrorNotCalDav] = "No CalDAV server found. Please check the address.",
    [ErrorServer] = "The server reports an error.",
    [ErrorTaskPermission] = "Please allow CalDAV Tasks to use your tasks on your phone.",
    [ErrorGone] = "The task no longer exists.",
    [ErrorForbidden] = "This list is read-only.",
    [ErrorConflict] = "The task was changed elsewhere. Please try again.",
  },
  [LanguageGerman] = {
    [ErrorUnknown] = "Laden fehlgeschlagen.",
    [ErrorNotConfigured] = "Bitte CalDAV Tasks am Handy einrichten.",
    [ErrorAuth] = "Anmeldung fehlgeschlagen: Benutzer oder Passwort ist falsch.",
    [ErrorPermission] = "Bitte CalDAV Tasks am Handy den Netzwerkzugriff erlauben.",
    [ErrorUnreachable] = "Server nicht erreichbar.",
    [ErrorNotCalDav] = "Kein CalDAV-Server gefunden. Bitte die Adresse prüfen.",
    [ErrorServer] = "Der Server meldet einen Fehler.",
    [ErrorTaskPermission] = "Bitte CalDAV Tasks am Handy den Zugriff auf Aufgaben erlauben.",
    [ErrorGone] = "Die Aufgabe gibt es nicht mehr.",
    [ErrorForbidden] = "Diese Liste ist schreibgeschützt.",
    [ErrorConflict] = "Die Aufgabe wurde woanders geändert. Bitte erneut versuchen.",
  },
};

static Language prv_language(void) {
  return strncmp(i18n_get_system_locale(), "de", 2) == 0 ? LanguageGerman : LanguageEnglish;
}

bool strings_are_for_english_watch(void) {
  return strncmp(i18n_get_system_locale(), "en", 2) == 0;
}

const char *string_get(StringId id) {
  return STRINGS[prv_language()][id];
}

const char *string_for_error(int code) {
  return ERRORS[prv_language()][code >= 0 && code < ErrorCount ? code : ErrorUnknown];
}

const char *string_for_timeout(void) {
  return string_get(connection_service_peek_pebble_app_connection() ? StringNoAnswer : StringNoPhone);
}

bool error_is_outage(int code) {
  return code == ErrorUnreachable || code == ErrorServer || code == ErrorUnknown;
}

const char *string_for_failed_change(int code) {
  static char s_text[160];
  const char *reason = "";
  if (code == CHANGE_TIMED_OUT) {
    // Without the hint to press Select: there is nothing to try again here
    reason = string_get(connection_service_peek_pebble_app_connection() ? StringNoAnswerShort
                                                                        : StringNoPhoneShort);
  } else if (code != ErrorUnknown) {
    reason = string_for_error(code);
  }
  snprintf(s_text, sizeof(s_text), "%s\n%s", string_get(StringNotSaved), reason);
  return s_text;
}
