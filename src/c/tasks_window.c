#include "tasks_window.h"
#include "cache.h"
#include "detail_window.h"
#include "groups_window.h"
#include "layout.h"
#include "lists_window.h"
#include "new_task.h"
#include "notice.h"
#include "page.h"
#include "settings.h"
#include "strings.h"
#include "task_row.h"
#include "theme.h"

typedef struct {
  View view;
  Window *window; // NULL if it isn't open
  Page page;
  uint32_t list_key;
  ItemList tasks;
  uint32_t new_key; // a new task to select once it arrives, 0 if there is none
  bool unsaved; // the cache doesn't have what was changed on the watch
} TasksWindow;

static TasksWindow s_open = { .view = ViewTasks };
static TasksWindow s_completed = { .view = ViewCompleted };
static TasksWindow *const WINDOWS[] = { &s_open, &s_completed };

static TasksWindow *prv_window(View view) {
  return view == ViewCompleted ? &s_completed : &s_open;
}

static TasksWindow *prv_window_of(const ItemList *tasks) {
  return tasks == &s_completed.tasks ? &s_completed : &s_open;
}

// What a row shows, from top to bottom
typedef enum { RowNew, RowTask, RowNoTasks, RowMore, RowShowCompleted } RowKind;

// The row of the first root task. Above it is "New task", unless there is no one list to add it to.
static uint16_t prv_first_row(const TasksWindow *self) {
  return self->view == ViewTasks && !list_is_smart(self->list_key) ? 1 : 0;
}

// What the open tasks are cached under. My Day is another list every day: yesterday's must not show up.
static uint32_t prv_cache_key(const TasksWindow *self) {
  if (self->list_key != LIST_MY_DAY) {
    return self->list_key;
  }
  const time_t now = time(NULL);
  const struct tm *today = localtime(&now);
  return self->list_key + 1 + today->tm_year * 366 + today->tm_yday;
}

// task: index of the task, for RowTask
static RowKind prv_row(const TasksWindow *self, uint16_t row, int16_t *task) {
  if (row < prv_first_row(self)) {
    return RowNew;
  }
  row -= prv_first_row(self);
  uint16_t roots = 0;
  for (uint16_t i = 0; i < self->tasks.count; i++) {
    if (self->tasks.items[i].parent < 0 && roots++ == row) {
      *task = i;
      return RowTask;
    }
  }
  row -= roots;
  if (roots == 0 && row-- == 0) {
    return RowNoTasks;
  }
  if (self->tasks.more && row-- == 0) {
    return RowMore;
  }
  return RowShowCompleted;
}

static uint16_t prv_root_count(const TasksWindow *self) {
  uint16_t count = 0;
  for (uint16_t i = 0; i < self->tasks.count; i++) {
    count += self->tasks.items[i].parent < 0;
  }
  return count;
}

static uint16_t prv_get_num_rows(MenuLayer *menu, uint16_t section, void *context) {
  const TasksWindow *self = context;
  const uint16_t roots = prv_root_count(self);
  return prv_first_row(self) + (roots ? roots : 1) + (self->tasks.more ? 1 : 0) + (self->view == ViewTasks ? 1 : 0);
}

static int16_t prv_get_cell_height(MenuLayer *menu, MenuIndex *index, void *context) {
  const TasksWindow *self = context;
  int16_t task;
  return prv_row(self, index->row, &task) == RowTask ? task_row_height(&self->tasks, task)
                                                     : LAYOUT_ROW_HEIGHT;
}

// A row that only informs. As the subtitle of a basic cell, a round watch would show the text only
// while the row is selected.
static void prv_draw_info(GContext *ctx, const Layer *cell, const char *text) {
  const GRect bounds = layer_get_bounds(cell);
  const int16_t margin = PBL_IF_ROUND_ELSE(0, LAYOUT_MARGIN);
  const GRect area = GRect(margin, (bounds.size.h - 24) / 2 - 5, bounds.size.w - 2 * margin, 30);
  graphics_context_set_text_color(ctx, menu_cell_layer_is_highlighted(cell) ? theme_on_accent()
                                                                            : theme_foreground());
  graphics_draw_text(ctx, text, fonts_get_system_font(FONT_KEY_GOTHIC_24), area,
                     GTextOverflowModeTrailingEllipsis, LAYOUT_ALIGNMENT, NULL);
}

