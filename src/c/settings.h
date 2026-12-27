#pragma once

#include <pebble.h>

// What the user chose on the settings page. The phone sends it; the last settings are kept for the
// next start.

// Matches VIBRATIONS in src/pkjs/settings.js
typedef enum { VibrationAll = 0, VibrationErrors = 1, VibrationOff = 2 } Vibration;

#define NO_LIST 0

typedef struct {
  uint32_t start_list; // key of the list to open at the start, or NO_LIST
  uint8_t touch;       // whether to use the touchscreen
  uint8_t vibration;   // Vibration
  uint8_t sync_minutes; // between two updates of the timeline, 0 for none; an earlier version stored 0 here
} Settings;

void settings_init(void);
// Returns whether anything changed
bool settings_set(Settings settings);

uint32_t settings_start_list(void);
bool settings_touch(void);
// How many minutes to leave between two updates of the timeline, or 0 for none
uint8_t settings_sync_minutes(void);
// Whether to vibrate for something that worked, and for an error
bool settings_vibrate_success(void);
bool settings_vibrate_error(void);
