#include <pebble.h>
#include "dictionary.h"
#include "text_area.h"
#include "swipe_input.h"

#define GRID_N 4
#define NUM_CELLS (GRID_N * GRID_N)
#define GRID_TOP 28
#define GRID_W 200                 // the grid fills 200 x 200 below the header
#define GRID_H 200
#define CELL_SIZE 50               // nominal cell size (GRID_W / GRID_N)
#define BACKSPACE_CELL 11          // B, right column, third row, 0-indexed

// Sizing. The rightmost column and the bottom row are shrunk to this percent of a nominal cell,
// and the 3x3 block of main keys grows to fill the space that frees up. 100 = the old uniform grid.
#define UTIL_W_PERCENT 85          // width of the rightmost column
#define UTIL_H_PERCENT 85          // height of the bottom row
#define CIRCLE_PERCENT 28          // circle radius as a percent of the cell's shorter side

// Space bar: cells C, D and E (bottom row, first three columns) are drawn as one pill.
// They are still three separate cells in the dictionary; only the drawing is merged.
#define BAR_ROW 3
#define BAR_FIRST_COL 0
#define BAR_LAST_COL 2
#define BAR_FIRST_CELL (BAR_ROW * GRID_N + BAR_FIRST_COL)   // C = 12
#define BAR_LAST_CELL  (BAR_ROW * GRID_N + BAR_LAST_COL)    // E = 14
#define BAR_LABEL_CELL (BAR_ROW * GRID_N + 1)               // D = 13, its word labels the whole bar
#define BAR_RIGHT_X (col_edge[BAR_LAST_COL + 1])            // right edge of the space bar
#define IN_BAR(c) ((c) >= BAR_FIRST_CELL && (c) <= BAR_LAST_CELL)

// Hex path packing: one nibble per cell (0..15), with a sentinel 1 nibble up front
// so leading zeros are unambiguous. Matches the editor's export: key=1; key=(key<<4)|cell
#define PATH_START 1
#define MAX_PATH_LENGTH 15
#define PATH_PUSH(p, c) (((p) << 4) | (uint64_t)(c))

#define LABEL_W 24
#define LABEL_H 14
#define LABEL_STEP_PERCENT 34   // swipe label distance from a cell's center, as a percent of the cell's size
// Case indicator: a small box in the gap between the backspace key's circle and the screen edge
#define INDICATOR_W 6
#define INDICATOR_H 16
#define LABEL_DELAY_MS 200   // how long a path must sit still before the labels move on to the next step

static Window *s_window = NULL;
static Layer *s_canvas_layer;
static AppTimer *s_long_press_timer = NULL;
static bool s_long_press_timer_enabled = false;
static bool s_long_press_timer_used = false;
static CaseMode s_case_mode = 1;
static SwipeInputCallback s_callback = NULL;
static SwipeInputCancelCallback s_cancel_callback = NULL;
static bool s_confirmed = false;
static bool s_closing = false;   // window gone, callback not yet run

// Theme, chosen each time the keyboard is opened
static bool s_light_mode = false;
static GColor color_bg(void)          { return s_light_mode ? GColorWhite : GColorBlack; }
static GColor color_fg(void)          { return s_light_mode ? GColorBlack : GColorWhite; }
static GColor color_label(void)       { return s_light_mode ? GColorBlack : GColorLightGray; }
static GColor color_swipe_label(void) { return GColorDarkGray; }   // readable on both

// Confirmation window state
static Window *s_confirm_window = NULL;
static ScrollLayer *s_confirm_scroll = NULL;
static TextLayer *s_confirm_layer = NULL;
static char s_confirm_text[MAX_TEXT_LEN];

// Grid geometry, worked out once in layout_init() from the percentages above.
// col_edge / row_edge are the cell boundaries (GRID_N + 1 of each), centers are the cell middles.
static int col_edge[GRID_N + 1];
static int row_edge[GRID_N + 1];
static int centers_x[GRID_N];
static int centers_y[GRID_N];

