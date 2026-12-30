#pragma once
#include <pebble.h>

#include "dictionary.h"

// The user confirmed. `text` is only valid during the call, so copy it.
typedef void (*SwipeInputCallback)(char *text);
// The keyboard closed without the user confirming.
typedef void (*SwipeInputCancelCallback)(void);

// Zero-initialise unused fields. The struct itself is not kept after the call.
typedef struct {
  SwipeInputCallback callback;          // required
  SwipeInputCancelCallback on_cancel;   // optional
  const char *initial_text;             // optional, copied
  size_t max_length;                    // bytes, not counting NUL; 0 = largest
  const Glyph *custom;                  // optional, NOT copied
  size_t custom_count;
  bool light_mode;
} SwipeInputConfig;

// Both return false, and call nothing, if the keyboard could not be opened:
// touch is off, it is already open or still closing, or there is no callback.
bool swipe_input_open(SwipeInputCallback callback);
bool swipe_input_open_config(const SwipeInputConfig *config);

// Optional. Call before opening. The app owns the fonts and must keep them
// loaded while the keyboard is open. Pass NULL to use system fonts.
void swipe_input_set_fonts(GFont big, GFont small);
