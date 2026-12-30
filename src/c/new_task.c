#include "new_task.h"
#include "notice.h"
#include "phone.h"
#include "settings.h"
#include "strings.h"
#include "tasks_window.h"

static DictationSession *s_session;
static NewTask s_task;
static bool s_saving;

static void prv_save(void) {
  s_saving = true;
  phone_add_task(&s_task);
  tasks_window_saving_changed();
}

static void prv_dictated(DictationSession *session, DictationSessionStatus status, char *text,
                         void *context) {
  // The system has already shown any error
  if (status != DictationSessionStatusSuccess || !text || !text[0] || s_saving) {
    return;
  }
  strncpy(s_task.text, text, sizeof(s_task.text) - 1);
  s_task.id = ((uint32_t)rand() << 16) ^ (uint32_t)rand();
  s_task.time = time(NULL);
  prv_save();
}

void new_task_dictate(uint32_t list_key, uint32_t parent_key) {
  if (s_saving) {
    return;
  }
  if (!s_session) {
    srand(time(NULL));
    s_session = dictation_session_create(NEW_TASK_BYTES, prv_dictated, NULL);
  }
  if (!s_session) {
    notice_show(string_get(StringNoDictation));
    return;
  }
  s_task = (NewTask) { .list_key = list_key, .parent_key = parent_key };
  dictation_session_start(s_session);
}

bool new_task_is_saving(void) {
  return s_saving;
}

void new_task_added(uint32_t task_key) {
  s_saving = false;
  if (settings_vibrate_success()) {
    vibes_short_pulse();
  }
  tasks_window_saving_changed();
  if (s_task.parent_key == NO_PARENT) {
    tasks_window_select_new(s_task.list_key, task_key);
  }
}

void new_task_failed(int code) {
  s_saving = false;
  tasks_window_saving_changed();
  // What was said isn't lost: it can be sent again, under the same id
  char text[224];
  snprintf(text, sizeof(text), "%s\n%s", string_for_failed_change(code), string_get(StringTryAgain));
  notice_show_retry(text, prv_save);
}
