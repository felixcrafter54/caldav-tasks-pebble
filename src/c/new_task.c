#include "new_task.h"
#include "keyboard.h"
#include "layout.h"
#include "notice.h"
#include "phone.h"
#include "settings.h"
#include "strings.h"
#include "tasks_window.h"
#include "theme.h"

#define ICON_WIDTH 24
#define ICON_HEIGHT 16
#define ICON_AREA 44 // at the right of the row, for a finger

static DictationSession *s_session;
static NewTask s_task;
static bool s_saving;

static void prv_save(void) {
  s_saving = true;
  phone_add_task(&s_task);
  tasks_window_redraw();
}

static void prv_save_text(const char *text) {
  strncpy(s_task.text, text, sizeof(s_task.text) - 1);
  s_task.id = ((uint32_t)rand() << 16) ^ (uint32_t)rand();
  s_task.time = time(NULL);
  prv_save();
}

static void prv_dictated(DictationSession *session, DictationSessionStatus status, char *text,
                         void *context) {
  // The system has already shown any error
  if (status != DictationSessionStatusSuccess || !text || !text[0] || s_saving) {
    return;
  }
  prv_save_text(text);
}

static void prv_dictate(void) {
  if (!s_session) {
    s_session = dictation_session_create(NEW_TASK_BYTES, prv_dictated, NULL);
  }
  if (!s_session) {
    notice_show(string_get(StringNoDictation));
    return;
  }
  dictation_session_start(s_session);
}

static void prv_type(void) {
  if (!keyboard_open(NEW_TASK_BYTES - 1, prv_save_text)) {
    prv_dictate();
  }
}

// What the user chose, as far as this watch can do it
static KeyboardUse prv_keyboard_use(void) {
  const KeyboardUse use = settings_keyboard();
  return use != KeyboardOff && keyboard_is_available() ? use : KeyboardOff;
}

// Set by the menu's actions, which do nothing else: the next window comes once the menu is gone
static void (*s_chosen)(void);

static void prv_choose(ActionMenu *menu, const ActionMenuItem *item, void *context) {
  s_chosen = action_menu_item_get_action_data(item);
}

static void prv_menu_closed(ActionMenu *menu, const ActionMenuItem *item, void *context) {
  action_menu_hierarchy_destroy(action_menu_get_root_level(menu), NULL, NULL);
  if (s_chosen) {
    s_chosen();
  }
}

static void prv_ask(void) {
  s_chosen = NULL;
  ActionMenuLevel *level = action_menu_level_create(2);
  action_menu_level_add_action(level, string_get(StringVoice), prv_choose, prv_dictate);
  action_menu_level_add_action(level, string_get(StringKeyboard), prv_choose, prv_type);
  action_menu_open(&(ActionMenuConfig) {
    .root_level = level,
    .colors = { .background = theme_accent(), .foreground = theme_on_accent() },
    .did_close = prv_menu_closed,
    .align = ActionMenuAlignCenter,
  });
}

void new_task_start(uint32_t list_key, uint32_t parent_key, NewTaskHow how) {
  const KeyboardUse use = prv_keyboard_use();
  if (s_saving || (use == KeyboardOff && how == NewTaskHold)) {
    return;
  }
  srand(time(NULL));
  s_task = (NewTask) { .list_key = list_key, .parent_key = parent_key };
  if (use == KeyboardAsk) {
    prv_ask();
  } else if (use != KeyboardOff && (use == KeyboardOnPress) == (how == NewTaskPress)) {
    prv_type();
  } else {
    prv_dictate();
  }
}

void new_task_tapped(uint32_t list_key, uint32_t parent_key) {
  const KeyboardUse use = prv_keyboard_use();
  const bool on_icon = (use == KeyboardOnHold || use == KeyboardOnPress) && page_tapped_right_of(PBL_DISPLAY_WIDTH - ICON_AREA);
  new_task_start(list_key, parent_key, on_icon ? NewTaskHold : NewTaskPress);
}

