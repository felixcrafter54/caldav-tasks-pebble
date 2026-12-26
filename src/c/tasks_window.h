#pragma once

#include "items.h"

// Shows the open root tasks of a list
void tasks_window_push(uint32_t list_key);
// These ignore anything that isn't for the list on screen. tasks_window_set_items() takes the list over.
void tasks_window_set_items(uint32_t list_key, ItemList tasks);
void tasks_window_show_error(uint32_t list_key, int code);
void tasks_window_timed_out(uint32_t list_key);
void tasks_window_apply_theme(void);
// Completes an open task or reopens a completed one, at once on screen and then on the server
void tasks_window_toggle(uint32_t task_key);
// It couldn't be saved: takes it back and says why. code is as for string_for_failed_change().
void tasks_window_change_failed(uint32_t list_key, uint32_t task_key, bool done, int code);