static void layout_init(void) {
  // The main (non-utility) columns and rows share whatever the utility ones leave over
  int main_w = GRID_W - CELL_SIZE * UTIL_W_PERCENT / 100;
  int main_h = GRID_H - CELL_SIZE * UTIL_H_PERCENT / 100;
  for (int k = 0; k < GRID_N; k++) {
    col_edge[k] = k * main_w / (GRID_N - 1);
    row_edge[k] = GRID_TOP + k * main_h / (GRID_N - 1);
  }
  col_edge[GRID_N] = GRID_W;
  row_edge[GRID_N] = GRID_TOP + GRID_H;
  for (int k = 0; k < GRID_N; k++) {
    centers_x[k] = (col_edge[k] + col_edge[k + 1]) / 2;
    centers_y[k] = (row_edge[k] + row_edge[k + 1]) / 2;
  }
}

static int cell_w(int i) { return col_edge[i + 1] - col_edge[i]; }
static int cell_h(int j) { return row_edge[j + 1] - row_edge[j]; }
static int cell_radius(int i, int j) {
  int m = cell_w(i) < cell_h(j) ? cell_w(i) : cell_h(j);
  return m * CIRCLE_PERCENT / 100;
}

// Current touch state. Everything the labels show is derived from this plus s_case_mode.
static int last_cell = -1;
static int path_len = 0;
static uint64_t path_int = PATH_START;

// What the labels are currently showing. This trails the touch state by LABEL_DELAY_MS while
// a finger is down, so quick taps and fast swipes never make the labels flash.
static int disp_last_cell = -1;
static int disp_path_len = 0;
static uint64_t disp_path_int = PATH_START;
static AppTimer *s_label_timer = NULL;

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

// Text to show for a path, or NULL if there is nothing to show.
// Special keys start with \x1B; show the tag that follows it ("_", "BS", "^").
static const char *label_for(uint64_t path) {
  const char *w = glyph_word(dict_lookup(path), s_case_mode);
  if (!w || !w[0]) return NULL;
  if (w[0] == '\x1B') w++;
  return w[0] ? w : NULL;
}

static void draw_text(GContext *ctx, const char *text, GFont font, GRect r) {
  if (!text) return;
  graphics_draw_text(ctx, text, font, r, GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
}

// Labels always describe "what happens if the touch continues from here", so they follow the
// current path P (just the start, when nothing is touched):
//   - the big word in a cell is the glyph for P + cell
//   - the small words around a cell are the glyphs for P + cell + neighbor
// The cell you are currently on is blank (a path never repeats the cell it is on), and nothing
// is shown for steps that would go past MAX_PATH_LENGTH.
static GFont s_big_font;
static GFont s_small_font;

void swipe_input_set_fonts(GFont big, GFont small) {
  s_big_font = big;
  s_small_font = small;
}

static void draw_labels(GContext *ctx) {
  GFont big = s_big_font ? s_big_font : fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD);
  GFont small = s_small_font ? s_small_font : fonts_get_system_font(FONT_KEY_GOTHIC_14);
  //GFont big = fonts_load_custom_font(resource_get_handle(RESOURCE_ID_FONT_CENTERS_24));
  //GFont small = fonts_load_custom_font(resource_get_handle(RESOURCE_ID_FONT_EDGES_16));
  

  bool can_step = disp_path_len + 1 <= MAX_PATH_LENGTH;
  bool can_swipe = disp_path_len + 2 <= MAX_PATH_LENGTH;
  if (!can_step) return;

  for (int j = 0; j < GRID_N; j++) {
    for (int i = 0; i < GRID_N; i++) {
      int cell = j * GRID_N + i;
      if (cell == disp_last_cell) continue;

      uint64_t base = PATH_PUSH(disp_path_int, cell);
      graphics_context_set_text_color(ctx, color_label());
      if (cell == BAR_LABEL_CELL) {
        draw_text(ctx, label_for(base), big, GRect(0, centers_y[j] - 14, BAR_RIGHT_X, 22));
      } else if (!IN_BAR(cell)) {
        draw_text(ctx, label_for(base), big, GRect(centers_x[i] - cell_w(i) / 2, centers_y[j] - 14, cell_w(i), 22));
      }

      // No swipe labels around the space bar cells, they would pile up inside the pill
      if (IN_BAR(cell) || !can_swipe) continue;

      int sx = cell_w(i) * LABEL_STEP_PERCENT / 100;
      int sy = cell_h(j) * LABEL_STEP_PERCENT / 100;
      graphics_context_set_text_color(ctx, color_swipe_label());
      for (int dy = -1; dy <= 1; dy++) {
        for (int dx = -1; dx <= 1; dx++) {
          if (dx == 0 && dy == 0) continue;
          int ti = i + dx, tj = j + dy;
          if (ti < 0 || ti >= GRID_N || tj < 0 || tj >= GRID_N) continue;

          const char *text = label_for(PATH_PUSH(base, tj * GRID_N + ti));
          GRect r = GRect(centers_x[i] + dx * sx - LABEL_W / 2,
                          centers_y[j] + dy * sy - LABEL_H / 2 - 1,
                          LABEL_W, LABEL_H);
          draw_text(ctx, text, small, r);
        }
      }
    }
  }
}

