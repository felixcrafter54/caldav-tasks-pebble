#include "keyboard.h"

#if defined(PBL_PLATFORM_EMERY)
#include "page.h"
#include "strings.h"
#include "swiper_typer/swipe_input.h"
#include "theme.h"

static void (*s_done)(const char *text);

// The keyboard has ended the app's subscription along with its own
static void prv_closed(void) {
  page_release_touch();
  page_update_touch();
}

static bool prv_is_space(char c) {
  return c == ' ' || c == '\n';
}

static void prv_typed(char *text) {
  prv_closed();
  // It adds a space after some keys and has one for a new line, but a title is a single line
  size_t length = strlen(text);
  while (length > 0 && prv_is_space(text[length - 1])) {
    text[--length] = '\0';
  }
  while (prv_is_space(*text)) {
    text++;
  }
  for (char *c = text; *c; c++) {
    if (*c == '\n') {
      *c = ' ';
    }
  }
  if (*text) {
    s_done(text);
  }
}

bool keyboard_is_available(void) {
  return strings_are_for_english_watch() && touch_service_is_enabled();
}

bool keyboard_open(size_t max_bytes, void (*done)(const char *text)) {
  s_done = done;
  page_release_touch(); // or leaving the page would end the keyboard's subscription
  const bool opened = swipe_input_open_config(&(SwipeInputConfig) {
    .callback = prv_typed,
    .on_cancel = prv_closed,
    .max_length = max_bytes,
    .light_mode = !gcolor_equal(theme_background(), GColorBlack),
  });
  if (!opened) {
    page_update_touch();
  }
  return opened;
}
#else
bool keyboard_is_available(void) {
  return false;
}

bool keyboard_open(size_t max_bytes, void (*done)(const char *text)) {
  return false;
}
#endif
