<img src="store/banner_gabbro.png" alt="CalDAV Tasks: your task lists on your wrist" width="720">

# CalDAV Tasks for Pebble

Check off your tasks right from your wrist: CalDAV Tasks shows the task lists from your own server. A
watchapp for the Pebble Round 2, Pebble Time 2 and Pebble 2 Duo, in English and German.

<p>
  <img src="store/screenshots/gabbro_1_complete.gif" alt="Checking off two tasks on the Pebble Round 2" height="200">
  <img src="store/screenshots/emery_2_subtasks.gif" alt="Checking off subtasks on the Pebble Time 2" height="200">
  <img src="store/screenshots/emery_5_dark.png" alt="A list in dark mode" height="200">
  <img src="store/screenshots/flint_1_complete.gif" alt="Checking off two tasks on the Pebble 2 Duo" height="200">
</p>

- See your lists, open tasks and subtasks
- Complete tasks, or mark them as open again
- Add tasks and subtasks by voice, or with a [touch keyboard](#touch-keyboard) on the Pebble Time 2
- Look up what you completed last
- Use the buttons, or touch where the watch has it
- Follows the watch's dark mode and accent color
- If you want: due tasks in the watch's timeline, and lists of your favorites and of today's tasks
- If you want: the tasks of a list by category, such as groceries and paperwork
- Choose what it opens at the start, which lists it shows, and whether it uses touch and vibration
- Comes with a [plugin](#use-your-tasks-in-another-app) that other Pebble apps can use

Not included: changing due dates, deleting tasks, changes while offline, more than one account.

## Setting it up

You need the Pebble mobile app 2.0.0 or later and a CalDAV server that stores tasks (VTODO) and is
reachable over HTTPS with a valid certificate. It is developed with
[Radicale](https://radicale.org).

A server that only has HTTP works too: enter the address with `http://` and turn on "Connect without
encryption". Your password and tasks can then be read by others in the network, so use it only in a
network you trust.

1. Install CalDAV Tasks and allow the permissions it asks for.
2. Open its settings in the Pebble app.
3. Enter the server address, your user name and an app password, then tap "Save and test".

After that, the same page has the settings for the watch: touch, vibration, light or dark, where new tasks go,
the list to open at the start, and the lists to show. If you show only one, it opens at once. They are saved as soon as you change them.

### Timeline, My Day and Favorites

These are off until you turn them on in the settings.

- **Due tasks in the timeline** shows open tasks with a due date in the watch's timeline. It works with
  tasks from any app. Allow the timeline for CalDAV Tasks when the Pebble app asks. "Complete"
  on an entry saves to your server too; repeating tasks don't have it. Two more settings belong to it:
  - **Reminders**: the watch reminds you when a task with a time is due.
  - **Update in the background**: every 15 or 30 minutes, every hour (the default), every 2 or 4 hours, or
    never. From an hour on, you can also choose the minute. The app isn't shown, but the watch doesn't react for about 8 seconds then. If you allow CalDAV
    Tasks to open apps on your watch, the app you were using opens again afterwards, from its start; else
    you are back at the watchface or in the menu. Open CalDAV Tasks once on the watch after changing
    this: it learns of it only then. The timeline is also updated when you open CalDAV Tasks or change
    something with it.
- **Favorites** lists the tasks from all lists with a high priority (`PRIORITY` 1 to 4) or the category
  `FAVORITE`.
- **My Day** lists the tasks from all lists that are due today, or that your task app marked for today
  with the category `MYDAY-` and the date, such as `MYDAY-2026-07-05`.

With Favorites or My Day on, you can also mark a task on the watch: open it and press Up. The star or the sun
is filled if the task is marked. Subtasks can't be marked, and tasks due today are in My Day anyway.

A favorite marked on the watch gets the priority 1; taking it back removes a high priority and the category.

### Categories

With **Group by category** on in the settings, a list on the watch opens with its categories: "All", each
category, and "No category". Choose one to see only its tasks. A list without categories opens as before.

- The categories are the standard ones (`CATEGORIES`) that your task app saves; some apps call them tags.
- A task with several categories is in each of them. Subtasks go with their task.
- A task you add in a category gets that category.
- You can hide categories. A task that only has hidden ones is left out of its list too, but not of My Day,
  Favorites and the timeline.
- You can hide "No category" too, in lists that have categories. If only one category is left, the list opens with
  its tasks at once, and new tasks get that category.

### Touch keyboard

On a Pebble Time 2 whose language is English, you can type new tasks. Open CalDAV Tasks once on the watch, then turn
on **Touch keyboard** in the settings and choose what "New task" opens: voice, the keyboard, or a choice each time. For
the other one, hold Select, or tap the symbol at the right of the selected row.

Tap a key for its large letter, or swipe from it towards a small one. Swipe up from `BS` for capitals. Select shows
your text, Select again saves the task, and Back discards it.

The keyboard is [swiper-typer](https://codeberg.org/s1lentwanderer/swiper-typer) by S1lentWanderer (MIT license, in
`src/c/swiper_typer/`).

## Privacy

Your phone talks directly to your server, with no service in between. The password is kept in the
phone's secure storage and is only sent to the server you enter. Voice input is turned into text by
Pebble's own dictation.

## Use your tasks in another app

The `.pbw` contains a plugin, so any watchface or watchapp can show and change the same tasks. The
user needs CalDAV Tasks installed and set up, and has to allow the access. Your app never sees the
password.

The basics are in Pebble's guide,
[Using and Writing Plugins](https://developer.repebble.com/guides/plugins/preview/).

**1. Declare the permissions** in the `pebble` block of your `package.json`:

```json
"usesPermissions": [
  {
    "name": "ReadTasks",
    "plugin": "8941bea8-f086-4eae-b077-5329813e4ef1",
    "reason": "To show your tasks on the watchface",
    "required": true
  }
]
```

To invoke actions, add `InvokeAction` with the same `plugin`. To change tasks, also add `WriteTasks`.

**2. Read the tasks** in PebbleKit JS:

```js
var CALDAV_TASKS = '8941bea8-f086-4eae-b077-5329813e4ef1';

Pebble.addEventListener('ready', function () {
  Pebble.subscribeToSource({
    category: 'tasks',
    item: 'task',
    plugin: CALDAV_TASKS,
    onData: function (data) {
      data.instances.forEach(function (task) {
        console.log(task.instanceId, task.properties.name.shortText.text);
      });
    },
    onError: function (error) { console.log(error.code); },
  });
});
```

**3. Change a task**, if you need to:

```js
Pebble.invokeAction({
  plugin: CALDAV_TASKS,
  action: 'set_done',
  args: { uid: task.instanceId, done: true, listId: task.properties.listId.longText.text },
}).then(function (result) {
  console.log(result.ok ? 'Saved' : result.message);
});
```

### Sources

All need `ReadTasks`.

| Source | One instance per | Properties |
| --- | --- | --- |
| `tasks/list` | list | `name` |
| `tasks/task` | open task of the selected list, and each of its subtasks | `name`, `done`, `parentId`, `listId`, `order`, `categories` |
| `tasks/completed` | task completed last in the selected list, and each of its subtasks | as `tasks/task` |
| `tasks/status` | (only one) | `state`: `OK` or the last error code, `time`: when it was set, in ms |

If a smart list is selected, the tasks also have `smartList`, its id, and `listId` is the list each one
belongs to.

`favorite`, `myDay` (marked for today) and `dueToday` (only if My Day is on) are missing where they aren't true.
`parentId` is empty for a task that isn't a subtask. `order` is missing if the task has none, and so is
`categories`, which has one name per line.

### Actions

| Action | Arguments | Permission, besides `InvokeAction` |
| --- | --- | --- |
| `select_list` | `listId` | `ReadTasks` |
| `set_done` | `uid`, `done`, `listId`? | `WriteTasks` |
| `set_mark` | `uid`, `mark` (`favorite` or `myDay`), `on`, `listId`? | `WriteTasks` |
| `update_timeline` | `resend`? | `ReadTasks` |
| `add_task` | `title`, `listId`?, `parentUid`?, `uid`?, `category`? | `WriteTasks` |

`select_list` also takes `my-day` and `favorites`, if the user has turned them on. `update_timeline`
updates the timeline pins of one list, a different one each time, if the user has turned that on. With
`resend: true` it sends unchanged pins again too.

`listId`, `uid` and `parentUid` are the `instanceId`s from the sources. If a change fails, `message`
is an error code, such as `GONE` or `CONFLICT`.

**The selected list is shared.** There is one for all apps: `select_list` in your app also changes
what others get from `tasks/task`, and opening a list on the watch changes what you get. Check
`listId` on the tasks, and always pass `listId` when you change something. Until a list has been
selected, `tasks/task` is empty.

## How it works

| Part | Where | What it does |
| --- | --- | --- |
| Plugin | `src/plugin/` | Talks to the CalDAV server, runs on the phone |
| PebbleKit JS | `src/pkjs/` | Passes the plugin's data on to the watch |
| Watchapp | `src/c/` | The user interface |
| Settings page | `config.html` | Server address, credentials and settings |

[SPEC.md](SPEC.md) has the details.

## Building

Needs SDK 4.44 or later and `pebble-tool` 5.1.0 or later. The tests need Node.js.

```bash
node --test
pebble build
pebble install --emulator gabbro   # or emery, flint
```

The build combines `src/plugin/*.js` into `plugin.js`, because the SDK doesn't resolve `require()` in
a plugin. Don't edit that file.

[store/LISTING.md](store/LISTING.md) holds the texts, icons and screenshots for the appstore.

## License

[GPL-3.0](LICENSE)
