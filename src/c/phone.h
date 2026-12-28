#pragma once

#include "items.h"

#define NEW_TASK_BYTES 512

// Matches LISTS, TASKS, COMPLETED and GROUPS in src/pkjs/index.js
typedef enum { ViewLists = 0, ViewTasks = 1, ViewCompleted = 2, ViewGroups = 3 } View;

// Keys of the lists across all others, for SMART_LISTS in src/pkjs/settings.js
#define LIST_MY_DAY 0x38377048
#define LIST_FAVORITES 0xffc79a1a
static inline bool list_is_smart(uint32_t list_key) {
  return list_key == LIST_MY_DAY || list_key == LIST_FAVORITES;
}

typedef struct {
  // A complete set of items. The handler takes over the list and has to free it.
  void (*items)(View view, uint32_t list_key, ItemList list);
  // code is an ErrorCode
  void (*error)(View view, uint32_t list_key, int code);
  // Nothing came back in time
  void (*timed_out)(View view, uint32_t list_key);
  void (*theme_changed)(void);
  void (*settings_changed)(void);
  // The change from phone_change() couldn't be saved. code is as for string_for_failed_change().
  void (*change_failed)(uint32_t list_key, uint32_t task_key, TaskField field, bool value, int code);
  // The full name of a task phone_request_text() asked for
  void (*text)(uint32_t task_key, const char *text);
  // The task from phone_add_task() was saved and has this key
  void (*added)(uint32_t task_key);
  // It wasn't. code is as for string_for_failed_change().
  void (*add_failed)(int code);
} PhoneHandlers;

void phone_init(PhoneHandlers handlers);
void phone_deinit(void);

// The phone sends the lists by itself when the app starts; this only waits for them.
void phone_expect_lists(void);
void phone_request_lists(void);
// view: ViewTasks for the open tasks of the list or of one of its categories, ViewCompleted, or ViewGroups for
// the categories of the list
void phone_request_tasks(View view, uint32_t list_key);

// Asks for the full name of a task on the list that is open. No answer comes if there is none.
void phone_request_text(uint32_t list_key, uint32_t task_key);
void phone_cancel_text(void);

// Changes a task, such as completing it. False if too many changes are waiting already.
bool phone_change(uint32_t list_key, uint32_t task_key, TaskField field, bool value);
#define NO_PARENT 0
typedef struct {
  uint32_t list_key;
  uint32_t parent_key; // of the task it becomes a subtask of, or NO_PARENT
  uint32_t id;         // with time, tells it from all others: sent again, it isn't added twice
  uint32_t time;
  char text[NEW_TASK_BYTES];
} NewTask;
// Adds a task. It has to stay valid until the phone has answered; only one at a time.
void phone_add_task(const NewTask *task);

// Applies the changes to this task that are still being saved
void phone_apply_changes(uint32_t list_key, Item *task);
