#include "tasks_window.h"
#include "cache.h"
#include "detail_window.h"
#include "notice.h"
#include "page.h"
#include "phone.h"
#include "strings.h"
#include "task_row.h"

#define MORE_ROW_HEIGHT 60

static Window *s_window;
static Page s_page;
static uint32_t s_list_key;
static ItemList s_tasks;
static bool s_unsaved; // the cache doesn't have what was changed on the watch

static uint16_t prv_root_count(void) {
  uint16_t count = 0;
  for (uint16_t i = 0; i < s_tasks.count; i++) {
    count += s_tasks.items[i].parent < 0;
  }
  return count;
}

// Index of the task in this row, -1 for the row that says there are more
static int16_t prv_task(uint16_t row) {
  for (uint16_t i = 0; i < s_tasks.count; i++) {
    if (s_tasks.items[i].parent < 0 && row-- == 0) {
      return i;
    }
  }
  return -1;
}

static uint16_t prv_get_num_rows(MenuLayer *menu, uint16_t section, void *context) {
  return prv_root_count() + (s_tasks.more ? 1 : 0);
}

static int16_t prv_get_cell_height(MenuLayer *menu, MenuIndex *index, void *context) {
  const int16_t task = prv_task(index->row);
  return task >= 0 ? task_row_height(&s_tasks, task) : MORE_ROW_HEIGHT;
}

static void prv_draw_row(GContext *ctx, const Layer *cell, MenuIndex *index, void *context) {
  const int16_t task = prv_task(index->row);
  if (task >= 0) {
    task_row_draw(ctx, cell, &s_tasks, task);
  } else {
    menu_cell_basic_draw(ctx, cell, NULL, string_get(StringMore), NULL);
  }
}

static void prv_select(MenuLayer *menu, MenuIndex *index, void *context) {
  const int16_t task = prv_task(index->row);
  if (task >= 0) {
    detail_window_push(&s_tasks, s_tasks.items[task].key);
  }
}

static void prv_toggle(MenuLayer *menu, MenuIndex *index, void *context) {
  const int16_t task = prv_task(index->row);
  if (task >= 0) {
    tasks_window_toggle(s_tasks.items[task].key);
  }
}

static void prv_tapped(MenuLayer *menu, MenuIndex *index, void *context) {
  page_tapped(&s_page, index);
}

static void prv_retry(void *context) {
  page_show_message(&s_page, string_get(StringLoading));
  phone_request_tasks(s_list_key);
}

static void prv_show(void) {
  if (s_tasks.count > 0) {
    page_show_menu(&s_page);
  } else {
    page_show_message(&s_page, string_get(StringNoTasks));
  }
}

static void prv_window_load(Window *window) {
  s_page = (Page) { .select = prv_select, .toggle = prv_toggle, .retry = prv_retry };
  page_init(&s_page, window, (MenuLayerCallbacks) {
    .get_num_rows = prv_get_num_rows,
    .get_cell_height = prv_get_cell_height,
    .draw_row = prv_draw_row,
    .select_click = prv_tapped,
  });
  // The tasks from last time first, if it was the same list
  const bool cached = cache_load(CacheTasks, s_list_key, &s_tasks);
  // Those completed back then only stayed until the list was left
  items_drop_completed(&s_tasks);
  if (cached && s_tasks.count > 0) {
    prv_show();
  } else {
    page_show_message(&s_page, string_get(StringLoading));
  }
  phone_request_tasks(s_list_key);
}

static void prv_window_unload(Window *window) {
  detail_windows_close();
  if (s_unsaved) {
    s_unsaved = false;
    cache_save(CacheTasks, s_list_key, &s_tasks);
  }
  page_deinit(&s_page);
  items_free(&s_tasks);
  window_destroy(window);
  s_window = NULL;
}

void tasks_window_push(uint32_t list_key) {
  s_list_key = list_key;
  s_window = window_create();
  window_set_window_handlers(s_window, (WindowHandlers) {
    .load = prv_window_load,
    .unload = prv_window_unload,
  });
  window_stack_push(s_window, true);
}

static bool prv_is_shown(uint32_t list_key) {
  return s_window && s_list_key == list_key;
}

void tasks_window_set_items(uint32_t list_key, ItemList tasks) {
  if (!prv_is_shown(list_key)) {
    items_free(&tasks);
    return;
  }
  // Changes the phone doesn't know of yet
  for (uint16_t i = 0; i < tasks.count; i++) {
    phone_get_change(list_key, tasks.items[i].key, &tasks.items[i].done);
  }
  const bool visible = page_menu_visible(&s_page);
  if (s_tasks.items && items_equal(&s_tasks, &tasks)) {
    items_free(&tasks);
    if (!visible) {
      prv_show();
    }
    return;
  }

  // Keep the selection on the same task, even if it moved
  const int16_t selected = prv_task(menu_layer_get_selected_index(s_page.menu).row);
  const uint32_t selected_key = selected >= 0 ? s_tasks.items[selected].key : 0;
  items_free(&s_tasks);
  s_tasks = tasks;
  prv_show();
  if (visible && selected >= 0) {
    const uint16_t count = prv_root_count();
    for (uint16_t row = 0; row < count; row++) {
      if (s_tasks.items[prv_task(row)].key == selected_key) {
        menu_layer_set_selected_index(s_page.menu, MenuIndex(0, row), MenuRowAlignCenter, false);
        break;
      }
    }
  }
  detail_windows_reload();
  cache_save(CacheTasks, list_key, &s_tasks);
  s_unsaved = false;
}

static void prv_set_done(int16_t index, bool done) {
  s_tasks.items[index].done = done;
  s_unsaved = true;
  layer_mark_dirty(menu_layer_get_layer(s_page.menu));
  detail_windows_reload();
}

void tasks_window_toggle(uint32_t task_key) {
  const int16_t index = items_find(&s_tasks, task_key);
  if (index < 0) {
    return;
  }
  const bool done = !s_tasks.items[index].done;
  if (!phone_set_done(s_list_key, task_key, done)) {
    notice_show(string_for_failed_change(CHANGE_TIMED_OUT));
    return;
  }
  prv_set_done(index, done);
  static const uint32_t TICK[] = { 40 };
  vibes_enqueue_custom_pattern((VibePattern) { .durations = TICK, .num_segments = 1 });
}

void tasks_window_change_failed(uint32_t list_key, uint32_t task_key, bool done, int code) {
  const int16_t index = prv_is_shown(list_key) ? items_find(&s_tasks, task_key) : -1;
  if (index >= 0) {
    prv_set_done(index, !done);
  } else {
    cache_clear_slot(CacheTasks); // it may have the change
  }
  notice_show(string_for_failed_change(code));
}

void tasks_window_show_error(uint32_t list_key, int code) {
  if (!prv_is_shown(list_key) || (error_is_outage(code) && page_menu_visible(&s_page))) {
    return;
  }
  detail_windows_close();
  page_show_message(&s_page, string_for_error(code));
}

void tasks_window_timed_out(uint32_t list_key) {
  if (prv_is_shown(list_key) && !page_menu_visible(&s_page)) {
    page_show_message(&s_page, string_for_timeout());
  }
}

void tasks_window_apply_theme(void) {
  if (s_window) {
    page_apply_theme(&s_page);
    detail_windows_apply_theme();
  }
}
