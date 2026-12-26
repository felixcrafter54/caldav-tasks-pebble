#pragma once

#include <pebble.h>

// A window's content: a menu, or a message in its place. Set the callbacks before page_init().
typedef struct {
  Window *window;
  MenuLayer *menu;
  TextLayer *text;
  bool menu_visible;
  MenuLayerSelectCallback select;
  MenuLayerSelectCallback toggle; // completes or reopens the task in a row; NULL if there are none
  void (*retry)(void *context); // Select while a message is shown
  void *context;
} Page;

// Subscribes to where the screen is touched, for all pages
void page_touch_init(void);
// The callbacks and select, toggle and retry get page->context. A short press or a tap on a row calls
// select, a long press or a tap on its checkbox toggle.
void page_init(Page *page, Window *window, MenuLayerCallbacks callbacks);
void page_deinit(Page *page);
// To be called from the menu's select_click, which only touch uses: buttons go through the page
void page_tapped(Page *page, MenuIndex *index);
// The text has to stay valid while it is shown
void page_show_message(Page *page, const char *text);
void page_show_menu(Page *page);
bool page_menu_visible(const Page *page);
void page_apply_theme(Page *page);
