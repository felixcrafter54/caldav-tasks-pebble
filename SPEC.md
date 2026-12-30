# CalDAV Tasks for Pebble: Specification

## Goal
A watchapp for the Pebble Round 2 (`gabbro`), Pebble Time 2 (`emery`) and Pebble 2 Duo (`flint`) that shows and edits CalDAV task lists (VTODO) with
subtasks. Server: Radicale, reachable over HTTPS with a valid certificate, or over HTTP if the user agrees to it.
Phone: Android (Pebble app). To be published in the Pebble appstore.

The name is "CalDAV Tasks": the app and its plugin are for any CalDAV server and any task app, not
only for TickDone.

The functional model is TickDone (`../tickdone`): `TICKDONE_MOBILE_SPEC.md`,
`lib/services/caldav_service.dart`, `lib/models/aufgabe.dart`, `lib/services/vtodo_patch.dart`,
and the tests in `test/`.

## Languages
- The repository is in English: code, comments, documentation, commit messages.
- The app is in German and English. The watch follows the watch's language, the settings page the
  phone's. Any other language gets English.
- The plugin and PebbleKit JS pass codes; only the watch and the settings page hold texts. The one
  exception is the action on a pin, which the app has no part in: `texts.js` has it, in the watch's language,
  which PebbleKit JS notes in `localStorage` (`language`).

## Structure
Plugin and watchapp are in one `.pbw` from the start (one UUID, one store entry).
Needs SDK 4.44+, pebble-tool 5.1.0+ and the Pebble app 2.0.0+.
Guide: https://developer.repebble.com/guides/plugins/preview.md (read it completely first).

- `src/plugin/` (the `pebble.plugin` block in `package.json`): all of the CalDAV logic. `wscript`
  combines it into `plugin.js`, because the SDK doesn't resolve `require()` in a plugin.
  - `caldav.js`: PROPFIND, REPORT, PUT over `fetch`.
  - `xml.js`: reads WebDAV responses.
  - `vtodo.js`: parsing and lossless patching, without Pebble APIs, testable with Node.
  - `due.js`: when a task is due, also without Pebble APIs.
  - `pins.js`: the pins in the timeline, and a note of them in `localStorage` (`pins`).
  - `texts.js`: the few texts the phone puts on the watch for the plugin.
  - No WebView APIs (no DOMParser) and no timers (`setTimeout` fails on the phone, not in the emulator). The plugin starts fresh for every request, so no state in
    variables.
- `config.html` (`configPage`): server URL, user, app password, and the settings below. No Clay.
  Credentials only in `Pebble.secureStorage`.
- `src/pkjs/`: only a go-between. Subscribes to the pbw's own plugin (its UUID as `plugin`), invokes
  its actions and talks to the watch over AppMessage.
- `src/c/`: the user interface. Knows neither CalDAV nor iCalendar.
- No server of our own in between.

## Plugin interface
Sources (category `tasks`):
- `tasks/list`: `name`; `instanceId` = path of the collection.
- `tasks/status`: `state` = `OK` or the last error code, `time` = when it was set (ms). Needed because an error of a source doesn't
  reliably reach its subscribers.
- `tasks/task`: tasks of the selected list: `name`, `done`, `parentId` (empty for root tasks),
  `listId`, `order` (left out if the task has none); `instanceId` = UID. At most 200 instances: leave
  out completed root tasks, deliver all subtasks of open tasks, each after its parent. A task whose
  parent isn't in the list counts as a root task.
- `tasks/completed`: the same for the root tasks of the selected list that were completed last (by
  COMPLETED, else LAST-MODIFIED), latest first, at most 50, with their subtasks.

Both also have `favorite`, `myDay` (marked for today) and, if My Day is on, `dueToday`, each only where it is true.
`categories` has the names of the task's categories, one per line, without those that stand for a favorite or My
Day. It is left out if there are none.

If a smart list is selected (see below), both also have `smartList`, its id, and `listId` is the list
each task belongs to.

Subscriptions can't pass parameters at present, so the list is selected with an action.

