#pragma once

#include <pebble.h>

// A row for My Day or the favorites with their symbol: the list, or whether a task belongs to it.

typedef enum { SmartIconSun, SmartIconStar } SmartIcon;

void smart_row_draw(GContext *ctx, const Layer *cell, SmartIcon icon, bool filled, const char *name);
