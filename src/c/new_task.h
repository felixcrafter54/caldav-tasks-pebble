#pragma once

#include <pebble.h>
#include "page.h"

// How a "New task" row was chosen: with a short press or a tap, or in the other way it offers
typedef enum { NewTaskPress, NewTaskHold } NewTaskHow;

// Asks for a new task, by voice or with the keyboard as the user chose, and saves it. parent_key: the task it
// becomes a subtask of, or NO_PARENT.
void new_task_start(uint32_t list_key, uint32_t parent_key, NewTaskHow how);
// The same for a tap on the row. The symbol at its right stands for holding Select.
void new_task_tapped(uint32_t list_key, uint32_t parent_key);
// Whether one is being saved. Until then there can't be another.
bool new_task_is_saving(void);
// Draws the row that starts one. name: what it says while none is being saved
void new_task_draw_row(GContext *ctx, const Layer *cell, const char *name);

// Handlers for phone_init()
void new_task_added(uint32_t task_key);
void new_task_failed(int code);