Actions:
- `select_list { listId }`: a list, or `my-day` or `favorites` if that is turned on.
- `set_done { uid, done, listId? }` (the selected list if there is no `listId`). If it fails, the message is
  the error code alone. After completing, the result has a `text`, which the watch shows for a pin's action.
- `set_mark { uid, mark, on, listId? }`: `mark` is `favorite` or `myDay`. Written as TickDone does it: a favorite
  gets `PRIORITY:1`; taking it back removes a priority of 1 to 4 and the category `FAVORITE`. My Day adds
  today's category and removes those of other days.
- `add_task { title, listId?, parentUid?, uid?, category? }` (the selected list if there is no `listId`). With a
  `uid`, a repeated call doesn't add the task twice.
- `update_timeline {}` brings the pins of one list up to date, the one it has been longest for. Does
  nothing if the timeline is off.

Every action reports the sources it changed in `refreshed`.

Permissions:
- `Internet` without a fixed domain (every user has their own server), with a `reason`.
- `LocalNetwork` (optional): the Pebble app asks for it instead of `Internet` for servers at a private
  address or a name like `.local`. It only asks once the app uses it, and that first use fails. The settings page then
  names the permission that is missing (`Pebble.permissions.query`, through the plugin), checks every two seconds and
  tests the connection again once it is allowed.
- Other apps may read or change tasks only with the user's consent
  (the "Permissions" section of the guide).
- `ReadTasks` and `WriteTasks`, defined by the plugin, guard its sources and actions.
- `Timeline` (optional): only used once the user turns the timeline on.
- `LaunchApps` (optional): to go back to the previous app after an update in the background.
- `ReadWatchSettings` (optional): dark mode and accent color. Without it the app is light with the
  watch's default accent color.

## CalDAV rules (from TickDone)
- Discovery: stored URL, entered URL, `.well-known/caldav`, `/caldav/`, `/radicale/`.
  Don't remove trailing slashes. Stop at once on a 401.
- Plain HTTP only after the user agreed on the settings page (it exposes the password), never by default
  or through a redirect.
- Follow redirects only within the same server, so credentials never go to another one.
- Show only collections with VTODO. If the server reports no components, show all of them.
- All tasks of a list in one REPORT (calendar-query, comp-filter VTODO, calendar-data and getetag).
  Don't filter by STATUS.
- A missing STATUS means open.
- Subtask: `RELATED-TO` with `RELTYPE=PARENT` or without RELTYPE. Always write `RELTYPE=PARENT`.
- Order: `X-APPLE-SORT-ORDER` (may be a decimal number).
- Saving: SEQUENCE +1, new LAST-MODIFIED and DTSTAMP, PUT with `If-Match`.
  On a 412 reload, apply the change again, retry once. Without an ETag don't save.
- Completing sets STATUS, PERCENT-COMPLETE and COMPLETED; reopening removes the last two. A repeating
  task is completed as a whole, as in TickDone.
- New task: PUT with `If-None-Match: *`. Root tasks go to the top (1024 below the lowest order),
  subtasks to the end (no order), as in TickDone. Root tasks go to the end too if the user wants that.
- Leave unknown properties and components (e.g. VALARM, CATEGORIES) unchanged.
- Line folding and text escaping as in RFC 5545.

## Smart lists
Off by default, because they come from TickDone and other task apps mark tasks differently or not at all.
- They collect open root tasks from all lists that aren't hidden, with their subtasks, in their usual
  order. "Show completed" works there too. PebbleKit JS puts them above the lists; `tasks/list` doesn't
  have them. The watch knows them by fixed keys and has their names.
- My Day: the category `MYDAY-<YYYY-MM-DD>` with today's date on the phone, and what is due today, as in
  TickDone. Both are over at midnight. The watch caches the list per day, so yesterday's never shows up.
- Favorites: `PRIORITY` 1 to 4, which is how TickDone saves its star now, or the older category
  `FAVORITE`. High priorities from other apps count as well.
