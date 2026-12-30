#include "phone.h"
#include "settings.h"
#include "strings.h"
#include "theme.h"

#define INBOX_BYTES 1200 // for MAX_DATA in src/pkjs/index.js, plus the other fields
#define OUTBOX_BYTES (NEW_TASK_BYTES + 80)
#define TIMEOUT_MS 30000
#define RETRY_MS 1000
#define CHANGE_TIMEOUT_S 40
#define MAX_CHANGES 16

static PhoneHandlers s_handlers;

// What the app is waiting for
static bool s_waiting;
static View s_view;
static uint32_t s_list_key;
static bool s_request_unsent;
static bool s_from_phone_unsent;
static AppTimer *s_timeout;

// What was changed about tasks on the watch, until the phone says how it went. Oldest first.
typedef struct {
  uint32_t list_key;
  uint32_t task_key;
  TaskField field;
  bool value;
  bool sent;
  time_t since;
} Change;
static Change s_changes[MAX_CHANGES];
static int s_change_count;
static AppTimer *s_change_timer;

// The task whose full name is wanted
static bool s_text_wanted;
static bool s_text_unsent;
static uint32_t s_text_list_key;
static uint32_t s_text_task_key;

// The task being added
static const NewTask *s_new_task;
static bool s_new_task_unsent;
static time_t s_new_task_since;

static bool s_sending; // a message is on its way to the phone
static AppTimer *s_retry;

// What is being transferred
static bool s_receiving;
static View s_incoming_view;
static uint32_t s_incoming_key;
static ItemList s_incoming;

static void prv_cancel(AppTimer **timer) {
  if (*timer) {
    app_timer_cancel(*timer);
    *timer = NULL;
  }
}

static void prv_stop_waiting(void) {
  if (s_waiting) {
    s_waiting = false;
    app_comm_set_sniff_interval(SNIFF_INTERVAL_NORMAL);
  }
  prv_cancel(&s_timeout);
  s_request_unsent = false;
}

static void prv_timed_out(void *context) {
  s_timeout = NULL;
  prv_stop_waiting();
  s_handlers.timed_out(s_view, s_list_key);
}

static void prv_send_next(void);

static void prv_retry(void *context) {
  s_retry = NULL;
  prv_send_next();
}

static void prv_retry_later(void) {
  if (!s_retry) {
    s_retry = app_timer_register(RETRY_MS, prv_retry, NULL);
  }
}

static int prv_find_change(uint32_t list_key, uint32_t task_key, TaskField field) {
  for (int i = 0; i < s_change_count; i++) {
    if (s_changes[i].task_key == task_key && s_changes[i].list_key == list_key && s_changes[i].field == field) {
      return i;
    }
  }
  return -1;
}

static void prv_remove_change(int index) {
  s_change_count--;
  memmove(&s_changes[index], &s_changes[index + 1], (s_change_count - index) * sizeof(Change));
}

static Change *prv_unsent_change(void) {
  for (int i = 0; i < s_change_count; i++) {
    if (!s_changes[i].sent) {
      return &s_changes[i];
    }
  }
  return NULL;
}

