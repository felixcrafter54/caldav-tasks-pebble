#pragma once

#include <pebble.h>

// What differs between the displays: round (gabbro), large rectangle (emery) and small black and
// white rectangle (flint).

#if defined(PBL_ROUND)
// Rows above and below the selected one lose their corners, so everything keeps to the middle
#define LAYOUT_ALIGNMENT GTextAlignmentCenter
#define LAYOUT_MARGIN 34       // of titles
#define LAYOUT_MESSAGE_MARGIN 24
#define LAYOUT_BOX_X 44        // middle of a checkbox
#define LAYOUT_TASK_X 62       // where a task's text starts
#define LAYOUT_TASK_RIGHT 34
#define LAYOUT_TEXT_MARGIN_X 30
#define LAYOUT_TEXT_MARGIN_Y 52 // keeps the first and the last line out of the narrow ends
#else
// As menu_cell_basic_draw() does it
#define LAYOUT_ALIGNMENT GTextAlignmentLeft
#define LAYOUT_MARGIN PBL_IF_COLOR_ELSE(10, 5)
#define LAYOUT_MESSAGE_MARGIN PBL_IF_COLOR_ELSE(14, 6)
#define LAYOUT_BOX_X PBL_IF_COLOR_ELSE(20, 14)
#define LAYOUT_TASK_X PBL_IF_COLOR_ELSE(38, 29)
#define LAYOUT_TASK_RIGHT 4
#define LAYOUT_TEXT_MARGIN_X LAYOUT_MARGIN
#define LAYOUT_TEXT_MARGIN_Y 24 // room for the arrows
#endif

#if PBL_DISPLAY_WIDTH >= 200
#define LAYOUT_TITLE_FONT FONT_KEY_GOTHIC_28_BOLD
#define LAYOUT_TASK_FONT FONT_KEY_GOTHIC_24_BOLD
#define LAYOUT_TASK_LINE 24
#define LAYOUT_PROGRESS_FONT FONT_KEY_GOTHIC_18
#define LAYOUT_PROGRESS_LINE 18
#define LAYOUT_ROW_HEIGHT 60   // two lines of a task
#define LAYOUT_ACTION_HEIGHT 48
#define LAYOUT_TITLE_MIN_HEIGHT PBL_IF_ROUND_ELSE(72, 56)
#else
#define LAYOUT_TITLE_FONT FONT_KEY_GOTHIC_24_BOLD
#define LAYOUT_TASK_FONT FONT_KEY_GOTHIC_18_BOLD
#define LAYOUT_TASK_LINE 18
#define LAYOUT_PROGRESS_FONT FONT_KEY_GOTHIC_14
#define LAYOUT_PROGRESS_LINE 14
#define LAYOUT_ROW_HEIGHT 44
#define LAYOUT_ACTION_HEIGHT 40
#define LAYOUT_TITLE_MIN_HEIGHT 44
#endif
