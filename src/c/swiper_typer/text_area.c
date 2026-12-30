#include "text_area.h"



static ScrollLayer *s_scroll_layer;
static TextLayer *s_output_layer;
static char s_buf[MAX_TEXT_LEN] = {0};
static size_t s_len = 0;
static int s_width;

static void refresh(void) {
  text_layer_set_text(s_output_layer, s_buf);
  text_layer_set_size(s_output_layer, GSize(s_width, 20000));
  int text_h = text_layer_get_content_size(s_output_layer).h;

  int h = text_h < LINE_H ? LINE_H : text_h;
  h = ((h + LINE_H - 1) / LINE_H) * LINE_H;

  text_layer_set_size(s_output_layer, GSize(s_width, h));
  scroll_layer_set_content_size(s_scroll_layer, GSize(s_width, h));

  // keep the bottom of the text visible
  int offset_y = LINE_H - text_h;
  if (offset_y > 0) offset_y = 0;
  scroll_layer_set_content_offset(s_scroll_layer, GPoint(0, offset_y), false);
}

void text_area_create(Window *window, GRect frame, bool light_mode) {
  s_width = frame.size.w;
  s_output_layer = text_layer_create(GRect(0, 0, s_width, 500));
  text_layer_set_font(s_output_layer, fonts_get_system_font(FONT_KEY_GOTHIC_14));
  text_layer_set_text_color(s_output_layer, light_mode ? GColorBlack : GColorWhite);
  text_layer_set_background_color(s_output_layer, light_mode ? GColorWhite : GColorBlack);

  s_scroll_layer = scroll_layer_create(frame);
  scroll_layer_set_content_size(s_scroll_layer, GSize(s_width, 500));
  scroll_layer_set_click_config_onto_window(s_scroll_layer, window);
  scroll_layer_set_context(s_scroll_layer, window);
  scroll_layer_add_child(s_scroll_layer, text_layer_get_layer(s_output_layer));
  scroll_layer_set_shadow_hidden(s_scroll_layer, true);
  scroll_layer_set_paging(s_scroll_layer, true);
  refresh();
}

void text_area_destroy(void) {
  text_layer_destroy(s_output_layer);
  scroll_layer_destroy(s_scroll_layer);
}

Layer *text_area_get_layer(void) {
  return scroll_layer_get_layer(s_scroll_layer);
}

ScrollLayer *text_area_get_scroll_layer(void) {
  return s_scroll_layer;
}

static size_t s_max = MAX_TEXT_LEN - 2;

// Appends whole UTF-8 characters only, stopping at the limit.
static void add(const char *str) {
  while (str && *str) {
    size_t n = 1;
    while ((str[n] & 0xC0) == 0x80) n++;
    if (s_len + n > s_max) break;
    memcpy(&s_buf[s_len], str, n);
    s_len += n;
    str += n;
  }
  s_buf[s_len] = '|';
  s_buf[s_len + 1] = '\0';
}

void text_area_reset(const char *text, size_t max_length) {
  s_max = (max_length && max_length < MAX_TEXT_LEN - 2) ? max_length : MAX_TEXT_LEN - 2;
  s_len = 0;
  add(text);
}

void text_area_append(const char *str) {
  add(str);
  refresh();
}

// Removes one whole UTF-8 character.
void text_area_backspace(void) {
  while (s_len > 0 && (s_buf[--s_len] & 0xC0) == 0x80) {}
  add(NULL);   // put the cursor back
  refresh();
}

// Copies the text without the trailing '|' cursor.
void text_area_get_text(char *out, size_t out_size) {
  if (!out || out_size == 0) return;
  size_t n = s_len < out_size - 1 ? s_len : out_size - 1;
  memcpy(out, s_buf, n);
  out[n] = '\0';
}