// Shows the case mode as a small box just right of the backspace key, so shift and caps lock
// can't be confused:
//   lowercase (and the number layer)  nothing
//   Capitalized, one-shot             empty box, reverts after the next glyph
//   ALL CAPS, caps lock               filled box, stays until you change it
// Unlike the labels this is never delayed, it always shows the current state.
static void draw_case_indicator(GContext *ctx) {
  if (s_case_mode != CASE_CAP && s_case_mode != CASE_CAPS) return;

  int cx = centers_x[BACKSPACE_CELL % GRID_N];
  int cy = centers_y[BACKSPACE_CELL / GRID_N];
  int rad = cell_radius(BACKSPACE_CELL % GRID_N, BACKSPACE_CELL / GRID_N);
  int bx = cx + rad + 2;
  if (bx + INDICATOR_W > GRID_W - 1) bx = GRID_W - 1 - INDICATOR_W;   // stay on screen if the column is very narrow
  GRect box = GRect(bx, cy - INDICATOR_H / 2, INDICATOR_W, INDICATOR_H);

  graphics_context_set_stroke_color(ctx, color_fg());
  graphics_context_set_stroke_width(ctx, 1);
  if (s_case_mode == CASE_CAPS) {
    graphics_context_set_fill_color(ctx, color_fg());
    graphics_fill_rect(ctx, box, 2, GCornersAll);
  } else {
    graphics_draw_round_rect(ctx, box, 2);
  }
}

// Copy the live touch state into what the labels show, and redraw.
static void show_labels_now(void) {
  disp_last_cell = last_cell;
  disp_path_len = path_len;
  disp_path_int = path_int;
  if (s_canvas_layer) layer_mark_dirty(s_canvas_layer);
}

static void cancel_label_timer(void) {
  if (s_label_timer) {
    app_timer_cancel(s_label_timer);
    s_label_timer = NULL;
  }
}

static void label_timer_handler(void *data) {
  s_label_timer = NULL;   // it has fired, so it must not be cancelled again
  show_labels_now();
}

// The path changed while a finger is down: wait for it to hold still before updating the labels.
// Every new step restarts the wait, so a continuous swipe keeps the old labels until you pause.
static void schedule_label_update(void) {
  cancel_label_timer();
  s_label_timer = app_timer_register(LABEL_DELAY_MS, label_timer_handler, NULL);
}

