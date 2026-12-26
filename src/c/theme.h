#pragma once

#include <pebble.h>

// The watch's dark mode and accent color. The SDK doesn't offer them, so the phone sends them; the
// last ones are kept for the next start.

typedef enum { DarkModeOff = 0, DarkModeOn = 1, DarkModeSchedule = 2 } DarkMode;

typedef struct {
  uint8_t mode;     // DarkMode
  uint8_t accent;   // GColor8.argb
  uint16_t start;   // of the schedule, in minutes after midnight
  uint16_t end;
} Theme;

void theme_init(void);
// Returns whether anything changed
bool theme_set(Theme theme);

GColor theme_background(void);
GColor theme_foreground(void);
GColor theme_accent(void);
GColor theme_on_accent(void);
