#pragma once

#include "items.h"

// The start page, with the start list on top if there is one
void lists_window_push(void);
// Opens a start list that was just chosen, unless the user has gone on from this page
void lists_window_start_list_changed(void);
void lists_window_set_items(ItemList lists); // takes the list over
void lists_window_show_error(int code);
void lists_window_timed_out(void);
void lists_window_apply_theme(void);
