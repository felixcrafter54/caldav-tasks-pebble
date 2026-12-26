@AGENTS.md

## Project: CalDAV Tasks for Pebble

- The app is called "CalDAV Tasks" and is generic. TickDone is only the model, not a name to show users.
- Read `SPEC.md` first. The model for the CalDAV logic is in `../tickdone` (read only).
- The target platform is `gabbro` (Pebble Round 2), not `emery`.
- Everything in this repository is in English: code, comments, documentation and commit messages.
- The app itself is in German and English. Every text shown to the user exists in both languages:
  `src/c/strings.c` for the watch, `TEXTS` in `config.html` for the settings page. The plugin and
  PebbleKit JS pass codes, never texts.
- Before using an API, look up its `.md` page through https://developer.repebble.com/llms.txt.
- Work on one milestone at a time, then wait for my review.

### Checking
- `pebble build`, then `pebble install --emulator gabbro` and look at a screenshot.
- Run the tests with `node --test`.
- Only work against the test user on the server, never against my real lists.
- Never put credentials in code, tests or commits.

### Git
- Don't commit to `main` directly; use one `feature/<name>` branch per task.
- Small commits with English messages. Merge only after my review.
- Push only to `origin` (Forgejo). Don't publish (`pebble publish`) without my consent.
