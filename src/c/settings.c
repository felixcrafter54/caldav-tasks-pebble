#include "settings.h"

#define PERSIST_KEY 11

// The shortest time the settings page offers. Less can only be left from a test version.
#define MIN_SYNC_MINUTES 15

static Settings s_settings;

void settings_init(void) {
  if (persist_read_data(PERSIST_KEY, &s_settings, sizeof(s_settings)) != sizeof(s_settings)) {
    s_settings = (Settings) { .start_list = NO_LIST, .touch = true, .vibration = VibrationAll };
  }
}

bool settings_set(Settings settings) {
  if (settings.start_list == s_settings.start_list && settings.touch == s_settings.touch &&
      settings.vibration == s_settings.vibration && settings.sync_minutes == s_settings.sync_minutes &&
      settings.smart_lists == s_settings.smart_lists) {
    return false;
  }
  s_settings = settings;
  persist_write_data(PERSIST_KEY, &s_settings, sizeof(s_settings));
  return true;
}

uint32_t settings_start_list(void) {
  return s_settings.start_list;
}

bool settings_touch(void) {
  return s_settings.touch;
}

uint8_t settings_sync_minutes(void) {
  return s_settings.sync_minutes >= MIN_SYNC_MINUTES ? s_settings.sync_minutes : 0;
}

bool settings_smart_list(uint8_t list) {
  return s_settings.smart_lists & list;
}

bool settings_vibrate_success(void) {
  return s_settings.vibration == VibrationAll;
}

bool settings_vibrate_error(void) {
  return s_settings.vibration != VibrationOff;
}