// Finger lifted: go straight back to the start labels (and pick up any case change).
static void reset_labels(void) {
  cancel_label_timer();
  show_labels_now();
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

static void canvas_update_proc(Layer *layer, GContext *ctx) {
  graphics_context_set_stroke_color(ctx, color_fg());
  graphics_context_set_stroke_width(ctx, 2);
  graphics_draw_line(ctx, GPoint(0, GRID_TOP - 1), GPoint(GRID_W, GRID_TOP - 1));

  graphics_context_set_stroke_width(ctx, 1);
  for (int i = 1; i < GRID_N; i++) {
    int x = col_edge[i];
    // Vertical lines stop above the space bar so C, D and E read as one key
    int bottom = (x < BAR_RIGHT_X) ? row_edge[BAR_ROW] : row_edge[GRID_N];
    graphics_draw_line(ctx, GPoint(x, GRID_TOP), GPoint(x, bottom));
    graphics_draw_line(ctx, GPoint(0, row_edge[i]), GPoint(GRID_W, row_edge[i]));
  }

  for (int j = 0; j < GRID_N; j++) {
    for (int i = 0; i < GRID_N; i++) {
      if (IN_BAR(j * GRID_N + i)) continue;
      //graphics_draw_circle(ctx, GPoint(centers_x[i], centers_y[j]), cell_radius(i, j)-5);
    }
  }

  // The space bar pill: same height as the circles in its row, spanning from the left edge of C's
  // circle to the right edge of E's circle.
  int rb = cell_radius(BAR_FIRST_COL, BAR_ROW);
  int bar_x0 = centers_x[BAR_FIRST_COL] - rb;
  int bar_x1 = centers_x[BAR_LAST_COL] + rb;
  graphics_draw_round_rect(ctx, GRect(bar_x0, centers_y[BAR_ROW] - rb, bar_x1 - bar_x0, 2 * rb + 1), rb);

  draw_case_indicator(ctx);
  draw_labels(ctx);
}

// ---------------------------------------------------------------------------
// Touch handling
// ---------------------------------------------------------------------------

// Returns 0..15, or -1 if in the header / outside
static int identify_cell_precise(int x, int y) {
  if (y < GRID_TOP) return -1;
  int cx = GRID_N - 1, cy = GRID_N - 1;
  for (int i = 1; i < GRID_N; i++) {
    if (x < col_edge[i]) { cx = i - 1; break; }
  }
  for (int j = 1; j < GRID_N; j++) {
    if (y < row_edge[j]) { cy = j - 1; break; }
  }
  return cy * GRID_N + cx;
}

// While dragging, only the circles count as targets. The space bar pill counts as
// one wide target; the cell is picked by which of C, D, E's columns you are over.
static int identify_cell_fuzzy(int x, int y) {
  int rb = cell_radius(BAR_FIRST_COL, BAR_ROW);
  if (abs(y - centers_y[BAR_ROW]) < rb && x > centers_x[BAR_FIRST_COL] - rb && x < centers_x[BAR_LAST_COL] + rb) {
    int col = BAR_FIRST_COL;
    for (int i = BAR_FIRST_COL + 1; i <= BAR_LAST_COL; i++) {
      if (x >= col_edge[i]) col = i;
    }
    return BAR_ROW * GRID_N + col;
  }

  for (int j = 0; j < GRID_N; j++) {
    for (int i = 0; i < GRID_N; i++) {
      if (IN_BAR(j * GRID_N + i)) continue;
      int r = cell_radius(i, j);
      if (abs(x - centers_x[i]) < r && abs(y - centers_y[j]) < r) return j * GRID_N + i;
    }
  }
  return -1;
}

static void long_press_timer_handler(void *data) {
  s_long_press_timer_used = true;
  int cell = (int)(intptr_t)data;
  if (cell == BACKSPACE_CELL) {
    text_area_backspace();
    s_long_press_timer = app_timer_register(200, long_press_timer_handler, data);
  }
}

static void cancel_long_press(void) {
  if (s_long_press_timer_enabled) {
    app_timer_cancel(s_long_press_timer);
    s_long_press_timer_enabled = false;
  }
}

static void touch_handler(const TouchEvent *event, void *context) {
  int cell;
  switch (event->type) {
    case TouchEvent_Touchdown:
      cell = identify_cell_precise(event->x, event->y);
      if (cell == BACKSPACE_CELL) {
        s_long_press_timer = app_timer_register(800, long_press_timer_handler, (void *)(intptr_t)cell);
        s_long_press_timer_enabled = true;
      }
      if (cell >= 0 && cell != last_cell) {
        last_cell = cell;
        path_int = PATH_PUSH(PATH_START, cell);
        path_len = 1;
        schedule_label_update();
      }
      break;

    case TouchEvent_PositionUpdate:
      // Moving off the backspace cell means this is a swipe (e.g. shift), not a hold
      if (s_long_press_timer_enabled && identify_cell_precise(event->x, event->y) != BACKSPACE_CELL) {
        cancel_long_press();
      }

      cell = identify_cell_fuzzy(event->x, event->y);
      if (cell >= 0 && cell != last_cell && path_len < MAX_PATH_LENGTH) {
        cancel_long_press();
        last_cell = cell;
        path_len++;
        path_int = PATH_PUSH(path_int, cell);
        schedule_label_update();
      }
      break;

    case TouchEvent_Liftoff:
      cell = identify_cell_precise(event->x, event->y);
      cancel_long_press();
      if (cell >= 0 && cell != last_cell && path_len < MAX_PATH_LENGTH) {
        last_cell = cell;
        path_len++;
        path_int = PATH_PUSH(path_int, cell);
      }

      if (path_len > 0 && !s_long_press_timer_used) {
        const char *out = glyph_word(dict_lookup(path_int), s_case_mode);
        if (out) {
          bool is_shift = strcmp(out, "\x1B""^") == 0;
          if (s_case_mode == 1 && !is_shift) s_case_mode = 0;
          
          if (out[0] == '\x1B') {
            
            if (is_shift)                     s_case_mode = (s_case_mode + 1) % 3;
            else if (strcmp(out, "\x1B""BS") == 0)      text_area_backspace();
            else if (strcmp(out, "\x1B""->") == 0)      text_area_append("\n");
            else if (out[1] == '_')                     text_area_append(" ");

            else if (out[1] == '#')  {
              if (s_case_mode == 3){
                s_case_mode = 0;
              }  
              else {
                s_case_mode = 3;
              }
            }
            else {
              char to_send[512];
              snprintf(to_send, sizeof(to_send), "%s%s", out + 1, " ");
              text_area_append(to_send);
              s_case_mode = 1;
            }

          }

          else                                   text_area_append(out);
        }
      }

      last_cell = -1;
      path_len = 0;
      path_int = PATH_START;
      s_long_press_timer_used = false;
      reset_labels();
      break;
  }
}

// ---------------------------------------------------------------------------
// Confirmation window
// ---------------------------------------------------------------------------

// Destroying a window from inside its own unload handler is unsafe, so it is deferred.
static void destroy_window_cb(void *data) {
  window_destroy((Window *)data);
}

// Center button on the confirmation screen: accept.
static void confirm_select_click(ClickRecognizerRef recognizer, void *context) {
  s_confirmed = true;
  window_stack_remove(s_confirm_window, false);
  window_stack_remove(s_window, false);
}

static void confirm_click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_SELECT, confirm_select_click);
  window_single_repeating_click_subscribe(BUTTON_ID_UP, 100, scroll_layer_scroll_up_click_handler);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, 100, scroll_layer_scroll_down_click_handler);
}

