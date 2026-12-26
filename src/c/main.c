#include <pebble.h>
#include "strings.h"

// Sizes matching MAX_LISTS and MAX_NAME in src/pkjs/index.js
#define MAX_LISTS 50
#define NAME_BYTES 64
#define INBOX_BYTES 256
#define OUTBOX_BYTES 64
#define MARGIN 24
#define TIMEOUT_MS 30000

typedef struct {
  char name[NAME_BYTES];
} TaskList;

static Window *s_window;
static MenuLayer *s_menu_layer;
static TextLayer *s_text_layer;

static TaskList *s_lists;          // what is on screen
static uint16_t s_count;
static TaskList *s_incoming;       // being transferred
static uint16_t s_incoming_count;
static uint16_t s_incoming_received;
static AppTimer *s_timeout;        // runs while waiting for the phone

// --- Display ---------------------------------------------------------------

// The text must stay valid while it is shown; all of them are constants in strings.c.
static void prv_show_message(const char *text) {
  text_layer_set_text(s_text_layer, text);

  // Centre the text vertically
  GRect area = grect_inset(layer_get_bounds(window_get_root_layer(s_window)), GEdgeInsets(MARGIN));
  layer_set_frame(text_layer_get_layer(s_text_layer), area);
  int16_t height = text_layer_get_content_size(s_text_layer).h + 8;
  if (height < area.size.h) {
    area.origin.y += (area.size.h - height) / 2;
    area.size.h = height;
    layer_set_frame(text_layer_get_layer(s_text_layer), area);
  }
  layer_set_hidden(text_layer_get_layer(s_text_layer), false);
  layer_set_hidden(menu_layer_get_layer(s_menu_layer), true);
}

static void prv_cancel_timeout(void) {
  if (s_timeout) {
    app_timer_cancel(s_timeout);
    s_timeout = NULL;
  }
}

static void prv_timed_out(void *context) {
  s_timeout = NULL;
  prv_show_message(string_get(StringNoAnswer));
}

static void prv_show_loading(void) {
  prv_show_message(string_get(StringLoading));
  prv_cancel_timeout();
  s_timeout = app_timer_register(TIMEOUT_MS, prv_timed_out, NULL);
}

static void prv_show_lists(void) {
  if (s_count == 0) {
    prv_show_message(string_get(StringNoLists));
    return;
  }
  layer_set_hidden(text_layer_get_layer(s_text_layer), true);
  layer_set_hidden(menu_layer_get_layer(s_menu_layer), false);
  menu_layer_reload_data(s_menu_layer);
}

static uint16_t prv_get_num_rows(MenuLayer *menu_layer, uint16_t section, void *context) {
  return s_count;
}

static void prv_draw_row(GContext *ctx, const Layer *cell_layer, MenuIndex *index, void *context) {
  if (index->row < s_count) {
    menu_cell_basic_draw(ctx, cell_layer, s_lists[index->row].name, NULL, NULL);
  }
}

// --- Phone connection ------------------------------------------------------

static void prv_reload(void) {
  DictionaryIterator *message;
  if (app_message_outbox_begin(&message) != APP_MSG_OK) {
    return;
  }
  dict_write_uint8(message, MESSAGE_KEY_RELOAD, 1);
  if (app_message_outbox_send() == APP_MSG_OK) {
    prv_show_loading();
  }
}

static void prv_discard_incoming(void) {
  free(s_incoming);
  s_incoming = NULL;
  s_incoming_count = 0;
  s_incoming_received = 0;
}

