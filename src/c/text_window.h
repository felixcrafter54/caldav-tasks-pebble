#pragma once

#include "items.h"

// Shows the whole name of a task, to scroll through. If the watch only has a shortened one, that is
// shown until the phone sends the rest.
void text_window_push(uint32_t list_key, const Item *task);
void text_window_set_text(uint32_t task_key, const char *text);
void text_window_apply_theme(void);
