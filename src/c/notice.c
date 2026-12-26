#include "notice.h"
#include <pebble.h>
#include "layout.h"
#include "settings.h"
#include "theme.h"

#define SHOW_MS 5000

static Window *s_window;
static TextLayer *s_text_layer;
static AppTimer *s_timer;
static char s_text[224];
static void (*s_retry)(void);

static void prv_layout(void) {
  Layer *layer = text_layer_get_layer(s_text_layer);
  GRect area = grect_inset(layer_get_bounds(window_get_root_layer(s_window)), GEdgeInsets(LAYOUT_MESSAGE_MARGIN));
  layer_set_frame(layer, area);
  text_layer_set_text(s_text_layer, s_text);
  const int16_t height = text_layer_get_content_size(s_text_layer).h + 8;
  if (height < area.size.h) {
    area.origin.y += (area.size.h - height) / 2;
    area.size.h = height;
    layer_set_frame(layer, area);
  }
}

static void prv_timed_out(void *context) {
  s_timer = NULL;
  window_stack_remove(s_window, true);
}

static void prv_close(ClickRecognizerRef recognizer, void *context) {
  window_stack_remove(s_window, true);
}

static void prv_select(ClickRecognizerRef recognizer, void *context) {
  void (*retry)(void) = s_retry;
  window_stack_remove(s_window, true);
  if (retry) {
    retry();
  }
}

static void prv_click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_UP, prv_close);
  window_single_click_subscribe(BUTTON_ID_SELECT, prv_select);
  window_single_click_subscribe(BUTTON_ID_DOWN, prv_close);
}

static void prv_window_load(Window *window) {
  window_set_background_color(window, theme_accent());
  s_text_layer = text_layer_create(GRectZero);
  text_layer_set_font(s_text_layer, fonts_get_system_font(LAYOUT_TASK_FONT));
  text_layer_set_text_alignment(s_text_layer, GTextAlignmentCenter);
  text_layer_set_background_color(s_text_layer, GColorClear);
  text_layer_set_text_color(s_text_layer, theme_on_accent());
  layer_add_child(window_get_root_layer(window), text_layer_get_layer(s_text_layer));
}

static void prv_window_unload(Window *window) {
  if (s_timer) {
    app_timer_cancel(s_timer);
    s_timer = NULL;
  }
  text_layer_destroy(s_text_layer);
  window_destroy(window);
  s_window = NULL;
}

static void prv_show(const char *text, void (*retry)(void)) {
  s_retry = retry;
  strncpy(s_text, text, sizeof(s_text) - 1);
  if (!s_window) {
    s_window = window_create();
    window_set_click_config_provider(s_window, prv_click_config);
    window_set_window_handlers(s_window, (WindowHandlers) {
      .load = prv_window_load,
      .unload = prv_window_unload,
    });
    window_stack_push(s_window, true);
  }
  prv_layout();
  if (s_timer) {
    app_timer_cancel(s_timer);
    s_timer = NULL;
  }
  if (!retry) {
    s_timer = app_timer_register(SHOW_MS, prv_timed_out, NULL);
  }
  if (settings_vibrate_error()) {
    vibes_double_pulse();
  }
}

void notice_show(const char *text) {
  prv_show(text, NULL);
}

void notice_show_retry(const char *text, void (*retry)(void)) {
  prv_show(text, retry);
}
