#pragma once

#include "items.h"

// Opens a list. If the user wants that and it isn't a smart list, its categories come first, to choose from.
void groups_window_open_list(uint32_t list_key);

// These ignore anything that isn't for the list on screen. groups_window_set_items() takes the items over:
// all tasks, each category, and the tasks without one. None if the list has no categories.
void groups_window_set_items(uint32_t list_key, ItemList groups);
void groups_window_show_error(uint32_t list_key, int code);
void groups_window_timed_out(uint32_t list_key);
void groups_window_apply_theme(void);
bool groups_window_is_open(void);
// Back from the tasks, some of which may have been completed
void groups_window_reload(void);
