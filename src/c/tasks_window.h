#pragma once

#include "items.h"

// Shows the open root tasks of a list
void tasks_window_push(uint32_t list_key);
// These ignore anything that isn't for the list on screen. tasks_window_set_items() takes the list over.
void tasks_window_set_items(uint32_t list_key, ItemList tasks);
void tasks_window_show_error(uint32_t list_key, int code);
void tasks_window_timed_out(uint32_t list_key);
void tasks_window_apply_theme(void);
