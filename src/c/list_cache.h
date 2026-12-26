#pragma once

#include <pebble.h>

#define NAME_BYTES 64 // matches MAX_NAME in src/pkjs/index.js

typedef struct {
  char name[NAME_BYTES];
} TaskList;

// Keeps the lists on the watch, so that they are on screen as soon as the app opens.
// Returns the number of lists, 0 if there are none; the caller frees *lists.
uint16_t list_cache_load(TaskList **lists);
void list_cache_save(const TaskList *lists, uint16_t count);
void list_cache_clear(void);
