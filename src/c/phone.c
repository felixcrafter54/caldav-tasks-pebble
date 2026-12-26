#include "phone.h"
#include "theme.h"

#define INBOX_BYTES 1200 // for MAX_DATA in src/pkjs/index.js, plus the other fields
#define OUTBOX_BYTES 64
#define TIMEOUT_MS 30000
#define RETRY_MS 1000

static PhoneHandlers s_handlers;

// What the app is waiting for
static bool s_waiting;
static View s_view;
static uint32_t s_list_key;
static AppTimer *s_timeout;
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
  prv_cancel(&s_retry);
}

static void prv_timed_out(void *context) {
  s_timeout = NULL;
  prv_stop_waiting();
  s_handlers.timed_out(s_view, s_list_key);
}

static void prv_send_request(void *context);

static void prv_retry_later(void) {
  if (s_waiting && !s_retry) {
    s_retry = app_timer_register(RETRY_MS, prv_send_request, NULL);
  }
}

static void prv_send_request(void *context) {
  s_retry = NULL;
  DictionaryIterator *message;
  if (app_message_outbox_begin(&message) != APP_MSG_OK) {
    prv_retry_later();
    return;
  }
  if (s_view == ViewTasks) {
    dict_write_int32(message, MESSAGE_KEY_OPEN_LIST, (int32_t)s_list_key);
  } else {
    dict_write_uint8(message, MESSAGE_KEY_RELOAD, 1);
  }
  if (app_message_outbox_send() != APP_MSG_OK) {
    prv_retry_later();
  }
}

static void prv_outbox_failed(DictionaryIterator *message, AppMessageResult reason, void *context) {
  prv_retry_later();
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
  prv_send_request(NULL);
}

void phone_request_tasks(uint32_t list_key) {
  prv_start_waiting(ViewTasks, list_key);
  prv_send_request(NULL);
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
    // A request from before the phone's side was running got lost
    if (s_waiting && s_view == ViewTasks) {
      prv_send_request(NULL);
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
  app_message_register_outbox_failed(prv_outbox_failed);
  app_message_open(INBOX_BYTES, OUTBOX_BYTES);
}

void phone_deinit(void) {
  app_message_deregister_callbacks();
  prv_stop_waiting();
  prv_discard_incoming();
}
