#pragma once

#include <stdbool.h>

// Brings the timeline up to date now and then without showing the app: the watch starts it, and its
// side on the phone does the work.

// Whether this start is one of those. Then only sync_run() may follow, no window.
bool sync_is_due(void);
// Gives the phone time to work, while the watch goes on showing what was there before.
void sync_run(void);
// Plans the next starts, or none if the user doesn't want them.
void sync_schedule(void);
