#include <pebble.h>
#include "strings.h"

typedef enum { LanguageEnglish, LanguageGerman, LanguageCount } Language;

static const char *const STRINGS[LanguageCount][StringCount] = {
  [LanguageEnglish] = {
    [StringLoading] = "Loading lists…",
    [StringNoLists] = "No task lists found.",
    [StringNoAnswer] = "The phone does not answer. Select: try again",
    [StringNoPhone] = "No connection to the phone. Select: try again",
  },
  [LanguageGerman] = {
    [StringLoading] = "Lade Listen …",
    [StringNoLists] = "Keine Aufgabenlisten gefunden.",
    [StringNoAnswer] = "Das Handy antwortet nicht. Select: erneut versuchen",
    [StringNoPhone] = "Keine Verbindung zum Handy. Select: erneut versuchen",
  },
};

static const char *const ERRORS[LanguageCount][ErrorCount] = {
  [LanguageEnglish] = {
    [ErrorUnknown] = "Could not load the lists.",
    [ErrorNotConfigured] = "Please set up CalDAV Tasks on your phone.",
    [ErrorAuth] = "Sign-in failed: wrong user or password.",
    [ErrorPermission] = "Please allow CalDAV Tasks to use the internet on your phone.",
    [ErrorUnreachable] = "Server not reachable.",
    [ErrorNotCalDav] = "No CalDAV server found. Please check the address.",
    [ErrorServer] = "The server reports an error.",
    [ErrorReadPermission] = "Please allow CalDAV Tasks to read your tasks on your phone.",
  },
  [LanguageGerman] = {
    [ErrorUnknown] = "Listen konnten nicht geladen werden.",
    [ErrorNotConfigured] = "Bitte CalDAV Tasks am Handy einrichten.",
    [ErrorAuth] = "Anmeldung fehlgeschlagen: Benutzer oder Passwort ist falsch.",
    [ErrorPermission] = "Bitte CalDAV Tasks am Handy den Internetzugriff erlauben.",
    [ErrorUnreachable] = "Server nicht erreichbar.",
    [ErrorNotCalDav] = "Kein CalDAV-Server gefunden. Bitte die Adresse prüfen.",
    [ErrorServer] = "Der Server meldet einen Fehler.",
    [ErrorReadPermission] = "Bitte CalDAV Tasks am Handy den Zugriff auf Aufgaben erlauben.",
  },
};

static Language prv_language(void) {
  return strncmp(i18n_get_system_locale(), "de", 2) == 0 ? LanguageGerman : LanguageEnglish;
}

const char *string_get(StringId id) {
  return STRINGS[prv_language()][id];
}

const char *string_for_error(int code) {
  return ERRORS[prv_language()][code >= 0 && code < ErrorCount ? code : ErrorUnknown];
}