// Puts what is most urgent into the message and returns where to note that it was sent. NULL if
// there is nothing to send; then message isn't touched and may be NULL.
static bool *prv_write_next(DictionaryIterator *message, bool *sent_value) {
  Change *change = prv_unsent_change();
  *sent_value = false; // for the "unsent" flags
  if (s_from_phone_unsent) {
    if (message) {
      dict_write_uint8(message, MESSAGE_KEY_FROM_PHONE, 1);
    }
    return &s_from_phone_unsent;
  }
  if (s_waiting && s_request_unsent) {
    if (message && s_view != ViewLists) {
      dict_write_int32(message, MESSAGE_KEY_OPEN_LIST, (int32_t)s_list_key);
      dict_write_uint8(message, MESSAGE_KEY_VIEW, s_view);
    } else if (message) {
      dict_write_uint8(message, MESSAGE_KEY_RELOAD, 1);
    }
    return &s_request_unsent;
  }
  if (change) {
    if (message) {
      dict_write_int32(message, MESSAGE_KEY_TASK, (int32_t)change->task_key);
      dict_write_int32(message, MESSAGE_KEY_LIST, (int32_t)change->list_key);
      dict_write_uint8(message, MESSAGE_KEY_FIELD, change->field);
      dict_write_uint8(message, MESSAGE_KEY_VALUE, change->value);
    }
    *sent_value = true;
    return &change->sent;
  }
  if (s_new_task && s_new_task_unsent) {
    if (message) {
      dict_write_cstring(message, MESSAGE_KEY_ADD_TASK, s_new_task->text);
      dict_write_int32(message, MESSAGE_KEY_LIST, (int32_t)s_new_task->list_key);
      if (s_new_task->parent_key != NO_PARENT) {
        dict_write_int32(message, MESSAGE_KEY_PARENT, (int32_t)s_new_task->parent_key);
      }
      dict_write_int32(message, MESSAGE_KEY_REQUEST, (int32_t)s_new_task->id);
      dict_write_int32(message, MESSAGE_KEY_TIME, (int32_t)s_new_task->time);
    }
    return &s_new_task_unsent;
  }
  if (s_text_wanted && s_text_unsent) {
    if (message) {
      dict_write_int32(message, MESSAGE_KEY_GET_TEXT, (int32_t)s_text_task_key);
      dict_write_int32(message, MESSAGE_KEY_LIST, (int32_t)s_text_list_key);
    }
    return &s_text_unsent;
  }
  return NULL;
}

static void prv_send_next(void) {
  bool sent_value;
  if (s_sending || !prv_write_next(NULL, &sent_value)) {
    return;
  }
  DictionaryIterator *message;
  if (app_message_outbox_begin(&message) != APP_MSG_OK) {
    prv_retry_later();
    return;
  }
  bool *flag = prv_write_next(message, &sent_value);
  if (app_message_outbox_send() != APP_MSG_OK) {
    prv_retry_later();
    return;
  }
  s_sending = true;
  *flag = sent_value;
}

static void prv_outbox_sent(DictionaryIterator *message, void *context) {
  s_sending = false;
  prv_send_next();
}

static void prv_outbox_failed(DictionaryIterator *message, AppMessageResult reason, void *context) {
  s_sending = false;
  const Tuple *task = dict_find(message, MESSAGE_KEY_TASK);
  if (task) {
    const int index = prv_find_change(dict_find(message, MESSAGE_KEY_LIST)->value->int32, task->value->int32,
                                      dict_find(message, MESSAGE_KEY_FIELD)->value->uint8);
    if (index >= 0) {
      s_changes[index].sent = false;
    }
  } else if (dict_find(message, MESSAGE_KEY_ADD_TASK)) {
    s_new_task_unsent = true;
  } else if (dict_find(message, MESSAGE_KEY_GET_TEXT)) {
    s_text_unsent = true;
  } else if (dict_find(message, MESSAGE_KEY_FROM_PHONE)) {
    s_from_phone_unsent = true;
  } else {
    s_request_unsent = true;
  }
  prv_retry_later();
}

// Gives up on changes the phone hasn't answered for too long
static void prv_check_changes(void *context) {
  s_change_timer = NULL;
  const time_t now = time(NULL);
  while (s_change_count > 0 && now - s_changes[0].since >= CHANGE_TIMEOUT_S) {
    const Change change = s_changes[0];
    prv_remove_change(0);
    s_handlers.change_failed(change.list_key, change.task_key, change.field, change.value, CHANGE_TIMED_OUT);
  }
  if (s_new_task && now - s_new_task_since >= CHANGE_TIMEOUT_S) {
    s_new_task = NULL;
    s_handlers.add_failed(CHANGE_TIMED_OUT);
  }
  if ((s_change_count > 0 || s_new_task) && !s_change_timer) {
    s_change_timer = app_timer_register(1000, prv_check_changes, NULL);
  }
}

static void prv_watch_changes(void) {
  if (!s_change_timer) {
    s_change_timer = app_timer_register(1000, prv_check_changes, NULL);
  }
}

void phone_add_task(const NewTask *task) {
  s_new_task = task;
  s_new_task_unsent = true;
  s_new_task_since = time(NULL);
  prv_watch_changes();
  prv_send_next();
}

