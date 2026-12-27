#include "smart_row.h"
#include "layout.h"
#include "theme.h"

#define ICON_RADIUS PBL_IF_COLOR_ELSE(11, 9)
#define ICON_GAP 8 // between the symbol and the name

static void prv_draw_star(GContext *ctx, GPoint center, bool filled) {
  GPoint points[10];
  for (int i = 0; i < 10; i++) {
    const int32_t angle = TRIG_MAX_ANGLE * i / 10;
    const int32_t radius = i % 2 ? ICON_RADIUS * 9 / 20 : ICON_RADIUS;
    points[i] = GPoint(center.x + sin_lookup(angle) * radius / TRIG_MAX_RATIO,
                       center.y - cos_lookup(angle) * radius / TRIG_MAX_RATIO);
  }
  GPath path = { .num_points = 10, .points = points };
  if (filled) {
    gpath_draw_filled(ctx, &path);
  }
  gpath_draw_outline(ctx, &path);
}

static void prv_draw_sun(GContext *ctx, GPoint center, bool filled) {
  if (filled) {
    graphics_fill_circle(ctx, center, ICON_RADIUS / 2);
  } else {
    graphics_draw_circle(ctx, center, ICON_RADIUS / 2 - 1);
  }
  for (int i = 0; i < 8; i++) {
    const int32_t angle = TRIG_MAX_ANGLE * i / 8;
    const int32_t x = sin_lookup(angle);
    const int32_t y = cos_lookup(angle);
    const int16_t from = ICON_RADIUS / 2 + 3;
    graphics_draw_line(ctx, GPoint(center.x + x * from / TRIG_MAX_RATIO, center.y + y * from / TRIG_MAX_RATIO),
                       GPoint(center.x + x * ICON_RADIUS / TRIG_MAX_RATIO, center.y + y * ICON_RADIUS / TRIG_MAX_RATIO));
  }
}

void smart_row_draw(GContext *ctx, const Layer *cell, SmartIcon icon, bool filled, const char *name) {
  const GRect bounds = layer_get_bounds(cell);
  const GColor color = menu_cell_layer_is_highlighted(cell) ? theme_on_accent() : theme_foreground();
  const GFont font = fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD);
  const int16_t icon_width = 2 * ICON_RADIUS + ICON_GAP;
  GRect area = GRect(LAYOUT_MARGIN, 0, bounds.size.w - 2 * LAYOUT_MARGIN - icon_width, 30);
  const GSize size = graphics_text_layout_get_content_size(name, font, area, GTextOverflowModeTrailingEllipsis,
                                                           GTextAlignmentLeft);
  // On a round watch the symbol and the name are centered together, like the names of the other lists
  const int16_t left = PBL_IF_ROUND_ELSE((bounds.size.w - icon_width - size.w) / 2, LAYOUT_MARGIN);
  graphics_context_set_fill_color(ctx, color);
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, 2); // with 1, the tips of the filled star have gaps
  const GPoint center = GPoint(left + ICON_RADIUS, bounds.size.h / 2);
  if (icon == SmartIconStar) {
    prv_draw_star(ctx, center, filled);
  } else {
    prv_draw_sun(ctx, center, filled);
  }
  area.origin = GPoint(left + icon_width, (bounds.size.h - size.h) / 2 - 4);
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, name, font, area, GTextOverflowModeTrailingEllipsis, GTextAlignmentLeft, NULL);
}
