#pragma once

#include <stdbool.h>

// Values matching ERRORS in src/pkjs/index.js
typedef enum {
  ErrorUnknown = 0,
  ErrorNotConfigured = 1,
  ErrorAuth = 2,
  ErrorPermission = 3,
  ErrorUnreachable = 4,
  ErrorNotCalDav = 5,
  ErrorServer = 6,
  ErrorTaskPermission = 7,
  ErrorGone = 8,
  ErrorForbidden = 9,
  ErrorConflict = 10,
  ErrorCount
} ErrorCode;

typedef enum {
  StringLoading,
  StringNoLists,
  StringNoTasks,
  StringNoCompleted,
  StringShowCompleted,
  StringMore,
  StringComplete,
  StringReopen,
  StringNotSaved,
  StringNewTask,
  StringNewSubtask,
  StringSaving,
  StringTryAgain,
  StringNoDictation,
  StringNoAnswer,
  StringNoPhone,
  StringNoAnswerShort,
  StringNoPhoneShort,
  StringMyDay,
  StringFavorites,
  StringFavorite,
  StringAllTasks,
  StringNoCategory,
  StringVoice,
  StringKeyboard,
  StringHoldForVoice,
  StringHoldForKeyboard,
  StringCount
} StringId;

// Texts in the watch's language: German or, for every other language, English.
const char *string_get(StringId id);
const char *string_for_error(int code);
const char *string_for_timeout(void);
// Why a change wasn't saved. code is an ErrorCode, or CHANGE_TIMED_OUT.
#define CHANGE_TIMED_OUT -1
const char *string_for_failed_change(int code);

// Whether the watch is in English, not just shown English texts for lack of its own language
bool strings_are_for_english_watch(void);

// A passing problem, which shouldn't push away what is already on screen
bool error_is_outage(int code);
