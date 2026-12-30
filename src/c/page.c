#include "page.h"
#include "layout.h"
#include "settings.h"
#include "task_row.h"
#include "theme.h"

#define REPEAT_MS 150
#define LONG_PRESS_MS 500

// Where the last touch began: the menu only says which row was tapped
static int16_t s_touch_x;

// The page on the screen, NULL if another window is there
static Page *s_shown;

#if defined(PBL_TOUCH)
static bool s_subscribed;

static void prv_touched(const TouchEvent *event, void *context) {
  if (event->type == TouchEvent_Touchdown) {
    s_touch_x = event->x;
    if (s_shown) {
      s_shown->touched = true;
    }
  }
}
#endif

// While an app is subscribed, the system doesn't turn taps and swipes outside of menus into button
// presses. So this is only for menus: messages and other windows need those presses.
void page_update_touch(void) {
#if defined(PBL_TOUCH)
  const bool wanted = settings_touch() && s_shown && s_shown->menu_visible;
  if (wanted && !s_subscribed) {
    touch_service_subscribe(prv_touched, NULL);
  } else if (!wanted && s_subscribed) {
    touch_service_unsubscribe();
  }
  s_subscribed = wanted;
#endif
}

void page_release_touch(void) {
#if defined(PBL_TOUCH)
  if (s_subscribed) {
    touch_service_unsubscribe();
    s_subscribed = false;
  }
#endif
}

void page_appear(Page *page) {
  s_shown = page;
  page_update_touch();
}

void page_disappear(Page *page) {
  if (s_shown == page) {
    s_shown = NULL;
    page_update_touch();
  }
}

static int16_t prv_row_height(const Page *page, uint16_t row) {
  if (page->callbacks.get_cell_height) {
    return page->callbacks.get_cell_height(page->menu, &MenuIndex(0, row), page->context);
  }
  // All rows are the same then
  const int16_t height = scroll_layer_get_content_size(menu_layer_get_scroll_layer(page->menu)).h;
  return height / page->callbacks.get_num_rows(page->menu, 0, page->context);
}

int16_t page_get_row_y(const Page *page, uint16_t row) {
  int16_t y = 0;
  for (uint16_t i = 0; i < row; i++) {
    y += prv_row_height(page, i);
  }
  return y;
}

// The buttons go on from the selected row. If touch has scrolled it off the screen, this selects the
// row in the middle instead, as the system's own button handlers do. True if it did.
static bool prv_select_visible_row(Page *page) {
  if (!page->touched || !page->menu_visible) {
    return false;
  }
  const uint16_t selected = menu_layer_get_selected_index(page->menu).row;
  const int16_t height = layer_get_bounds(menu_layer_get_layer(page->menu)).size.h;
  const int16_t top = -page_get_scroll(page);
  int16_t y = page_get_row_y(page, selected);
  if (y + prv_row_height(page, selected) > top && y < top + height) {
    return false;
  }
  const uint16_t rows = page->callbacks.get_num_rows(page->menu, 0, page->context);
  y = 0;
  for (uint16_t row = 0; row < rows; row++) {
    y += prv_row_height(page, row);
    if (y > top + height / 2) {
      menu_layer_set_selected_index(page->menu, MenuIndex(0, row), MenuRowAlignNone, false);
      return true;
    }
  }
  return false;
}

static void prv_select(ClickRecognizerRef recognizer, void *context) {
  Page *page = context;
  if (prv_select_visible_row(page)) {
    return; // it only shows now what Select is about to open
  }
  if (page_menu_visible(page)) {
    MenuIndex index = menu_layer_get_selected_index(page->menu);
    page->select(page->menu, &index, page->context);
  } else if (page->retry) {
    page->retry(page->context);
  }
}

static void prv_long_select(ClickRecognizerRef recognizer, void *context) {
  Page *page = context;
  if (page->toggle && page_menu_visible(page) && !prv_select_visible_row(page)) {
    MenuIndex index = menu_layer_get_selected_index(page->menu);
    page->toggle(page->menu, &index, page->context);
  }
}

static void prv_step(Page *page, bool up) {
  prv_select_visible_row(page);
  page->touched = false;
  menu_layer_set_selected_next(page->menu, up, MenuRowAlignCenter, true);
}

static void prv_up(ClickRecognizerRef recognizer, void *context) {
  prv_step(context, true);
}

