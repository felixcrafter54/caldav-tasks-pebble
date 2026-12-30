#pragma once

#include "items.h"
#include "phone.h"

// Shows root tasks of a list or of one of its categories: the open ones (ViewTasks) or, in a window on top of that, those
// completed last (ViewCompleted)
void tasks_window_push(View view, uint32_t list_key);
// These ignore anything that isn't for a list on screen. tasks_window_set_items() takes the list over.
void tasks_window_set_items(View view, uint32_t list_key, ItemList tasks);
void tasks_window_show_error(View view, uint32_t list_key, int code);
void tasks_window_timed_out(View view, uint32_t list_key);
void tasks_window_apply_theme(void);
// tasks: the list detail_window_push() got
uint32_t tasks_window_list_key(const ItemList *tasks);
// Turns this around, such as completing an open task, at once on screen and then on the server.
void tasks_window_toggle(const ItemList *tasks, uint32_t task_key, TaskField field);
// Whether new tasks can be added here: not among the completed ones
bool tasks_window_can_add(const ItemList *tasks);
// new_task_is_saving() or the settings changed. Draws the open tasks and all details again.
void tasks_window_redraw(void);
// Moves the selection from "New task" to the new task, as soon as it is there
void tasks_window_select_new(uint32_t list_key, uint32_t task_key);
// It couldn't be saved: takes it back and says why. code is as for string_for_failed_change().
void tasks_window_change_failed(uint32_t list_key, uint32_t task_key, TaskField field, bool value, int code);
