#include "sync.h"
#include <pebble.h>
#include "settings.h"

// When the watch starts the app: this long after a full hour, and as often as the user wants before and
// after that. Matches SECOND in src/pkjs/sync.js, by which the phone tells such a start.
#define SECOND (37 * 60)
// How far another app's start may push it back. Two can't be within the same minute.
#define MAX_SHIFT_MIN 5
#define STARTS 8 // as many as an app may plan, so that it goes on after the watch was off for a while
#define WAIT_MS 8000 // see RETURN_MS in src/pkjs/sync.js

bool sync_is_due(void) {
  return launch_reason() == APP_LAUNCH_WAKEUP;
}

void sync_run(void) {
  if (settings_sync_minutes() && connection_service_peek_pebble_app_connection()) {
    // Messages would need the event loop, and that a window. So the phone can't say when it is done, and
    // this can't notice when the phone opens the app that was open before: the watch waits three seconds
    // for this one to end then, and takes it for a crash if it doesn't. The phone counts on this time.
    psleep(WAIT_MS);
  }
  // Now the watch goes to the app the phone wants, or else to the watchface or the launcher, wherever the user
  // came from. Setting an exit reason would keep it from the former.
}

void sync_schedule(void) {
  wakeup_cancel_all();
  const int period = settings_sync_minutes() * SECONDS_PER_MINUTE;
  if (!period) {
    return;
  }
  const time_t now = time(NULL);
  time_t next = now - now % period + SECOND % period;
  if (next < now + 2 * SECONDS_PER_MINUTE) {
    next += period;
  }
  for (int i = 0; i < STARTS; i++) {
    for (int shift = 0; shift <= MAX_SHIFT_MIN; shift++) {
      const time_t at = next + i * period + shift * SECONDS_PER_MINUTE;
      if (wakeup_schedule(at, 0, false) != E_RANGE) {
        break;
      }
    }
  }
}