static void prv_down(ClickRecognizerRef recognizer, void *context) {
  prv_step(context, false);
}

static void prv_back(ClickRecognizerRef recognizer, void *context) {
  Page *page = context;
  if (page->is_first(page->context)) {
    window_stack_pop_all(true);
  } else {
    window_stack_pop(true);
  }
}

static void prv_click_config(void *context) {
  if (((Page *)context)->is_first) {
    window_single_click_subscribe(BUTTON_ID_BACK, prv_back);
  }
  window_single_click_subscribe(BUTTON_ID_SELECT, prv_select);
  window_long_click_subscribe(BUTTON_ID_SELECT, LONG_PRESS_MS, prv_long_select, NULL);
  window_single_repeating_click_subscribe(BUTTON_ID_UP, REPEAT_MS, prv_up);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, REPEAT_MS, prv_down);
}

void page_init(Page *page, Window *window, MenuLayerCallbacks callbacks) {
  Layer *root = window_get_root_layer(window);
  page->window = window;
  page->callbacks = callbacks;

  page->menu = menu_layer_create(layer_get_bounds(root));
  menu_layer_set_callbacks(page->menu, page->context, callbacks);

  page->text = text_layer_create(layer_get_bounds(root));
  text_layer_set_font(page->text, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD));
  text_layer_set_text_alignment(page->text, GTextAlignmentCenter);
  text_layer_set_overflow_mode(page->text, GTextOverflowModeWordWrap);
  text_layer_set_background_color(page->text, GColorClear);
  layer_add_child(root, text_layer_get_layer(page->text));

  window_set_click_config_provider_with_context(window, prv_click_config, page);
  page_apply_theme(page);
}

void page_deinit(Page *page) {
  page_disappear(page);
  text_layer_destroy(page->text);
  menu_layer_destroy(page->menu);
}

void page_show_message(Page *page, const char *text) {
  Layer *layer = text_layer_get_layer(page->text);
  text_layer_set_text(page->text, text);

  // Centre the text vertically
  GRect area = grect_inset(layer_get_bounds(window_get_root_layer(page->window)), GEdgeInsets(LAYOUT_MESSAGE_MARGIN));
  layer_set_frame(layer, area);
  const int16_t height = text_layer_get_content_size(page->text).h + 8;
  if (height < area.size.h) {
    area.origin.y += (area.size.h - height) / 2;
    area.size.h = height;
    layer_set_frame(layer, area);
  }
  layer_set_hidden(layer, false);
  // Taken out rather than hidden: a hidden menu still catches the taps meant for the message
  layer_remove_from_parent(menu_layer_get_layer(page->menu));
  page->menu_visible = false;
  page_update_touch();
}

void page_show_menu(Page *page) {
  layer_set_hidden(text_layer_get_layer(page->text), true);
  if (!page->menu_visible) {
    layer_add_child(window_get_root_layer(page->window), menu_layer_get_layer(page->menu));
    page->menu_visible = true;
    page->touched = false;
    page_update_touch();
  }
  const int16_t scroll = page_get_scroll(page);
  menu_layer_reload_data(page->menu);
  page_restore_scroll(page, scroll);
}

int16_t page_get_scroll(const Page *page) {
  return scroll_layer_get_content_offset(menu_layer_get_scroll_layer(page->menu)).y;
}

void page_restore_scroll(Page *page, int16_t scroll) {
#if defined(PBL_RECT)
  if (page->touched) {
    scroll_layer_set_content_offset(menu_layer_get_scroll_layer(page->menu), GPoint(0, scroll), false);
  }
#endif
}

bool page_menu_visible(const Page *page) {
  return page->menu_visible;
}

void page_apply_theme(Page *page) {
  window_set_background_color(page->window, theme_background());
  menu_layer_set_normal_colors(page->menu, theme_background(), theme_foreground());
  menu_layer_set_highlight_colors(page->menu, theme_accent(), theme_on_accent());
  text_layer_set_text_color(page->text, theme_foreground());
  layer_mark_dirty(menu_layer_get_layer(page->menu));
}

bool page_tapped_right_of(int16_t x) {
  return s_touch_x >= x;
}

void page_tapped(Page *page, MenuIndex *index) {
  const bool on_box = s_touch_x < TASK_ROW_BOX_RIGHT;
  (on_box && page->toggle ? page->toggle : page->select)(page->menu, index, page->context);
}
