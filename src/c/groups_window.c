#include "groups_window.h"
#include "cache.h"
#include "lists_window.h"
#include "page.h"
#include "phone.h"
#include "settings.h"
#include "strings.h"
#include "tasks_window.h"

static Window *s_window; // NULL if it isn't open
static Page s_page;
static uint32_t s_list_key;
static ItemList s_groups;

static uint16_t prv_get_num_rows(MenuLayer *menu, uint16_t section, void *context) {
  return s_groups.count;
}

static void prv_draw_row(GContext *ctx, const Layer *cell, MenuIndex *index, void *context) {
  if (index->row >= s_groups.count) {
    return;
  }
  const Item *group = &s_groups.items[index->row];
  // The phone has no names for all tasks, which are the list itself, and for those without a category
  const char *name = group->key == s_list_key ? string_get(StringAllTasks)
                     : group->name[0] ? group->name : string_get(StringNoCategory);
  menu_cell_basic_draw(ctx, cell, name, NULL, NULL);
}

static void prv_select(MenuLayer *menu, MenuIndex *index, void *context) {
  if (index->row < s_groups.count) {
    tasks_window_push(ViewTasks, s_groups.items[index->row].key);
  }
}

static void prv_tapped(MenuLayer *menu, MenuIndex *index, void *context) {
  page_tapped(&s_page, index);
}

static void prv_retry(void *context) {
  page_show_message(&s_page, string_get(StringLoading));
  phone_request_tasks(ViewGroups, s_list_key);
}

static bool prv_is_first(void *context) {
  return lists_window_has_only(s_list_key);
}

// selected: key of the group to select, if it is still there
static void prv_show(uint32_t selected) {
  page_show_menu(&s_page);
  const int16_t row = items_find(&s_groups, selected);
  menu_layer_set_selected_index(s_page.menu, MenuIndex(0, row >= 0 ? row : 0), MenuRowAlignCenter, false);
}

static void prv_window_load(Window *window) {
  s_page = (Page) { .select = prv_select, .retry = prv_retry, .is_first = prv_is_first };
  page_init(&s_page, window, (MenuLayerCallbacks) {
    .get_num_rows = prv_get_num_rows,
    .draw_row = prv_draw_row,
    .select_click = prv_tapped,
  });
  // The categories from last time first, if it was the same list
  if (cache_load(CacheGroups, s_list_key, &s_groups) && s_groups.count > 0) {
    prv_show(s_list_key);
  } else {
    page_show_message(&s_page, string_get(StringLoading));
  }
  phone_request_tasks(ViewGroups, s_list_key);
}

static void prv_window_appear(Window *window) {
  page_appear(&s_page);
}

static void prv_window_disappear(Window *window) {
  page_disappear(&s_page);
}

static void prv_window_unload(Window *window) {
  page_deinit(&s_page);
  items_free(&s_groups);
  window_destroy(window);
  s_window = NULL;
}

void groups_window_open_list(uint32_t list_key) {
  if (!settings_groups() || list_is_smart(list_key)) {
    tasks_window_push(ViewTasks, list_key);
    return;
  }
  s_list_key = list_key;
  s_window = window_create();
  window_set_window_handlers(s_window, (WindowHandlers) {
    .load = prv_window_load,
    .appear = prv_window_appear,
    .disappear = prv_window_disappear,
    .unload = prv_window_unload,
  });
  window_stack_push(s_window, true);
}

static bool prv_is_shown(uint32_t list_key) {
  return s_window && s_list_key == list_key;
}

void groups_window_set_items(uint32_t list_key, ItemList groups) {
  // With the tasks on top, the answer comes too late; they are asked for again on the way back
  if (!prv_is_shown(list_key) || window_stack_get_top_window() != s_window) {
    items_free(&groups);
    return;
  }
  if (groups.count == 0) {
    // Nothing to choose from: the tasks take the place of this window
    items_free(&groups);
    cache_clear_slot(CacheGroups);
    Window *window = s_window;
    tasks_window_push(ViewTasks, list_key);
    window_stack_remove(window, false);
    return;
  }
  if (s_groups.items && items_equal(&s_groups, &groups)) {
    items_free(&groups);
    if (!page_menu_visible(&s_page)) {
      prv_show(list_key);
    }
    return;
  }
  // Keep the selection on the same category, even if it moved
  const uint16_t row = menu_layer_get_selected_index(s_page.menu).row;
  const uint32_t selected = page_menu_visible(&s_page) && row < s_groups.count ? s_groups.items[row].key : list_key;
  items_free(&s_groups);
  s_groups = groups;
  cache_save(CacheGroups, list_key, &s_groups);
  prv_show(selected);
}

void groups_window_show_error(uint32_t list_key, int code) {
  if (prv_is_shown(list_key) && (!error_is_outage(code) || !page_menu_visible(&s_page))) {
    page_show_message(&s_page, string_for_error(code));
  }
}

void groups_window_timed_out(uint32_t list_key) {
  if (prv_is_shown(list_key) && !page_menu_visible(&s_page)) {
    page_show_message(&s_page, string_for_timeout());
  }
}

void groups_window_apply_theme(void) {
  if (s_window) {
    page_apply_theme(&s_page);
  }
}

bool groups_window_is_open(void) {
  return s_window != NULL;
}

void groups_window_reload(void) {
  if (s_window) {
    phone_request_tasks(ViewGroups, s_list_key);
  }
}
