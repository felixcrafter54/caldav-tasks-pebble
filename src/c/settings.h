#pragma once

#include <pebble.h>

// What the user chose on the settings page. The phone sends it; the last settings are kept for the
// next start.

// Matches VIBRATIONS in src/pkjs/settings.js
typedef enum { VibrationAll = 0, VibrationErrors = 1, VibrationOff = 2 } Vibration;

// Matches KEYBOARD_USES in src/pkjs/settings.js: how "New task" uses the touch keyboard besides the voice input
typedef enum { KeyboardOff = 0, KeyboardOnHold = 1, KeyboardOnPress = 2, KeyboardAsk = 3 } KeyboardUse;

#define NO_LIST 0

// Match SMART_FLAGS in src/pkjs/settings.js
#define SMART_MY_DAY 1
#define SMART_FAVORITES 2

typedef struct {
  uint32_t start_list; // key of the list to open at the start, or NO_LIST
  uint8_t touch;       // whether to use the touchscreen
  uint8_t vibration;   // Vibration
  uint8_t sync_minutes; // between two updates of the timeline, 0 for none; an earlier version stored 0 here
  uint8_t smart_lists; // SMART_* of those that are on; an earlier version stored 0 here
  uint8_t sync_at;     // minute of the hour of these updates, in UTC; earlier versions didn't store it
  uint8_t groups;      // whether to open a list with its categories; earlier versions stored 0 here, or nothing
  uint8_t keyboard;    // KeyboardUse; earlier versions stored nothing here
} Settings;

void settings_init(void);
// Returns whether anything changed
bool settings_set(Settings settings);

uint32_t settings_start_list(void);
bool settings_touch(void);
// How many minutes to leave between two updates of the timeline, or 0 for none
uint8_t settings_sync_minutes(void);
// The minute of the hour from which these are counted, in UTC
uint8_t settings_sync_at(void);
// Whether these lists are on: SMART_MY_DAY or SMART_FAVORITES
bool settings_smart_list(uint8_t list);
// Whether to show the categories of a list first
bool settings_groups(void);
// Not every watch has the keyboard, see keyboard_is_available()
KeyboardUse settings_keyboard(void);
// Whether to vibrate for something that worked, and for an error
bool settings_vibrate_success(void);
bool settings_vibrate_error(void);