- Every read loads all of these lists. If one fails, the whole smart list reports the error.
- There is no "New task" in them, as in TickDone. "New subtask" adds to the list of the parent.
- The app only changes the markers through `set_mark`. Any other saving leaves them as they are.

## Categories
Off by default. A list then opens with its categories, to choose from: all tasks, each category of an open root
task by name, and the tasks without one. If that leaves fewer than two to choose from,
without "all tasks", the list opens with its tasks at once.
- They are the values of `CATEGORIES`, except `FAVORITE` and `MYDAY-…`. Upper and lower case count as different.
- A task with several categories is in each of them. Subtasks go where their root task goes.
- A new task gets the category it is added in, else it would be gone from there.
- Hidden categories go by name, for all lists. Tasks that only have hidden ones are left out of "All" too. Smart lists
  and the timeline have them all the same: what is due today shouldn't get lost.
- The tasks without a category can be hidden too, as the name `''`. This only counts in lists whose open tasks have or
  last had a category, else other lists would look empty. If one category is left then, a new task in the list gets
  it. One added in "All" of several has none and doesn't show up; the settings page says so.
- PebbleKit JS sorts the tasks (`groups.js`); the plugin only delivers `categories`. So the limit of 200 tasks
  is for the whole list, and "Show completed" has those of the category among the 50 completed last.
- A category has an id like a list: the list's id, a line break and the name. The watch treats it as a list.
  From the categories to the tasks and back, the tasks are only loaded again if they are older than 10 seconds.
- The settings page asks the plugin for the names, which loads all lists. It only does so with grouping on.

## Timeline
Off by default. Uses only standard properties, so it works with tasks from any app.
- Open tasks with a DUE get a pin with their title and the name of their list, subtasks too. Not those
  with STATUS CANCELLED, in hidden lists, or due more than two days ago (the watch shows no more of the
  past). At most 50 per list, the ones due next.
- A pin with a time has a reminder at that time, unless the user turned that off. All-day pins have none.
- A pin's action "Complete" is `set_done`, so it saves to the server and removes the pin. If that fails, the
  watch says so and the pin stays. Repeating tasks don't have it: it would complete the whole series.
