#include <pebble.h>
#include "detail_window.h"
#include "cache.h"
#include "groups_window.h"
#include "lists_window.h"
#include "new_task.h"
#include "page.h"
#include "phone.h"
#include "settings.h"
#include "strings.h"
#include "sync.h"
#include "tasks_window.h"
#include "text_window.h"
#include "theme.h"

static void prv_items(View view, uint32_t list_key, ItemList list) {
  if (view == ViewGroups) {
    groups_window_set_items(list_key, list);
  } else if (view != ViewLists) {
    tasks_window_set_items(view, list_key, list);
  } else {
    lists_window_set_items(list);
  }
}

static void prv_error(View view, uint32_t list_key, int code) {
  if (view == ViewGroups) {
    groups_window_show_error(list_key, code);
  } else if (view != ViewLists) {
    tasks_window_show_error(view, list_key, code);
  }
  // Signed out: the lists are out of date too
  if (view == ViewLists || code == ErrorNotConfigured) {
    lists_window_show_error(code);
  }
}

static void prv_timed_out(View view, uint32_t list_key) {
  if (view == ViewGroups) {
    groups_window_timed_out(list_key);
  } else if (view != ViewLists) {
    tasks_window_timed_out(view, list_key);
  } else {
    lists_window_timed_out();
  }
}

static void prv_theme_changed(void) {
  lists_window_apply_theme();
  groups_window_apply_theme();
  tasks_window_apply_theme();
  text_window_apply_theme();
}

static void prv_settings_changed(void) {
  app_touch_navigation_enable(settings_touch());
  page_update_touch();
  lists_window_start_list_changed();
  detail_windows_reload();
  sync_schedule();
}

int main(void) {
  settings_init();
  if (sync_is_due()) {
    sync_schedule();
    sync_run();
    return 0;
  }
  theme_init();
  phone_init((PhoneHandlers) {
    .items = prv_items,
    .error = prv_error,
    .timed_out = prv_timed_out,
    .text = text_window_set_text,
    .added = new_task_added,
    .add_failed = new_task_failed,
    .theme_changed = prv_theme_changed,
    .settings_changed = prv_settings_changed,
    .change_failed = tasks_window_change_failed,
  });
  // Swipes scroll the menus and taps select a row; apps are left out of this by default
  app_touch_navigation_enable(settings_touch());
  lists_window_push();
  // Not at the end, which another app's start may cut short
  sync_schedule();

  app_event_loop();

  // Older firmware doesn't clean this up after an app
  app_touch_navigation_enable(false);
  phone_deinit();
}
