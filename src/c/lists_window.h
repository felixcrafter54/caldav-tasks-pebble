#pragma once

#include "items.h"

// The start page
void lists_window_push(void);
void lists_window_set_items(ItemList lists); // takes the list over
void lists_window_show_error(int code);
void lists_window_timed_out(void);
void lists_window_apply_theme(void);