void phone_request_text(uint32_t list_key, uint32_t task_key) {
  s_text_wanted = true;
  s_text_unsent = true;
  s_text_list_key = list_key;
  s_text_task_key = task_key;
  prv_send_next();
}

void phone_cancel_text(void) {
  s_text_wanted = false;
}

bool phone_change(uint32_t list_key, uint32_t task_key, TaskField field, bool value) {
  const int index = prv_find_change(list_key, task_key, field);
  if (index >= 0) {
    prv_remove_change(index); // the new one goes to the end, so that the oldest stays first
  } else if (s_change_count == MAX_CHANGES) {
    return false;
  }
  s_changes[s_change_count++] = (Change) {
    .list_key = list_key, .task_key = task_key, .field = field, .value = value, .since = time(NULL),
  };
  prv_watch_changes();
  prv_send_next();
  return true;
}

void phone_apply_changes(uint32_t list_key, Item *task) {
  for (int i = 0; i < s_change_count; i++) {
    if (s_changes[i].task_key == task->key && s_changes[i].list_key == list_key) {
      *item_field(task, s_changes[i].field) = s_changes[i].value;
    }
  }
}

static void prv_start_waiting(View view, uint32_t list_key) {
  prv_stop_waiting();
  s_waiting = true;
  s_view = view;
  s_list_key = list_key;
  s_timeout = app_timer_register(TIMEOUT_MS, prv_timed_out, NULL);
  // Faster Bluetooth until the answer is there
  app_comm_set_sniff_interval(SNIFF_INTERVAL_REDUCED);
}

void phone_expect_lists(void) {
  prv_start_waiting(ViewLists, 0);
}

void phone_request_lists(void) {
  prv_start_waiting(ViewLists, 0);
  s_request_unsent = true;
  prv_send_next();
}

void phone_request_tasks(View view, uint32_t list_key) {
  prv_start_waiting(view, list_key);
  s_request_unsent = true;
  prv_send_next();
}

static int32_t prv_int(DictionaryIterator *message, uint32_t key) {
  const Tuple *tuple = dict_find(message, key);
  return tuple ? tuple->value->int32 : 0;
}

static void prv_discard_incoming(void) {
  items_free(&s_incoming);
  s_receiving = false;
}

static void prv_answered(View view, uint32_t list_key) {
  if (s_waiting && s_view == view && s_list_key == list_key) {
    prv_stop_waiting();
  }
}

