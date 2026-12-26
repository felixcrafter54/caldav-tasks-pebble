# CalDAV Tasks for Pebble

A watchapp for the Pebble Round 2 (`gabbro`) that shows the task lists (VTODO) of your own CalDAV
server, such as Radicale. The app is in English and German.

It is being built in milestones, see [SPEC.md](SPEC.md). So far it shows your lists, their open
tasks and the subtasks, completes and reopens them, and adds
new ones by voice. It follows the watch's dark mode and accent color.

## How it works

One `.pbw` holds three parts:

| Part | Where | What it does |
| --- | --- | --- |
| Plugin | `src/plugin/` | Talks to the CalDAV server, runs on the phone |
| PebbleKit JS | `src/pkjs/` | Passes the plugin's data on to the watch |
| Watchapp | `src/c/` | The user interface |

`config.html` is the settings page. Your password is kept in the phone's secure storage and is only
sent to the server you enter. There is no server in between.

## Building

Needs SDK 4.44 or later, `pebble-tool` 5.1.0 or later and the Pebble mobile app 2.0.0 or later.

```bash
node --test
pebble build
pebble install --emulator gabbro
```

The build combines `src/plugin/*.js` into `plugin.js`, because the SDK doesn't resolve `require()` in
a plugin. Don't edit that file.

[store/LISTING.md](store/LISTING.md) holds the texts, icons and screenshots for the appstore.
