#pragma once

#include <pebble.h>

// A window's content: a menu, or a message in its place.
typedef struct {
  Window *window;
  MenuLayer *menu;
  TextLayer *text;
  bool menu_visible;
  MenuLayerSelectCallback select;
  void (*retry)(void *context); // Select while a message is shown
  void *context;
} Page;

// The callbacks and retry get page->context. callbacks.select_click opens a row, by button or by touch.
void page_init(Page *page, Window *window, MenuLayerCallbacks callbacks);
void page_deinit(Page *page);
// The text has to stay valid while it is shown
void page_show_message(Page *page, const char *text);
void page_show_menu(Page *page);
bool page_menu_visible(const Page *page);
void page_apply_theme(Page *page);