static void prv_draw_keyboard(GContext *ctx, GPoint center) {
  const GRect frame = GRect(center.x - ICON_WIDTH / 2, center.y - ICON_HEIGHT / 2, ICON_WIDTH, ICON_HEIGHT);
  graphics_draw_round_rect(ctx, frame, 3);
  for (int16_t row = 0; row < 2; row++) {
    for (int16_t key = 0; key < 4; key++) {
      graphics_fill_rect(ctx, GRect(frame.origin.x + 4 + key * 5, frame.origin.y + 4 + row * 4, 2, 2), 0, GCornerNone);
    }
  }
  graphics_fill_rect(ctx, GRect(center.x - 5, frame.origin.y + ICON_HEIGHT - 4, 10, 2), 0, GCornerNone);
}

static void prv_draw_microphone(GContext *ctx, GPoint center) {
  graphics_fill_rect(ctx, GRect(center.x - 3, center.y - 10, 7, 12), 3, GCornersAll);
  graphics_draw_arc(ctx, GRect(center.x - 6, center.y - 7, 13, 13), GOvalScaleModeFitCircle, DEG_TO_TRIGANGLE(90),
                    DEG_TO_TRIGANGLE(270));
  graphics_draw_line(ctx, GPoint(center.x, center.y + 6), GPoint(center.x, center.y + 9));
  graphics_draw_line(ctx, GPoint(center.x - 4, center.y + 9), GPoint(center.x + 4, center.y + 9));
}

void new_task_draw_row(GContext *ctx, const Layer *cell, const char *name) {
  const KeyboardUse use = prv_keyboard_use();
  if (s_saving || (use != KeyboardOnHold && use != KeyboardOnPress)) {
    menu_cell_basic_draw(ctx, cell, s_saving ? string_get(StringSaving) : name, NULL, NULL);
    return;
  }
  // The other way is on the row too: what to hold Select for, and a symbol to tap
  const GRect bounds = layer_get_bounds(cell);
  const GColor color = menu_cell_layer_is_highlighted(cell) ? theme_on_accent() : theme_foreground();
  const int16_t top = (bounds.size.h - 42) / 2 - 5;
  GRect area = GRect(LAYOUT_MARGIN, top, bounds.size.w - LAYOUT_MARGIN - ICON_AREA, 28);
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, name, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD), area,
                     GTextOverflowModeTrailingEllipsis, LAYOUT_ALIGNMENT, NULL);
  area.origin.y += 25;
  area.size.h = 22;
  graphics_draw_text(ctx, string_get(use == KeyboardOnHold ? StringHoldForKeyboard : StringHoldForVoice),
                     fonts_get_system_font(FONT_KEY_GOTHIC_18), area, GTextOverflowModeTrailingEllipsis,
                     LAYOUT_ALIGNMENT, NULL);
  const GPoint center = GPoint(bounds.size.w - ICON_AREA / 2, bounds.size.h / 2);
  graphics_context_set_stroke_color(ctx, color);
  graphics_context_set_stroke_width(ctx, 1);
  graphics_context_set_fill_color(ctx, color);
  (use == KeyboardOnHold ? prv_draw_keyboard : prv_draw_microphone)(ctx, center);
}

bool new_task_is_saving(void) {
  return s_saving;
}

void new_task_added(uint32_t task_key) {
  s_saving = false;
  if (settings_vibrate_success()) {
    vibes_short_pulse();
  }
  tasks_window_redraw();
  if (s_task.parent_key == NO_PARENT) {
    tasks_window_select_new(s_task.list_key, task_key);
  }
}

void new_task_failed(int code) {
  s_saving = false;
  tasks_window_redraw();
  // What was said isn't lost: it can be sent again, under the same id
  char text[224];
  snprintf(text, sizeof(text), "%s\n%s", string_for_failed_change(code), string_get(StringTryAgain));
  notice_show_retry(text, prv_save);
}
