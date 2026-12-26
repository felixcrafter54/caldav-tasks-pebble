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
  ErrorReadPermission = 7,
  ErrorCount
} ErrorCode;

typedef enum {
  StringLoading,
  StringNoLists,
  StringNoTasks,
  StringMore,
  StringNoAnswer,
  StringNoPhone,
  StringCount
} StringId;

// Texts in the watch's language: German or, for every other language, English.
const char *string_get(StringId id);
const char *string_for_error(int code);
const char *string_for_timeout(void);

// A passing problem, which shouldn't push away what is already on screen
bool error_is_outage(int code);
