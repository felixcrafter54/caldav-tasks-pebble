#include "text_window.h"
#include "phone.h"
#include "theme.h"

#define MARGIN_X 30
// Keeps the first and the last line out of the narrow ends of the round display
#define MARGIN_Y 52
#define INDICATOR_HEIGHT 24
#define TEXT_BYTES 1024 // for MAX_DATA in src/pkjs/index.js

typedef struct {
  Window *window;
  ScrollLayer *scroll;
  TextLayer *text_layer;
  Layer *above; // arrows that show there is more
  Layer *below;
  uint32_t list_key;
  uint32_t task_key;
  bool shortened;
  char text[TEXT_BYTES];
} TextWindow;

static TextWindow *s_self;

static void prv_layout(void) {
  const GSize size = layer_get_bounds(window_get_root_layer(s_self->window)).size;
  Layer *layer = text_layer_get_layer(s_self->text_layer);
  // Tall enough for any text, to measure it
  layer_set_frame(layer, GRect(MARGIN_X, 0, size.w - 2 * MARGIN_X, 10000));
  text_layer_set_text(s_self->text_layer, s_self->text);
  const int16_t height = text_layer_get_content_size(s_self->text_layer).h + 8;
  int16_t y = (size.h - height) / 2;
  if (y < MARGIN_Y) {
    y = MARGIN_Y;
  }
  layer_set_frame(layer, GRect(MARGIN_X, y, size.w - 2 * MARGIN_X, height));
  const int16_t content = height + 2 * y;
  scroll_layer_set_content_size(s_self->scroll, GSize(size.w, content > size.h ? content : size.h));
}

static void prv_window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  const GRect bounds = layer_get_bounds(root);
  s_self->scroll = scroll_layer_create(bounds);
  scroll_layer_set_shadow_hidden(s_self->scroll, true);
  scroll_layer_set_click_config_onto_window(s_self->scroll, window);
  layer_add_child(root, scroll_layer_get_layer(s_self->scroll));

  s_self->text_layer = text_layer_create(bounds);
  text_layer_set_font(s_self->text_layer, fonts_get_system_font(FONT_KEY_GOTHIC_28_BOLD));
  text_layer_set_text_alignment(s_self->text_layer, GTextAlignmentCenter);
  text_layer_set_background_color(s_self->text_layer, GColorClear);
  scroll_layer_add_child(s_self->scroll, text_layer_get_layer(s_self->text_layer));

  s_self->above = layer_create(GRect(0, 0, bounds.size.w, INDICATOR_HEIGHT));
  s_self->below = layer_create(GRect(0, bounds.size.h - INDICATOR_HEIGHT, bounds.size.w, INDICATOR_HEIGHT));
  layer_add_child(root, s_self->above);
  layer_add_child(root, s_self->below);

  text_window_apply_theme();
  prv_layout();
  if (s_self->shortened) {
    phone_request_text(s_self->list_key, s_self->task_key);
  }
}

static void prv_window_unload(Window *window) {
  phone_cancel_text();
  scroll_layer_destroy(s_self->scroll);
  text_layer_destroy(s_self->text_layer);
  layer_destroy(s_self->above);
  layer_destroy(s_self->below);
  window_destroy(window);
  free(s_self);
  s_self = NULL;
}

void text_window_push(uint32_t list_key, const Item *task) {
  if (s_self || !(s_self = calloc(1, sizeof(TextWindow)))) {
    return;
  }
  s_self->list_key = list_key;
  s_self->task_key = task->key;
  s_self->shortened = task->shortened;
  strncpy(s_self->text, task->name, sizeof(s_self->text) - 1);
  s_self->window = window_create();
  window_set_window_handlers(s_self->window, (WindowHandlers) {
    .load = prv_window_load,
    .unload = prv_window_unload,
  });
  window_stack_push(s_self->window, true);
}

void text_window_set_text(uint32_t task_key, const char *text) {
  if (s_self && s_self->task_key == task_key) {
    strncpy(s_self->text, text, sizeof(s_self->text) - 1);
    prv_layout();
  }
}

void text_window_apply_theme(void) {
  if (!s_self) {
    return;
  }
  window_set_background_color(s_self->window, theme_background());
  text_layer_set_text_color(s_self->text_layer, theme_foreground());
  ContentIndicator *indicator = scroll_layer_get_content_indicator(s_self->scroll);
  const ContentIndicatorDirection directions[] = { ContentIndicatorDirectionUp, ContentIndicatorDirectionDown };
  Layer *const layers[] = { s_self->above, s_self->below };
  for (size_t i = 0; i < ARRAY_LENGTH(layers); i++) {
    content_indicator_configure_direction(indicator, directions[i], &(ContentIndicatorConfig) {
      .layer = layers[i],
      .colors = { .foreground = theme_foreground(), .background = theme_background() },
    });
  }
}