static void confirm_window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  GRect b = layer_get_bounds(root);
  window_set_background_color(window, color_bg());

  text_area_get_text(s_confirm_text, sizeof(s_confirm_text));

  s_confirm_scroll = scroll_layer_create(b);
  s_confirm_layer = text_layer_create(GRect(4, 0, b.size.w - 8, 20000));
  text_layer_set_font(s_confirm_layer, fonts_get_system_font(FONT_KEY_GOTHIC_24));
  text_layer_set_text(s_confirm_layer, s_confirm_text);
  text_layer_set_text_color(s_confirm_layer, color_fg());
  text_layer_set_background_color(s_confirm_layer, color_bg());
  
  int h = text_layer_get_content_size(s_confirm_layer).h + 8;
  if (h < b.size.h) h = b.size.h;
  text_layer_set_size(s_confirm_layer, GSize(b.size.w - 8, h));
  scroll_layer_set_content_size(s_confirm_scroll, GSize(b.size.w, h));
  scroll_layer_set_shadow_hidden(s_confirm_scroll, true);
  scroll_layer_add_child(s_confirm_scroll, text_layer_get_layer(s_confirm_layer));
  layer_add_child(root, scroll_layer_get_layer(s_confirm_scroll));

  // Context is the scroll layer, which the scroll click handlers expect
  window_set_click_config_provider_with_context(window, confirm_click_config, s_confirm_scroll);
}

static void confirm_window_unload(Window *window) {
  text_layer_destroy(s_confirm_layer);
  scroll_layer_destroy(s_confirm_scroll);
  s_confirm_layer = NULL;
  s_confirm_scroll = NULL;
  s_confirm_window = NULL;
  app_timer_register(0, destroy_window_cb, window);
}

