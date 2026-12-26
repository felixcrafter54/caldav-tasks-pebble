#pragma once

#include "items.h"

// Matches LISTS and TASKS in src/pkjs/index.js
typedef enum { ViewLists = 0, ViewTasks = 1 } View;

typedef struct {
  // A complete set of items. The handler takes over the list and has to free it.
  void (*items)(View view, uint32_t list_key, ItemList list);
  // code is an ErrorCode
  void (*error)(View view, uint32_t list_key, int code);
  // Nothing came back in time
  void (*timed_out)(View view, uint32_t list_key);
  void (*theme_changed)(void);
} PhoneHandlers;

void phone_init(PhoneHandlers handlers);
void phone_deinit(void);

// The phone sends the lists by itself when the app starts; this only waits for them.
void phone_expect_lists(void);
void phone_request_lists(void);
void phone_request_tasks(uint32_t list_key);
