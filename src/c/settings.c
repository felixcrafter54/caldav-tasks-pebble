#include "settings.h"

#define PERSIST_KEY 11

static Settings s_settings;

void settings_init(void) {
  if (persist_read_data(PERSIST_KEY, &s_settings, sizeof(s_settings)) != sizeof(s_settings)) {
    s_settings = (Settings) { .start_list = NO_LIST, .touch = true, .vibration = VibrationAll };
  }
}

bool settings_set(Settings settings) {
  if (settings.start_list == s_settings.start_list && settings.touch == s_settings.touch &&
      settings.vibration == s_settings.vibration && settings.hourly_sync == s_settings.hourly_sync) {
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

bool settings_hourly_sync(void) {
  return s_settings.hourly_sync == 1;
}

bool settings_vibrate_success(void) {
  return s_settings.vibration == VibrationAll;
}

bool settings_vibrate_error(void) {
  return s_settings.vibration != VibrationOff;
}
