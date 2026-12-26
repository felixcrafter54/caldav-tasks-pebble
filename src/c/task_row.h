#pragma once

#include "items.h"

int16_t task_row_height(const ItemList *list, uint16_t index);

// Draws a task with its checkbox and, if it has subtasks, how many of them are done
void task_row_draw(GContext *ctx, const Layer *cell, const ItemList *list, uint16_t index);
