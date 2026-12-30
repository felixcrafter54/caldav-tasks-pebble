#pragma once

#include <pebble.h>

// The touch keyboard. It is only for the Pebble Time 2, and only in English: it has no umlauts.

// Whether it can be used here, now. The user also has to turn it on, see settings_keyboard().
bool keyboard_is_available(void);
// Lets the user type. done gets the text, without spaces around it, unless it is empty or the user goes back.
// It is only valid during the call. False if the keyboard can't be opened. max_bytes: without the NUL
bool keyboard_open(size_t max_bytes, void (*done)(const char *text));
