#pragma once

#include <pebble.h>

// The row of a list across all others: its symbol tells it apart from the lists of the server.

typedef enum { SmartIconSun, SmartIconStar } SmartIcon;

void smart_row_draw(GContext *ctx, const Layer *cell, SmartIcon icon, const char *name);