static void prv_draw_row(GContext *ctx, const Layer *cell, MenuIndex *index, void *context) {
  const TasksWindow *self = context;
  int16_t task;
  switch (prv_row(self, index->row, &task)) {
    case RowNew:
      new_task_draw_row(ctx, cell, string_get(StringNewTask));
      break;
    case RowTask:
      task_row_draw(ctx, cell, &self->tasks, task);
      break;
    case RowNoTasks:
      prv_draw_info(ctx, cell, string_get(StringNoTasks));
      break;
    case RowMore:
      prv_draw_info(ctx, cell, string_get(StringMore));
      break;
    case RowShowCompleted:
      menu_cell_basic_draw(ctx, cell, string_get(StringShowCompleted), NULL, NULL);
      break;
  }
}

static void prv_select(MenuLayer *menu, MenuIndex *index, void *context) {
  TasksWindow *self = context;
  int16_t task;
  const RowKind kind = prv_row(self, index->row, &task);
  if (kind == RowTask) {
    detail_window_push(&self->tasks, self->tasks.items[task].key);
  } else if (kind == RowNew) {
    new_task_start(self->list_key, NO_PARENT, NewTaskPress);
  } else if (kind == RowShowCompleted) {
    tasks_window_push(ViewCompleted, self->list_key);
  }
}

static void prv_toggle(MenuLayer *menu, MenuIndex *index, void *context) {
  TasksWindow *self = context;
  int16_t task;
  const RowKind kind = prv_row(self, index->row, &task);
  if (kind == RowTask) {
    tasks_window_toggle(&self->tasks, self->tasks.items[task].key, FieldDone);
  } else if (kind == RowNew) {
    new_task_start(self->list_key, NO_PARENT, NewTaskHold);
  }
}

static void prv_tapped(MenuLayer *menu, MenuIndex *index, void *context) {
  TasksWindow *self = context;
  int16_t task;
  const RowKind kind = prv_row(self, index->row, &task);
  if (kind == RowTask) {
    page_tapped(&self->page, index);
  } else if (kind == RowNew) {
    new_task_tapped(self->list_key, NO_PARENT);
  } else {
    prv_select(menu, index, context); // no checkbox in these rows
  }
}

static void prv_retry(void *context) {
  TasksWindow *self = context;
  page_show_message(&self->page, string_get(StringLoading));
  phone_request_tasks(self->view, self->list_key);
}

static bool prv_is_first(void *context) {
  const TasksWindow *self = context;
  return self->view == ViewTasks && !groups_window_is_open() && lists_window_has_only(self->list_key);
}

static void prv_show(TasksWindow *self) {
  if (self->view == ViewCompleted && self->tasks.count == 0) {
    page_show_message(&self->page, string_get(StringNoCompleted));
  } else if (!page_menu_visible(&self->page)) {
    page_show_menu(&self->page);
    // Start on the first task, with "New task" above it, or on that if there is no task
    const uint16_t row = self->tasks.count > 0 ? prv_first_row(self) : 0;
    menu_layer_set_selected_index(self->page.menu, MenuIndex(0, row), MenuRowAlignCenter, false);
  } else {
    page_show_menu(&self->page);
  }
}

