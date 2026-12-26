#include "theme.h"

#define PERSIST_KEY 10

static Theme s_theme;
// Decided once, so that everything on screen fits together when the schedule switches over
static bool s_dark;

static bool prv_is_dark(void) {
  if (s_theme.mode != DarkModeSchedule) {
    return s_theme.mode == DarkModeOn;
  }
  const time_t now = time(NULL);
  const struct tm *local = localtime(&now);
  const int minute = local->tm_hour * 60 + local->tm_min;
  if (s_theme.start <= s_theme.end) {
    return minute >= s_theme.start && minute < s_theme.end;
  }
  return minute >= s_theme.start || minute < s_theme.end; // over midnight
}

void theme_init(void) {
  if (persist_read_data(PERSIST_KEY, &s_theme, sizeof(s_theme)) != sizeof(s_theme)) {
    // The defaults of the watch
    s_theme = (Theme) { .mode = DarkModeOff, .accent = GColorVividCeruleanARGB8 };
  }
  s_dark = prv_is_dark();
}

bool theme_set(Theme theme) {
  if (theme.mode == s_theme.mode && theme.accent == s_theme.accent &&
      theme.start == s_theme.start && theme.end == s_theme.end) {
    const bool was_dark = s_dark;
    s_dark = prv_is_dark();
    return s_dark != was_dark;
  }
  s_theme = theme;
  s_dark = prv_is_dark();
  persist_write_data(PERSIST_KEY, &s_theme, sizeof(s_theme));
  return true;
}

GColor theme_background(void) {
  return s_dark ? GColorBlack : GColorWhite;
}

GColor theme_foreground(void) {
  return s_dark ? GColorWhite : GColorBlack;
}

GColor theme_accent(void) {
  // Black and white has no accent: invert instead, dithered grey is hard to read
  return PBL_IF_COLOR_ELSE(((GColor) { .argb = s_theme.accent }), theme_foreground());
}

GColor theme_on_accent(void) {
  return PBL_IF_COLOR_ELSE(gcolor_legible_over(theme_accent()), theme_background());
}
