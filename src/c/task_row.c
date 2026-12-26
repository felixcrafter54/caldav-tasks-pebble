#include "task_row.h"
#include "layout.h"
#include "theme.h"

#define BOX_RADIUS 8

static void prv_draw_box(GContext *ctx, GPoint center, bool done, GColor color, GColor background) {
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, 2);
  if (!done) {
    graphics_draw_circle(ctx, center, BOX_RADIUS);
    return;
  }
  graphics_context_set_fill_color(ctx, color);
  graphics_fill_circle(ctx, center, BOX_RADIUS + 1);
  graphics_context_set_stroke_color(ctx, background);
  graphics_draw_line(ctx, GPoint(center.x - 4, center.y), GPoint(center.x - 1, center.y + 3));
  graphics_draw_line(ctx, GPoint(center.x - 1, center.y + 3), GPoint(center.x + 4, center.y - 3));
}

int16_t task_row_height(const ItemList *list, uint16_t index) {
  uint16_t done, total;
  items_progress(list, index, &done, &total);
  return LAYOUT_ROW_HEIGHT + (total ? LAYOUT_PROGRESS_LINE : 0);
}

void task_row_draw(GContext *ctx, const Layer *cell, const ItemList *list, uint16_t index) {
  const Item *task = &list->items[index];
  const GRect bounds = layer_get_bounds(cell);
  const bool selected = menu_cell_layer_is_highlighted(cell);
  const GColor color = selected ? theme_on_accent() : theme_foreground();
  const GColor background = selected ? theme_accent() : theme_background();
  prv_draw_box(ctx, GPoint(LAYOUT_BOX_X, bounds.size.h / 2), task->done, color, background);

  uint16_t done, total;
  items_progress(list, index, &done, &total);
  const GFont font = fonts_get_system_font(LAYOUT_TASK_FONT);
  GRect area = GRect(LAYOUT_TASK_X, 0, bounds.size.w - LAYOUT_TASK_X - LAYOUT_TASK_RIGHT, 2 * LAYOUT_TASK_LINE);
  const GSize size = graphics_text_layout_get_content_size(task->name, font, area,
                                                           GTextOverflowModeTrailingEllipsis,
                                                           GTextAlignmentLeft);
  const int16_t height = size.h + (total ? LAYOUT_PROGRESS_LINE : 0);
  // The fonts have empty space above the letters
  area.origin.y = (bounds.size.h - height) / 2 - 4;
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, task->name, font, area, GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
  if (total) {
    char progress[16];
    snprintf(progress, sizeof(progress), "%d/%d", done, total);
    area.origin.y += size.h + 1;
    area.size.h = LAYOUT_PROGRESS_LINE + 4;
    graphics_draw_text(ctx, progress, fonts_get_system_font(LAYOUT_PROGRESS_FONT), area,
                       GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
  }
}