static void prv_window_load(Window *window) {
  TasksWindow *self = window_get_user_data(window);
  self->page = (Page) { .select = prv_select, .toggle = prv_toggle, .retry = prv_retry, .is_first = prv_is_first, .context = self };
  page_init(&self->page, window, (MenuLayerCallbacks) {
    .get_num_rows = prv_get_num_rows,
    .get_cell_height = prv_get_cell_height,
    .draw_row = prv_draw_row,
    .select_click = prv_tapped,
  });
  // The open tasks from last time first, if it was the same list
  if (self->view == ViewTasks && cache_load(CacheTasks, prv_cache_key(self), &self->tasks)) {
    // Those completed back then only stayed until the list was left
    items_drop_completed(&self->tasks);
  }
  if (self->tasks.count > 0) {
    prv_show(self);
  } else {
    page_show_message(&self->page, string_get(StringLoading));
  }
  phone_request_tasks(self->view, self->list_key);
}

static void prv_window_appear(Window *window) {
  TasksWindow *self = window_get_user_data(window);
  page_appear(&self->page);
}

static void prv_window_disappear(Window *window) {
  TasksWindow *self = window_get_user_data(window);
  page_disappear(&self->page);
}

static void prv_window_unload(Window *window) {
  TasksWindow *self = window_get_user_data(window);
  detail_windows_close(&self->tasks);
  if (self->unsaved && self->view == ViewTasks) {
    cache_save(CacheTasks, prv_cache_key(self), &self->tasks);
  }
  self->unsaved = false;
  page_deinit(&self->page);
  items_free(&self->tasks);
  window_destroy(window);
  self->window = NULL;
  if (self->view == ViewCompleted && s_open.window) {
    // Back to the open tasks, which the phone stopped following. Some may have been reopened.
    phone_request_tasks(ViewTasks, s_open.list_key);
  } else if (self->view == ViewTasks) {
    groups_window_reload();
  }
}

void tasks_window_push(View view, uint32_t list_key) {
  TasksWindow *self = prv_window(view);
  self->list_key = list_key;
  self->new_key = 0;
  self->window = window_create();
  window_set_user_data(self->window, self);
  window_set_window_handlers(self->window, (WindowHandlers) {
    .load = prv_window_load,
    .appear = prv_window_appear,
    .disappear = prv_window_disappear,
    .unload = prv_window_unload,
  });
  window_stack_push(self->window, true);
}

static bool prv_is_shown(const TasksWindow *self, uint32_t list_key) {
  return self->window && self->list_key == list_key;
}

static bool prv_select_task(TasksWindow *self, uint32_t task_key) {
  int16_t task;
  for (uint16_t row = prv_first_row(self); prv_row(self, row, &task) == RowTask; row++) {
    if (self->tasks.items[task].key == task_key) {
      menu_layer_set_selected_index(self->page.menu, MenuIndex(0, row), MenuRowAlignCenter, false);
      return true;
    }
  }
  return false;
}

static void prv_select_new(TasksWindow *self) {
  if (!self->new_key || !page_menu_visible(&self->page)) {
    return;
  }
  // Not if the user has moved on meanwhile
  if (menu_layer_get_selected_index(self->page.menu).row >= prv_first_row(self) ||
      prv_select_task(self, self->new_key)) {
    self->new_key = 0;
  }
}

void tasks_window_select_new(uint32_t list_key, uint32_t task_key) {
  if (prv_is_shown(&s_open, list_key)) {
    s_open.new_key = task_key;
    prv_select_new(&s_open);
  }
}

bool tasks_window_can_add(const ItemList *tasks) {
  return prv_window_of(tasks)->view == ViewTasks;
}

void tasks_window_redraw(void) {
  if (s_open.window) {
    layer_mark_dirty(menu_layer_get_layer(s_open.page.menu));
  }
  detail_windows_reload();
}