static void prv_inbox_received(DictionaryIterator *message, void *context) {
  if (dict_find(message, MESSAGE_KEY_READY)) {
    // The Pebble app starts an app it has just installed. Only the watch knows how it was started.
    s_from_phone_unsent = launch_reason() == APP_LAUNCH_PHONE;
    // Whatever was sent before the phone's side was running got lost
    s_text_unsent = true;
    s_new_task_unsent = true;
    s_request_unsent = s_waiting && s_view != ViewLists;
    for (int i = 0; i < s_change_count; i++) {
      s_changes[i].sent = false;
    }
    prv_send_next();
    return;
  }

  const Tuple *request = dict_find(message, MESSAGE_KEY_REQUEST);
  if (request) {
    if (s_new_task && s_new_task->id == request->value->uint32) {
      s_new_task = NULL;
      if (dict_find(message, MESSAGE_KEY_ERROR)) {
        s_handlers.add_failed(prv_int(message, MESSAGE_KEY_ERROR));
      } else {
        s_handlers.added(prv_int(message, MESSAGE_KEY_TASK));
      }
    }
    return;
  }

  const Tuple *text = dict_find(message, MESSAGE_KEY_TEXT);
  if (text) {
    const uint32_t task_key = prv_int(message, MESSAGE_KEY_TASK);
    if (s_text_wanted && task_key == s_text_task_key) {
      s_text_wanted = false;
      s_handlers.text(task_key, text->value->cstring);
    }
    return;
  }

  if (dict_find(message, MESSAGE_KEY_TASK)) {
    const uint32_t list_key = prv_int(message, MESSAGE_KEY_LIST);
    const uint32_t task_key = prv_int(message, MESSAGE_KEY_TASK);
    const TaskField field = prv_int(message, MESSAGE_KEY_FIELD);
    const bool value = prv_int(message, MESSAGE_KEY_VALUE) != 0;
    const int index = prv_find_change(list_key, task_key, field);
    // Otherwise it was changed again since, and that answer is still to come
    if (index >= 0 && s_changes[index].value == value) {
      prv_remove_change(index);
      if (dict_find(message, MESSAGE_KEY_ERROR)) {
        s_handlers.change_failed(list_key, task_key, field, value, prv_int(message, MESSAGE_KEY_ERROR));
      }
    }
    return;
  }

  if (dict_find(message, MESSAGE_KEY_TOUCH)) {
    const Settings settings = {
      .start_list = prv_int(message, MESSAGE_KEY_START_LIST),
      .touch = prv_int(message, MESSAGE_KEY_TOUCH) != 0,
      .vibration = prv_int(message, MESSAGE_KEY_VIBRATION),
      .sync_minutes = prv_int(message, MESSAGE_KEY_SYNC_MINUTES),
      .smart_lists = prv_int(message, MESSAGE_KEY_SMART_LISTS),
      .sync_at = prv_int(message, MESSAGE_KEY_SYNC_AT),
      .groups = prv_int(message, MESSAGE_KEY_GROUPS) != 0,
      .keyboard = prv_int(message, MESSAGE_KEY_KEYBOARD),
    };
    if (settings_set(settings)) {
      s_handlers.settings_changed();
    }
    return;
  }

  if (dict_find(message, MESSAGE_KEY_ACCENT)) {
    const Theme theme = {
      .mode = prv_int(message, MESSAGE_KEY_DARK_MODE),
      .accent = prv_int(message, MESSAGE_KEY_ACCENT),
      .start = prv_int(message, MESSAGE_KEY_DARK_START),
      .end = prv_int(message, MESSAGE_KEY_DARK_END),
    };
    if (theme_set(theme)) {
      s_handlers.theme_changed();
    }
    return;
  }

  if (dict_find(message, MESSAGE_KEY_ERROR)) {
    const View view = prv_int(message, MESSAGE_KEY_VIEW);
    const uint32_t list_key = prv_int(message, MESSAGE_KEY_LIST);
    prv_discard_incoming();
    prv_answered(view, list_key);
    s_handlers.error(view, list_key, prv_int(message, MESSAGE_KEY_ERROR));
    return;
  }

  if (dict_find(message, MESSAGE_KEY_COUNT)) {
    const int32_t count = prv_int(message, MESSAGE_KEY_COUNT);
    prv_discard_incoming();
    s_incoming_view = prv_int(message, MESSAGE_KEY_VIEW);
    s_incoming_key = prv_int(message, MESSAGE_KEY_LIST);
    s_receiving = count >= 0 && count <= MAX_ITEMS && items_init(&s_incoming, count);
    return;
  }

  if (!s_receiving) {
    return;
  }

  const Tuple *data = dict_find(message, MESSAGE_KEY_DATA);
  if (data) {
    const int32_t index = prv_int(message, MESSAGE_KEY_INDEX);
    if (index < s_incoming.count) {
      return; // sent twice, because the acknowledgement got lost
    }
    if (index > s_incoming.count || !items_unpack(&s_incoming, data->value->data, data->length)) {
      prv_discard_incoming();
    }
    return;
  }

  // Only a complete transfer counts
  if (dict_find(message, MESSAGE_KEY_DONE) && s_incoming.count == s_incoming.capacity) {
    ItemList list = s_incoming;
    list.more = prv_int(message, MESSAGE_KEY_MORE) != 0;
    s_incoming = (ItemList) { 0 };
    s_receiving = false;
    prv_answered(s_incoming_view, s_incoming_key);
    s_handlers.items(s_incoming_view, s_incoming_key, list);
  }
}

void phone_init(PhoneHandlers handlers) {
  s_handlers = handlers;
  app_message_register_inbox_received(prv_inbox_received);
  app_message_register_outbox_sent(prv_outbox_sent);
  app_message_register_outbox_failed(prv_outbox_failed);
  app_message_open(INBOX_BYTES, OUTBOX_BYTES);
}

void phone_deinit(void) {
  app_message_deregister_callbacks();
  prv_stop_waiting();
  prv_cancel(&s_retry);
  prv_cancel(&s_change_timer);
  prv_discard_incoming();
}