static void prv_inbox_received(DictionaryIterator *message, void *context) {
  Tuple *tuple;

  if ((tuple = dict_find(message, MESSAGE_KEY_ERROR))) {
    prv_cancel_timeout();
    prv_discard_incoming();
    prv_show_message(string_for_error(tuple->value->int32));
    return;
  }

  if ((tuple = dict_find(message, MESSAGE_KEY_COUNT))) {
    prv_discard_incoming();
    int32_t count = tuple->value->int32;
    if (count < 0 || count > MAX_LISTS) {
      return;
    }
    // One extra entry, so that an empty transfer is valid too
    s_incoming = calloc(count + 1, sizeof(TaskList));
    s_incoming_count = s_incoming ? count : 0;
    return;
  }

  Tuple *index = dict_find(message, MESSAGE_KEY_INDEX);
  Tuple *name = dict_find(message, MESSAGE_KEY_NAME);
  if (index && name && s_incoming) {
    // Accept them in order only; a message sent twice overwrites itself
    int32_t i = index->value->int32;
    if (i >= 0 && i < s_incoming_count && i <= s_incoming_received) {
      strncpy(s_incoming[i].name, name->value->cstring, NAME_BYTES - 1);
      s_incoming_received = i + 1;
    }
    return;
  }

  // Only a complete transfer replaces what is on screen
  if (dict_find(message, MESSAGE_KEY_DONE) && s_incoming && s_incoming_received == s_incoming_count) {
    prv_cancel_timeout();
    free(s_lists);
    s_lists = s_incoming;
    s_count = s_incoming_count;
    s_incoming = NULL;
    prv_discard_incoming();
    prv_show_lists();
  }
}

static void prv_outbox_failed(DictionaryIterator *message, AppMessageResult reason, void *context) {
  prv_cancel_timeout();
  prv_show_message(string_get(StringNoPhone));
}

// --- Buttons ---------------------------------------------------------------

static void prv_select_click(ClickRecognizerRef recognizer, void *context) {
  // Reloads while a message is shown. Opening a list follows with milestone 2.
  if (!layer_get_hidden(text_layer_get_layer(s_text_layer))) {
    prv_reload();
  }
}

static void prv_up_click(ClickRecognizerRef recognizer, void *context) {
  menu_layer_set_selected_next(s_menu_layer, true, MenuRowAlignCenter, true);
}

static void prv_down_click(ClickRecognizerRef recognizer, void *context) {
  menu_layer_set_selected_next(s_menu_layer, false, MenuRowAlignCenter, true);
}

static void prv_click_config_provider(void *context) {
  window_single_click_subscribe(BUTTON_ID_SELECT, prv_select_click);
  window_single_repeating_click_subscribe(BUTTON_ID_UP, 150, prv_up_click);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, 150, prv_down_click);
}

// --- Setup -----------------------------------------------------------------

static void prv_window_load(Window *window) {
  Layer *root = window_get_root_layer(window);

  s_menu_layer = menu_layer_create(layer_get_bounds(root));
  menu_layer_set_callbacks(s_menu_layer, NULL, (MenuLayerCallbacks) {
    .get_num_rows = prv_get_num_rows,
    .draw_row = prv_draw_row,
  });
  menu_layer_set_highlight_colors(s_menu_layer, GColorDarkGreen, GColorWhite);
  layer_add_child(root, menu_layer_get_layer(s_menu_layer));

  s_text_layer = text_layer_create(layer_get_bounds(root));
  text_layer_set_font(s_text_layer, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD));
  text_layer_set_text_alignment(s_text_layer, GTextAlignmentCenter);
  text_layer_set_overflow_mode(s_text_layer, GTextOverflowModeWordWrap);
  layer_add_child(root, text_layer_get_layer(s_text_layer));

  prv_show_loading();
}

static void prv_window_unload(Window *window) {
  prv_cancel_timeout();
  text_layer_destroy(s_text_layer);
  menu_layer_destroy(s_menu_layer);
}

int main(void) {
  s_window = window_create();
  window_set_click_config_provider(s_window, prv_click_config_provider);
  window_set_window_handlers(s_window, (WindowHandlers) {
    .load = prv_window_load,
    .unload = prv_window_unload,
  });
  window_stack_push(s_window, true);

  app_message_register_inbox_received(prv_inbox_received);
  app_message_register_outbox_failed(prv_outbox_failed);
  app_message_open(INBOX_BYTES, OUTBOX_BYTES);

  app_event_loop();

  app_message_deregister_callbacks();
  window_destroy(s_window);
  prv_discard_incoming();
  free(s_lists);
}
