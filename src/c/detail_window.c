#include "detail_window.h"
#include "layout.h"
#include "new_task.h"
#include "page.h"
#include "phone.h"
#include "settings.h"
#include "smart_row.h"
#include "strings.h"
#include "task_row.h"
#include "text_window.h"
#include "tasks_window.h"
#include "theme.h"

#define TITLE_MAX_HEIGHT 160

typedef struct Detail {
  struct Detail *below;
  Page page;
  const ItemList *tasks;
  uint32_t key;
  int16_t index;
  uint16_t marks; // rows above the title
} Detail;

static Detail *s_top;

// Above the title are the marks; the rows below are the subtasks, then one to add another.
// Rows are counted from the title, so those of the marks are negative.
enum { RowTitle, RowAction, RowSubtasks };

// Whether this mark can be set here. Only root tasks are in these lists, and there is no use in marking a
// task for today that is due today.
static bool prv_has_mark(const Detail *detail, TaskField field) {
  const Item *task = &detail->tasks->items[detail->index];
  if (task->parent >= 0 || !tasks_window_can_add(detail->tasks)) {
    return false;
  }
  return field == FieldMyDay ? settings_smart_list(SMART_MY_DAY) && !task->due_today
                             : settings_smart_list(SMART_FAVORITES);
}

static uint16_t prv_count_marks(const Detail *detail) {
  return prv_has_mark(detail, FieldMyDay) + prv_has_mark(detail, FieldFavorite);
}

// Favorites are right above the title, My Day above that
static TaskField prv_mark(const Detail *detail, int16_t row) {
  return row == -1 && prv_has_mark(detail, FieldFavorite) ? FieldFavorite : FieldMyDay;
}

static int16_t prv_row(const Detail *detail, const MenuIndex *index) {
  return (int16_t)index->row - (int16_t)detail->marks;
}

// Index of the subtask in this row, -1 for the others
static int16_t prv_subtask(const Detail *detail, int16_t row) {
  if (row < RowSubtasks) {
    return -1;
  }
  row -= RowSubtasks - 1;
  for (uint16_t i = detail->index + 1; row > 0 && i < detail->tasks->count; i++) {
    if (detail->tasks->items[i].parent == detail->index && --row == 0) {
      return i;
    }
  }
  return -1;
}

// Subtasks have no subtasks of their own in most apps, so only root tasks offer to add one.
static bool prv_can_add(const Detail *detail) {
  return detail->tasks->items[detail->index].parent < 0 && tasks_window_can_add(detail->tasks);
}

static bool prv_is_add_row(const Detail *detail, int16_t row) {
  return row >= RowSubtasks && prv_can_add(detail) && prv_subtask(detail, row) < 0;
}

static uint16_t prv_get_num_rows(MenuLayer *menu, uint16_t section, void *context) {
  const Detail *detail = context;
  uint16_t done, total;
  items_progress(detail->tasks, detail->index, &done, &total);
  return detail->marks + total + RowSubtasks + (prv_can_add(detail) ? 1 : 0);
}

static GRect prv_title_area(const Detail *detail) {
  const GRect bounds = layer_get_bounds(window_get_root_layer(detail->page.window));
  return GRect(LAYOUT_MARGIN, 0, bounds.size.w - 2 * LAYOUT_MARGIN, TITLE_MAX_HEIGHT);
}

static int16_t prv_title_height(const Detail *detail) {
  return graphics_text_layout_get_content_size(detail->tasks->items[detail->index].name,
                                               fonts_get_system_font(LAYOUT_TITLE_FONT),
                                               prv_title_area(detail), GTextOverflowModeTrailingEllipsis,
                                               LAYOUT_ALIGNMENT).h;
}

static int16_t prv_get_cell_height(MenuLayer *menu, MenuIndex *index, void *context) {
  const Detail *detail = context;
  const int16_t row = prv_row(detail, index);
  if (row < RowTitle || row == RowAction) {
    return LAYOUT_ACTION_HEIGHT;
  }
  if (row >= RowSubtasks) {
    const int16_t subtask = prv_subtask(detail, row);
    return subtask >= 0 ? task_row_height(detail->tasks, subtask) : LAYOUT_ACTION_HEIGHT;
  }
  const int16_t height = prv_title_height(context) + 20;
  return height < LAYOUT_TITLE_MIN_HEIGHT ? LAYOUT_TITLE_MIN_HEIGHT : height;
}

static void prv_draw_row(GContext *ctx, const Layer *cell, MenuIndex *index, void *context) {
  const Detail *detail = context;
  const int16_t row = prv_row(detail, index);
  if (row < RowTitle) {
    const Item *task = &detail->tasks->items[detail->index];
    if (prv_mark(detail, row) == FieldFavorite) {
      smart_row_draw(ctx, cell, SmartIconStar, task->favorite, string_get(StringFavorite));
    } else {
      smart_row_draw(ctx, cell, SmartIconSun, task->my_day, string_get(StringMyDay));
    }
    return;
  }
  if (row == RowAction) {
    const bool done = detail->tasks->items[detail->index].done;
    menu_cell_basic_draw(ctx, cell, string_get(done ? StringReopen : StringComplete), NULL, NULL);
    return;
  }
  if (row >= RowSubtasks) {
    const int16_t subtask = prv_subtask(detail, row);
    if (subtask >= 0) {
      task_row_draw(ctx, cell, detail->tasks, subtask);
    } else {
      new_task_draw_row(ctx, cell, string_get(StringNewSubtask));
    }
    return;
  }
  GRect area = prv_title_area(detail);
  const int16_t height = prv_title_height(detail);
  area.origin.y = (layer_get_bounds(cell).size.h - height) / 2 - 5;
  area.size.h = height + 6;
  graphics_context_set_text_color(ctx, menu_cell_layer_is_highlighted(cell) ? theme_on_accent()
                                                                            : theme_foreground());
  graphics_draw_text(ctx, detail->tasks->items[detail->index].name,
                     fonts_get_system_font(LAYOUT_TITLE_FONT), area,
                     GTextOverflowModeTrailingEllipsis, LAYOUT_ALIGNMENT, NULL);
}

