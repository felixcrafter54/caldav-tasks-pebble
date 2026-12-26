#pragma once

#include "items.h"

// Shows a task with its subtasks. A subtask opens in a window of its own on top.
// tasks has to stay valid until all of these windows are closed.
void detail_window_push(const ItemList *tasks, uint32_t task_key);
// The tasks changed; windows whose task is gone are closed
void detail_windows_reload(void);
void detail_windows_apply_theme(void);
// Closes those that show one of these tasks
void detail_windows_close(const ItemList *tasks);
