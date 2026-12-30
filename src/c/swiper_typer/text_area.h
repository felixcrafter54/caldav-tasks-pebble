#pragma once
#include <pebble.h>
#define MAX_TEXT_LEN 4096
#define LINE_H 28


void text_area_create(Window *window, GRect frame, bool light_mode);
void text_area_destroy(void);
Layer *text_area_get_layer(void);
ScrollLayer *text_area_get_scroll_layer(void);
void text_area_append(const char *str);
void text_area_backspace(void);
// Replaces the buffer and sets the limit. Call before text_area_create().
void text_area_reset(const char *text, size_t max_length);
void text_area_get_text(char *out, size_t out_size);