static void open_confirm(void) {
  if (s_confirm_window) return;
  s_confirm_window = window_create();
  window_set_window_handlers(s_confirm_window, (WindowHandlers){
    .load = confirm_window_load,
    .unload = confirm_window_unload,
  });
  window_stack_push(s_confirm_window, true);
}

// ---------------------------------------------------------------------------
// Keyboard window
// ---------------------------------------------------------------------------

static void kb_select_click(ClickRecognizerRef recognizer, void *context) {
  open_confirm();
}

static void kb_click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_SELECT, kb_select_click);
  window_single_repeating_click_subscribe(BUTTON_ID_UP, 100, scroll_layer_scroll_up_click_handler);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, 100, scroll_layer_scroll_down_click_handler);
}

static void window_load(Window *window) {
  layout_init();
  Layer *root = window_get_root_layer(window);
  window_set_background_color(window, color_bg());

  s_canvas_layer = layer_create(layer_get_bounds(root));
  layer_set_update_proc(s_canvas_layer, canvas_update_proc);
  layer_add_child(root, s_canvas_layer);

  text_area_create(window, GRect(0, 0, GRID_W, GRID_TOP), s_light_mode);
  layer_add_child(root, text_area_get_layer());

  // Replaces the scroll-only click config text_area_create set up: select opens the confirmation
  window_set_click_config_provider_with_context(window, kb_click_config, text_area_get_scroll_layer());

  window_set_touch_bridge_disabled(window, true);
}

// The touch service is app-wide, so the keyboard must stop listening while the confirmation
// window is on top, otherwise touches there would type into the hidden keyboard.
static void window_appear(Window *window) {
  touch_service_subscribe(touch_handler, NULL);
}

static void window_disappear(Window *window) {
  touch_service_unsubscribe();
  cancel_long_press();
  last_cell = -1;
  path_len = 0;
  path_int = PATH_START;
  s_long_press_timer_used = false;
  reset_labels();
}

// Runs on the next event loop turn, after all of the keyboard's cleanup, so the app is free to
// resubscribe to touch, push windows or reopen the keyboard.
static void finish_cb(void *data) {
  SwipeInputCallback done = s_callback;
  SwipeInputCancelCallback cancel = s_cancel_callback;
  s_callback = NULL;
  s_cancel_callback = NULL;
  s_closing = false;

  if (s_confirmed) {
    if (done) done(s_confirm_text);
  } else if (cancel) {
    cancel();
  }
}

static void window_unload(Window *window) {
  cancel_long_press();
  cancel_label_timer();
  touch_service_unsubscribe();

  text_area_destroy();
  layer_destroy(s_canvas_layer);
  s_canvas_layer = NULL;
  s_window = NULL;
  s_closing = true;
  app_timer_register(0, finish_cb, NULL);
  app_timer_register(0, destroy_window_cb, window);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

bool swipe_input_open_config(const SwipeInputConfig *config) {
  if (!config || !config->callback) return false;
  if (s_window || s_closing) return false;
  if (!touch_service_is_enabled()) return false;

  s_window = window_create();
  if (!s_window) return false;

  s_callback = config->callback;
  s_cancel_callback = config->on_cancel;
  s_confirmed = false;
  s_light_mode = config->light_mode;
  dict_set_custom(config->custom, config->custom_count);   // NULL, 0 clears any previous one
  text_area_reset(config->initial_text, config->max_length);

  // Reset touch/case state so each opening starts clean. Editing existing text starts lowercase.
  s_case_mode = (config->initial_text && config->initial_text[0]) ? CASE_LOWER : CASE_CAP;
  last_cell = -1;
  path_len = 0;
  path_int = PATH_START;
  disp_last_cell = -1;
  disp_path_len = 0;
  disp_path_int = PATH_START;
  s_long_press_timer_used = false;

  window_set_window_handlers(s_window, (WindowHandlers){
    .load = window_load,
    .appear = window_appear,
    .disappear = window_disappear,
    .unload = window_unload,
  });
  window_stack_push(s_window, true);
  return true;
}

bool swipe_input_open(SwipeInputCallback callback) {
  return swipe_input_open_config(&(SwipeInputConfig){ .callback = callback });
}