static void prv_select(MenuLayer *menu, MenuIndex *index, void *context) {
  const Detail *detail = context;
  const int16_t row = prv_row(detail, index);
  const int16_t subtask = prv_subtask(detail, row);
  if (row < RowTitle) {
    tasks_window_toggle(detail->tasks, detail->key, prv_mark(detail, row));
  } else if (subtask >= 0) {
    detail_window_push(detail->tasks, detail->tasks->items[subtask].key);
  } else if (row == RowAction) {
    tasks_window_toggle(detail->tasks, detail->key, FieldDone);
  } else if (prv_is_add_row(detail, row)) {
    new_task_start(tasks_window_list_key(detail->tasks), detail->key, NewTaskPress);
  } else {
    text_window_push(tasks_window_list_key(detail->tasks), &detail->tasks->items[detail->index]);
  }
}

static void prv_toggle(MenuLayer *menu, MenuIndex *index, void *context) {
  const Detail *detail = context;
  const int16_t row = prv_row(detail, index);
  if (row < RowTitle) {
    prv_select(menu, index, context);
    return;
  }
  if (prv_is_add_row(detail, row)) {
    new_task_start(tasks_window_list_key(detail->tasks), detail->key, NewTaskHold);
    return;
  }
  const int16_t subtask = prv_subtask(detail, row);
  tasks_window_toggle(detail->tasks, subtask >= 0 ? detail->tasks->items[subtask].key : detail->key, FieldDone);
}

static void prv_tapped(MenuLayer *menu, MenuIndex *index, void *context) {
  Detail *detail = context;
  const int16_t row = prv_row(detail, index);
  if (prv_is_add_row(detail, row)) {
    new_task_tapped(tasks_window_list_key(detail->tasks), detail->key);
  } else if (row < RowSubtasks) {
    prv_select(menu, index, context); // no checkbox in these rows
  } else {
    page_tapped(&detail->page, index);
  }
}

static void prv_window_load(Window *window) {
  Detail *detail = window_get_user_data(window);
  detail->page.context = detail;
  detail->page.select = prv_select;
  detail->page.toggle = prv_toggle;
  page_init(&detail->page, window, (MenuLayerCallbacks) {
    .get_num_rows = prv_get_num_rows,
    .get_cell_height = prv_get_cell_height,
    .draw_row = prv_draw_row,
    .select_click = prv_tapped,
  });
  page_show_menu(&detail->page);
  if (detail->marks) {
    menu_layer_set_selected_index(detail->page.menu, MenuIndex(0, detail->marks), MenuRowAlignCenter, false);
  }
}

static void prv_window_appear(Window *window) {
  Detail *detail = window_get_user_data(window);
  page_appear(&detail->page);
}

static void prv_window_disappear(Window *window) {
  Detail *detail = window_get_user_data(window);
  page_disappear(&detail->page);
}

static void prv_window_unload(Window *window) {
  Detail *detail = window_get_user_data(window);
  for (Detail **link = &s_top; *link; link = &(*link)->below) {
    if (*link == detail) {
      *link = detail->below;
      break;
    }
  }
  page_deinit(&detail->page);
  window_destroy(window);
  free(detail);
}

void detail_window_push(const ItemList *tasks, uint32_t task_key) {
  const int16_t index = items_find(tasks, task_key);
  Detail *detail = index >= 0 ? calloc(1, sizeof(Detail)) : NULL;
  if (!detail) {
    return;
  }
  detail->tasks = tasks;
  detail->key = task_key;
  detail->index = index;
  detail->marks = prv_count_marks(detail);
  detail->below = s_top;
  s_top = detail;

  Window *window = window_create();
  window_set_user_data(window, detail);
  window_set_window_handlers(window, (WindowHandlers) {
    .load = prv_window_load,
    .appear = prv_window_appear,
    .disappear = prv_window_disappear,
    .unload = prv_window_unload,
  });
  window_stack_push(window, true);
}

void detail_windows_reload(void) {
  for (Detail *detail = s_top; detail;) {
    Detail *below = detail->below; // removing the window frees the detail
    detail->index = items_find(detail->tasks, detail->key);
    if (detail->index < 0) {
      window_stack_remove(detail->page.window, false);
    } else {
      // Keep the selection on the same row if there are more or fewer marks now
      const int16_t row = prv_row(detail, &(MenuIndex) { .row = menu_layer_get_selected_index(detail->page.menu).row });
      const uint16_t marks = prv_count_marks(detail);
      const bool moved = marks != detail->marks;
      detail->marks = marks;
      page_show_menu(&detail->page);
      if (moved) {
        const int16_t selected = row + marks;
        menu_layer_set_selected_index(detail->page.menu, MenuIndex(0, selected < 0 ? 0 : selected),
                                      MenuRowAlignCenter, false);
      }
    }
    detail = below;
  }
}

void detail_windows_apply_theme(void) {
  for (Detail *detail = s_top; detail; detail = detail->below) {
    page_apply_theme(&detail->page);
  }
}

void detail_windows_close(const ItemList *tasks) {
  for (Detail *detail = s_top; detail;) {
    Detail *below = detail->below; // removing the window frees the detail
    if (detail->tasks == tasks) {
      window_stack_remove(detail->page.window, false);
    }
    detail = below;
  }
}