void tasks_window_set_items(View view, uint32_t list_key, ItemList tasks) {
  TasksWindow *self = prv_window(view);
  if (!prv_is_shown(self, list_key)) {
    items_free(&tasks);
    return;
  }
  // Changes the phone doesn't know of yet
  for (uint16_t i = 0; i < tasks.count; i++) {
    phone_apply_changes(list_key, &tasks.items[i]);
  }
  const bool visible = page_menu_visible(&self->page);
  if (self->tasks.items && items_equal(&self->tasks, &tasks)) {
    items_free(&tasks);
    if (!visible) {
      prv_show(self);
    }
    return;
  }

  // Keep the selection on the same task, even if it moved
  int16_t task;
  const uint16_t row = menu_layer_get_selected_index(self->page.menu).row;
  const bool selected = visible && self->tasks.count > 0 && prv_row(self, row, &task) == RowTask;
  const uint32_t selected_key = selected ? self->tasks.items[task].key : 0;
  int16_t scroll = page_get_scroll(&self->page);
  const int16_t y = page_get_row_y(&self->page, row);
  items_free(&self->tasks);
  self->tasks = tasks;
  prv_show(self);
  if (selected && prv_select_task(self, selected_key)) {
    // What was added or removed above moves the tasks on the screen by as much as the selected one
    scroll -= page_get_row_y(&self->page, menu_layer_get_selected_index(self->page.menu).row) - y;
  }
  if (visible && page_menu_visible(&self->page)) {
    page_restore_scroll(&self->page, scroll);
  }
  prv_select_new(self);
  detail_windows_reload();
  if (view == ViewTasks) {
    cache_save(CacheTasks, prv_cache_key(self), &self->tasks);
  }
  self->unsaved = false;
}

static void prv_set(TasksWindow *self, int16_t index, TaskField field, bool value) {
  *item_field(&self->tasks.items[index], field) = value;
  self->unsaved = true;
  layer_mark_dirty(menu_layer_get_layer(self->page.menu));
  detail_windows_reload();
}

uint32_t tasks_window_list_key(const ItemList *tasks) {
  return prv_window_of(tasks)->list_key;
}

void tasks_window_toggle(const ItemList *tasks, uint32_t task_key, TaskField field) {
  TasksWindow *self = prv_window_of(tasks);
  const int16_t index = items_find(&self->tasks, task_key);
  if (index < 0) {
    return;
  }
  const bool value = !*item_field(&self->tasks.items[index], field);
  if (!phone_change(self->list_key, task_key, field, value)) {
    notice_show(string_for_failed_change(CHANGE_TIMED_OUT));
    return;
  }
  prv_set(self, index, field, value);
  if (settings_vibrate_success()) {
    static const uint32_t TICK[] = { 40 };
    vibes_enqueue_custom_pattern((VibePattern) { .durations = TICK, .num_segments = 1 });
  }
}

void tasks_window_change_failed(uint32_t list_key, uint32_t task_key, TaskField field, bool value, int code) {
  for (size_t i = 0; i < ARRAY_LENGTH(WINDOWS); i++) {
    TasksWindow *self = WINDOWS[i];
    const int16_t index = prv_is_shown(self, list_key) ? items_find(&self->tasks, task_key) : -1;
    if (index >= 0) {
      prv_set(self, index, field, !value);
    } else if (self->view == ViewTasks) {
      cache_clear_slot(CacheTasks); // it may have the change
    }
  }
  notice_show(string_for_failed_change(code));
}

void tasks_window_show_error(View view, uint32_t list_key, int code) {
  TasksWindow *self = prv_window(view);
  if (!prv_is_shown(self, list_key) || (error_is_outage(code) && page_menu_visible(&self->page))) {
    return;
  }
  detail_windows_close(&self->tasks);
  page_show_message(&self->page, string_for_error(code));
}

void tasks_window_timed_out(View view, uint32_t list_key) {
  TasksWindow *self = prv_window(view);
  if (prv_is_shown(self, list_key) && !page_menu_visible(&self->page)) {
    page_show_message(&self->page, string_for_timeout());
  }
}

void tasks_window_apply_theme(void) {
  for (size_t i = 0; i < ARRAY_LENGTH(WINDOWS); i++) {
    if (WINDOWS[i]->window) {
      page_apply_theme(&WINDOWS[i]->page);
    }
  }
  detail_windows_apply_theme();
}
