#pragma once

#include <pebble.h>

// Asks for a new task by voice and saves it. parent_key: the task it becomes a subtask of, or
// NO_PARENT.
void new_task_dictate(uint32_t list_key, uint32_t parent_key);
// Whether one is being saved. Until then there can't be another.
bool new_task_is_saving(void);

// Handlers for phone_init()
void new_task_added(uint32_t task_key);
void new_task_failed(int code);