- DUE can be a date, UTC, floating (the phone's time) or have a TZID. For a TZID, first the phone's own
  time zones count, also with a prefix as in `/mozilla.org/…/Europe/Berlin`, then the VTIMEZONE that
  comes with the task (yearly rules and RDATE), then the phone's time.
- A date, or midnight on the phone, is an all-day pin: the watch takes a pin from midnight that lasts
  1440 minutes as one. It has the calendar's layout, because the generic one shows "0:00" in the details.
- A plugin only runs for a request, so pins can't follow the server by themselves. They are updated:
  - for all lists when the watchapp starts, and every 15 minutes while it is open. PebbleKit JS invokes
    `update_timeline` once per list, because the plugin does one thing at a time and the user shouldn't
    have to wait for all of them;
  - in the same way every hour, or as often as the user chose (see below);
  - for a list, whenever any app reads its tasks, without another request;
  - for a task, when it is completed through `set_done`;
  - for all lists, when the timeline is turned on, the hidden lists change or the account is saved.
- They are removed when the timeline is turned off, the user signs out or the account changes.
- The phone doesn't report whether adding a pin worked. Without the permission it drops the pin, so the
  plugin checks `Pebble.permissions.query('Timeline')` first. If the user hasn't been asked yet, it tries
  one pin, which makes the phone ask, and adds all of them the next time.
- Unchanged pins aren't sent again, so one the user removed on the watch stays away. The exception is a start
  from the phone, which also follows every installation: removing the app deletes its pins, but if it is
  back within seconds, the phone keeps the localStorage in which they are noted.
- The update in the background: neither the phone nor a background worker can start it, only a wakeup of the watchapp.
  - The watch plans the next eight, at the chosen minute of the hour and in the chosen steps from there, whenever the app starts
    and when the setting changes. A hidden start takes no messages, so after a change the app has to be
    opened once; the settings page says so. It goes on if the watch was off for less than eight steps; else
    after the next start. While the app is open, nothing happens then.
  - Such a start pushes no window. So nothing is drawn, the previous picture stays, and it takes no messages.
    It ends after 8 seconds, at the watchface or in the launcher, wherever the user came from. The watch
    doesn't react meanwhile, and an app that was open is closed.
  - PebbleKit JS takes a start for one if it is around one of these times and the watch has acknowledged
    nothing. Then it invokes `launch_previous_app` of the Pebble app in the last three seconds, and the app that
    was open before opens. Not earlier: a watch waits three seconds for the running app to end, then kills it as
    crashed and shows the launcher. The emulator doesn't, it ends apps at once. Not later either: then the
    previous app would be this one. Without the permission nothing happens.
  - What wasn't done in time is first the next time, since `update_timeline` takes the longest waiting list.
- The emulator doesn't offer `insertTimelinePin` to plugins. `pebble insert-pin` shows how a pin looks.

## User interface
1. Start page: lists. My Day has a sun and Favorites a star before the name, because they aren't lists of the server.
   They are above the others, but the app starts on the first list of the server.
   With grouping by category on, a list opens with its categories first.
2. List: only open root tasks, with progress "x/y" if there are subtasks.
   The last row, "Show completed", opens a page with the completed root tasks. They can be marked as
   open there. This page always loads from the server; the watch only caches open tasks.
3. Select on a task: details with title, "Complete" or "Mark as open", and subtasks. They open on the title.
   For an open root task, "Favorite" is above it and "My Day" above that, each only if that list is on. The
   symbol is filled if the task is marked; Select turns it around. A task that is due today is in My Day
   anyway, so it has no "My Day" there. One that leaves a smart list this way stays until the list is left.
   Select on the title shows the whole text on a page that scrolls with Up and Down or by touch. Lists
   carry at most 100 bytes of each title; the phone sends the rest (up to 1000) for this page.
4. Long press on Select, or a tap on the circle of the selected row: complete or reopen a task
   directly. The watch shows it at once and vibrates briefly. If saving fails, it takes the change
   back and says why. A completed task stays in its place until the list is left.
5. Colors: follow the watch's dark mode (off, on, scheduled) and accent color, unless the user chose
   light or dark in the settings. The C SDK doesn't offer
   them, so PebbleKit JS reads them from the source `watch/text_setting` and passes them on. The
   watch keeps the last ones for the next start.
6. Touch, through the system's touch navigation: swipe up or down to scroll, tap a row to select it,
   tap the selected row to open it, swipe right to go back, tap a message to try again. Everything
   works with the buttons too.
   New data leaves the menu where the finger scrolled it. The buttons go on from a row on the
   screen, never from a selected row that was scrolled off it. The app only subscribes to raw touches
   while a menu is shown, since that turns off the system's gestures elsewhere, and gives up touch
   when it ends.
7. "New task", the first row of a list, and "New subtask", the last row in the details of an open root
   task, start dictation. If saving fails, Select sends the same text again.
   With the touch keyboard on (see below), they offer both: a short press for one and holding Select for the other,
   which the row names in a second line. Its symbol at the right can be tapped instead, once the row is selected.
   Or a menu asks each time.

## Settings
The settings page shows them once an account is set up, and folds the account away then. It saves each one at
once, says so at the bottom of the screen, and takes a change back if saving fails. The plugin keeps them in `localStorage` (`settings`), which
PebbleKit JS shares and sends on to the watch: when the app starts, and at once if it is open. The
watch keeps the last ones for the next start.

| Setting | Values, the default first | Where it is applied |
| --- | --- | --- |
| Touch | on, off | Watch. Off: no touch navigation and no raw touches. |
| Vibration | on, only for errors, off | Watch. Dictation is the system's and not affected. |
| Touch keyboard | off, on | Watch. Shown only for a Pebble Time 2 in English. |
| "New task" opens | voice (hold for the keyboard), the keyboard (hold for voice), a choice each time | Watch. Shown only with the keyboard on. |
| Appearance | same as the watch, light, dark | PebbleKit JS, in place of the watch's dark mode. The accent color stays. |
| New tasks | at the top, at the bottom | Plugin, so also for other apps. At the bottom: without an order, like subtasks. |
| Due tasks in the timeline | off, on | Plugin. |
| Reminders | on, off | Plugin. Shown only with the timeline on. |
| Update in the background | every hour, 15 or 30 minutes, 2 or 4 hours, never | Watch, only with the timeline on. |
| At minute | 37, or any other | Watch, for these updates. Shown only if they are an hour or more apart. PebbleKit JS sends it in UTC, since some time zones are half an hour off. |
| My Day, Favorites | off, on | PebbleKit JS shows them, the plugin fills them. |
| Open at start | all lists, one that isn't hidden, or a smart list that is on | Watch. If only one list is shown and no smart list is on, that one opens and Back leaves the app. Else Back leads to all lists. PebbleKit JS forgets a list that is gone from the server. |
| Group by category | off, on | Watch opens the categories first, PebbleKit JS sorts the tasks. |
| Categories on the watch | all, or some hidden, "No category" too | PebbleKit JS. Shown only with grouping on. New categories are shown. |
| Lists on the watch | all, or some hidden | PebbleKit JS. `tasks/list` still has all of them. New lists are shown. |

With a single list on the server, the page doesn't offer "Lists on the watch". It offers "Open at start" only if
there are at least two lists to choose from, smart lists included.

Signing out resets the start list, the hidden lists and the hidden categories, since they belong to the account.

## Touch keyboard
Off by default, for new tasks and subtasks. It is [swiper-typer](https://codeberg.org/s1lentwanderer/swiper-typer)
by S1lentWanderer, unchanged in `src/c/swiper_typer/` (MIT); `keyboard.c` connects it to the app.
- Only on `emery`, since its layout is made for that display, and `wscript` builds it for no other watch. Only if the
  watch is in English, since it has no umlauts. The settings page offers it only then: PebbleKit JS notes the
  platform and the language in `localStorage` when the app starts.
- If touch is turned off on the watch, everything is as without the keyboard. "Use touch" of this app doesn't matter.
- It subscribes to the raw touches itself and ends the app's subscription with its own, so `page.c` gives it up
  before and subscribes again afterwards.
- New lines become spaces, and spaces around the text are dropped. It takes about 15 KB of the app's memory.

## Differences between the watches
Sizes, margins and fonts are in `src/c/layout.h`.
- `flint` is black and white: the selected row is inverted, there is no accent color. It has no touch.
- `flint` has 64 KB for the app instead of 128: the phone sends at most 80 tasks of a list instead of 200,
  because the open tasks, the completed ones and a list being received have to fit at once.

## Robustness
- Send data in pieces and wait for the acknowledgement before the next piece.
- Shorten titles for the watch without breaking UTF-8; the original on the server stays unchanged.
- Cache the last list on the watch as far as memory allows.
- Clear messages for: not configured, sign-in failed, server not reachable.
- Don't log passwords or task contents.

## Milestones
1. **Feasibility:** plugin with settings page and source `tasks/list`, list names on the watch.
   To find out on the real watch: does `fetch` allow PROPFIND and REPORT, and does the permission
   without a domain let the user's own server through? If not: stop and report.
2. **Reading:** `select_list` and `tasks/task`, show tasks and subtasks.
3. **Completing:** `set_done` with ETag, tests for `vtodo.js` first.
4. **Adding:** `add_task`, by dictation on the watch (Dictation API of the C SDK).
5. **Store:** check permissions, icons, screenshots, description, `pebble publish`.

## Not in version 1
Offline changes, creating or deleting lists, deleting tasks, multiple accounts.

## Decided
- Completing a task doesn't complete its subtasks, as in TickDone.
- My Day tasks without a due date get no pins: they have no time, and since the marker is set on the day
  itself, the pins would only appear after the app was opened that day.
- The timeline is a setting of its own and off by default. Reminders and an update every hour are on with it.
