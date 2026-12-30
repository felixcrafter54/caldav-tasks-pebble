#pragma once

#include <pebble.h>

// A window's content: a menu, or a message in its place. Set the callbacks before page_init().
typedef struct {
  Window *window;
  MenuLayer *menu;
  TextLayer *text;
  MenuLayerCallbacks callbacks;
  bool menu_visible;
  bool touched; // the menu was last moved by touch, not with the buttons
  MenuLayerSelectCallback select;
  MenuLayerSelectCallback toggle; // completes or reopens the task in a row; NULL if there are none
  void (*retry)(void *context); // Select while a message is shown
  bool (*is_first)(void *context); // whether Back leaves the app instead of going to the window below; may be NULL
  void *context;
} Page;

// To be called from the window's handlers of the same name
void page_appear(Page *page);
void page_disappear(Page *page);
// The callbacks and select, toggle and retry get page->context. A short press or a tap on a row calls
// select, a long press or a tap on its checkbox toggle.
void page_init(Page *page, Window *window, MenuLayerCallbacks callbacks);
void page_deinit(Page *page);
// To be called from the menu's select_click, which only touch uses: buttons go through the page
void page_tapped(Page *page, MenuIndex *index);
// In that handler: whether the row was tapped right of x
bool page_tapped_right_of(int16_t x);
// The text has to stay valid while it is shown
void page_show_message(Page *page, const char *text);
// Shows the menu, or loads its data again if it is shown already
void page_show_menu(Page *page);
// Where a row starts in the menu
int16_t page_get_row_y(const Page *page, uint16_t row);
// On a rectangular watch, scrolling by touch leaves the selected row behind, and loading the data or
// selecting a row goes back there. These two keep the menu where the finger left it. They do nothing
// after the buttons were used, nor on a round watch, where the selection follows the finger.
int16_t page_get_scroll(const Page *page);
void page_restore_scroll(Page *page, int16_t scroll);
bool page_menu_visible(const Page *page);
void page_apply_theme(Page *page);
// To be called when settings_touch() has changed
void page_update_touch(void);
// Gives up the touches until page_update_touch(), for a window that subscribes to them itself
void page_release_touch(void);
