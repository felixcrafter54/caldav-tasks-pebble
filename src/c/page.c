#include "page.h"
#include "layout.h"
#include "task_row.h"
#include "theme.h"

#define REPEAT_MS 150
#define LONG_PRESS_MS 500

// Where the last touch began: the menu only says which row was tapped
static int16_t s_touch_x;

#if defined(PBL_TOUCH)
static void prv_touched(const TouchEvent *event, void *context) {
  if (event->type == TouchEvent_Touchdown) {
    s_touch_x = event->x;
  }
}
#endif

void page_touch_init(void) {
#if defined(PBL_TOUCH)
  touch_service_subscribe(prv_touched, NULL);
#endif
}

static void prv_select(ClickRecognizerRef recognizer, void *context) {
  Page *page = context;
  if (page_menu_visible(page)) {
    MenuIndex index = menu_layer_get_selected_index(page->menu);
    page->select(page->menu, &index, page->context);
  } else if (page->retry) {
    page->retry(page->context);
  }
}

static void prv_long_select(ClickRecognizerRef recognizer, void *context) {
  Page *page = context;
  if (page->toggle && page_menu_visible(page)) {
    MenuIndex index = menu_layer_get_selected_index(page->menu);
    page->toggle(page->menu, &index, page->context);
  }
}

static void prv_up(ClickRecognizerRef recognizer, void *context) {
  menu_layer_set_selected_next(((Page *)context)->menu, true, MenuRowAlignCenter, true);
}

static void prv_down(ClickRecognizerRef recognizer, void *context) {
  menu_layer_set_selected_next(((Page *)context)->menu, false, MenuRowAlignCenter, true);
}

static void prv_click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_SELECT, prv_select);
  window_long_click_subscribe(BUTTON_ID_SELECT, LONG_PRESS_MS, prv_long_select, NULL);
  window_single_repeating_click_subscribe(BUTTON_ID_UP, REPEAT_MS, prv_up);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, REPEAT_MS, prv_down);
}

void page_init(Page *page, Window *window, MenuLayerCallbacks callbacks) {
  Layer *root = window_get_root_layer(window);
  page->window = window;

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
}

void page_show_menu(Page *page) {
  layer_set_hidden(text_layer_get_layer(page->text), true);
  if (!page->menu_visible) {
    layer_add_child(window_get_root_layer(page->window), menu_layer_get_layer(page->menu));
    page->menu_visible = true;
  }
  menu_layer_reload_data(page->menu);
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

void page_tapped(Page *page, MenuIndex *index) {
  const bool on_box = s_touch_x < TASK_ROW_BOX_RIGHT;
  (on_box && page->toggle ? page->toggle : page->select)(page->menu, index, page->context);
}
