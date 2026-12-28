#include "lists_window.h"
#include "cache.h"
#include "groups_window.h"
#include "page.h"
#include "phone.h"
#include "settings.h"
#include "smart_row.h"
#include "strings.h"

static Window *s_window;
static Page s_page;
static uint32_t s_start_list; // the one opened last
static bool s_was_covered;
static ItemList s_lists;

static uint16_t prv_get_num_rows(MenuLayer *menu, uint16_t section, void *context) {
  return s_lists.count;
}

static void prv_draw_row(GContext *ctx, const Layer *cell, MenuIndex *index, void *context) {
  if (index->row >= s_lists.count) {
    return;
  }
  const Item *list = &s_lists.items[index->row];
  // The phone has no names for the smart lists
  if (list->key == LIST_MY_DAY) {
    smart_row_draw(ctx, cell, SmartIconSun, true, string_get(StringMyDay));
  } else if (list->key == LIST_FAVORITES) {
    smart_row_draw(ctx, cell, SmartIconStar, true, string_get(StringFavorites));
  } else {
    menu_cell_basic_draw(ctx, cell, list->name, NULL, NULL);
  }
}

static void prv_select(MenuLayer *menu, MenuIndex *index, void *context) {
  if (index->row < s_lists.count) {
    groups_window_open_list(s_lists.items[index->row].key);
  }
}

static void prv_tapped(MenuLayer *menu, MenuIndex *index, void *context) {
  page_tapped(&s_page, index);
}

static void prv_retry(void *context) {
  page_show_message(&s_page, string_get(StringLoading));
  phone_request_lists();
}

// The row of this list, or else of the first one from the server: the smart lists are above it
static uint16_t prv_find_row(uint32_t list_key) {
  const int16_t row = items_find(&s_lists, list_key);
  if (row >= 0) {
    return row;
  }
  uint16_t first = 0;
  while (first + 1 < s_lists.count && list_is_smart(s_lists.items[first].key)) {
    first++;
  }
  return first;
}

// selected: key of the list to select, or NO_LIST for the first one
static void prv_show(uint32_t selected) {
  if (s_lists.count > 0) {
    page_show_menu(&s_page);
    const uint16_t row = prv_find_row(selected);
    if (menu_layer_get_selected_index(s_page.menu).row != row) {
      menu_layer_set_selected_index(s_page.menu, MenuIndex(0, row), MenuRowAlignCenter, false);
    }
  } else {
    page_show_message(&s_page, string_get(StringNoLists));
  }
}

static void prv_window_load(Window *window) {
  s_page = (Page) { .select = prv_select, .retry = prv_retry };
  page_init(&s_page, window, (MenuLayerCallbacks) {
    .get_num_rows = prv_get_num_rows,
    .draw_row = prv_draw_row,
    .select_click = prv_tapped,
  });
  // The lists from last time first; the phone sends the current ones by itself
  if (cache_load(CacheLists, 0, &s_lists) && s_lists.count > 0) {
    prv_show(NO_LIST);
  } else {
    page_show_message(&s_page, string_get(StringLoading));
  }
  phone_expect_lists();
}

bool lists_window_has_only(uint32_t list_key) {
  return s_lists.count == 1 && s_lists.items[0].key == list_key;
}

static void prv_leave(void *context) {
  window_stack_pop_all(false);
}

static void prv_window_appear(Window *window) {
  page_appear(&s_page);
  // Back from the only list in another way than the Back button, such as a swipe
  if (s_was_covered && page_menu_visible(&s_page) && lists_window_has_only(settings_start_list())) {
    app_timer_register(0, prv_leave, NULL);
    return;
  }
  // The start list was opened before there were any lists to show here
  if (s_was_covered && !page_menu_visible(&s_page)) {
    prv_retry(NULL);
  }
}

static void prv_window_disappear(Window *window) {
  page_disappear(&s_page);
  s_was_covered = true;
}

static void prv_window_unload(Window *window) {
  page_deinit(&s_page);
  items_free(&s_lists);
  window_destroy(window);
}

void lists_window_start_list_changed(void) {
  const uint32_t list_key = settings_start_list();
  if (list_key == s_start_list) {
    return;
  }
  s_start_list = list_key;
  if (list_key != NO_LIST && window_stack_get_top_window() == s_window) {
    groups_window_open_list(list_key);
  }
}

void lists_window_push(void) {
  Window *window = window_create();
  s_window = window;
  window_set_window_handlers(window, (WindowHandlers) {
    .load = prv_window_load,
    .appear = prv_window_appear,
    .disappear = prv_window_disappear,
    .unload = prv_window_unload,
  });
  window_stack_push(window, true);
  lists_window_start_list_changed();
}

void lists_window_set_items(ItemList lists) {
  // Keep the selection on the same list, even if it moved
  const uint16_t row = menu_layer_get_selected_index(s_page.menu).row;
  const uint32_t selected = page_menu_visible(&s_page) && row < s_lists.count ? s_lists.items[row].key : NO_LIST;
  const bool changed = !s_lists.items || !items_equal(&s_lists, &lists);
  if (changed) {
    items_free(&s_lists);
    s_lists = lists;
    cache_save(CacheLists, 0, &s_lists);
  } else {
    items_free(&lists);
  }
  if (changed || !page_menu_visible(&s_page)) {
    prv_show(selected);
  }
}

void lists_window_show_error(int code) {
  if (code == ErrorNotConfigured) {
    cache_clear();
  }
  if (!error_is_outage(code) || !page_menu_visible(&s_page)) {
    page_show_message(&s_page, string_for_error(code));
  }
}

void lists_window_timed_out(void) {
  if (!page_menu_visible(&s_page)) {
    page_show_message(&s_page, string_for_timeout());
  }
}

void lists_window_apply_theme(void) {
  page_apply_theme(&s_page);
}
