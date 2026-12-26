# Store listing

Everything the Pebble appstore asks for. Nothing here is published automatically.

| Field | Value |
| --- | --- |
| App name | CalDAV Tasks |
| Category | Tools & Utilities |
| Version | 1.1.0 |
| Platforms | gabbro (Pebble Round 2), emery (Pebble Time 2), flint (Pebble 2 Duo) |
| Source code URL | https://github.com/felixcrafter54/caldav-tasks-pebble |
| Small icon | `store/icon_small_80.png` |
| Large icon | `store/icon_large_144.png` |
| Screenshots | `store/screenshots/`, by platform, in the order of their numbers |

The store has a single description field, so both languages go into it, English first.

## Description

```text
Your CalDAV task lists on your wrist, straight from your own server.

- See your lists, open tasks and subtasks
- Complete tasks, or mark them as open again
- Add tasks and subtasks by voice
- Look up what you completed last
- Use the buttons, or touch where your watch has it
- Follows your watch's dark mode and accent color, or stays light or dark
- Choose the list to open at the start and which lists to show, and turn touch or vibration off
- In English and German

You need a CalDAV server that stores tasks (VTODO) and is reachable over HTTPS, for example Radicale. After installing, open the settings in the Pebble app and enter the server address, your user name and an app password.

Privacy: your phone talks directly to your server, with no service of ours in between. Your password is kept in the phone's secure storage and is only sent to the server you enter. Voice input is turned into text by Pebble's own dictation.

Not included: due dates, deleting tasks, changes while offline, more than one account.

---

Deine CalDAV-Aufgabenlisten am Handgelenk, direkt von deinem eigenen Server.

- Listen, offene Aufgaben und Unteraufgaben ansehen
- Aufgaben erledigen oder wieder als offen markieren
- Aufgaben und Unteraufgaben per Sprache hinzufügen
- Nachsehen, was du zuletzt erledigt hast
- Bedienung mit Tasten, oder mit Touch, wenn die Uhr es hat
- Übernimmt Dunkelmodus und Akzentfarbe der Uhr, oder bleibt hell oder dunkel
- Startliste und angezeigte Listen auswählen, Touch oder Vibration ausschalten
- Auf Deutsch und Englisch

Du brauchst einen CalDAV-Server, der Aufgaben (VTODO) speichert und über HTTPS erreichbar ist, zum Beispiel Radicale. Öffne nach der Installation die Einstellungen in der Pebble-App und gib Server-Adresse, Benutzer und App-Passwort ein.

Datenschutz: Dein Handy spricht direkt mit deinem Server, ohne einen Dienst von uns dazwischen. Dein Passwort liegt im sicheren Speicher des Handys und geht nur an den Server, den du einträgst. Spracheingaben wandelt die Diktierfunktion von Pebble in Text um.

Nicht enthalten: Fälligkeitsdaten, Aufgaben löschen, Änderungen ohne Verbindung, mehrere Konten.
```

## Release notes for 1.1.0

```text
New settings in the Pebble app:
- Turn touch off
- Vibration: on, only for errors, or off
- Appearance: same as the watch, light or dark
- Add new tasks at the top or at the bottom
- Open a list of your choice at the start
- Hide lists on the watch
Fixed: signing out while a list was open showed an empty list.

Neue Einstellungen in der Pebble-App:
- Touch ausschalten
- Vibration: an, nur bei Fehlern oder aus
- Darstellung: wie die Uhr, hell oder dunkel
- Neue Aufgaben oben oder unten einfügen
- Beim Start eine Liste deiner Wahl öffnen
- Listen auf der Uhr ausblenden
Behoben: Nach dem Abmelden bei geöffneter Liste erschien eine leere Liste.
```

## Release notes for 1.0.1

```text
Fixes for touch: lists no longer jump back while you scroll, the buttons go on from where you scrolled to, and touch is released when the app closes.

Verbesserungen bei Touch: Listen springen beim Scrollen nicht mehr zurück, die Tasten machen dort weiter, wo du hingescrollt hast, und Touch wird beim Beenden der App wieder freigegeben.
```

## Release notes for 1.0.0

```text
First release. / Erste Version.
```

## Permissions

| Permission | Required | Why |
| --- | --- | --- |
| `Internet` | yes | Load and save tasks. Without a domain, because every user has their own server. |
| `ReadTasks`, `WriteTasks` | yes | Defined by the app's own plugin. They keep other apps from the tasks unless the user agrees. |
| `InvokeAction` | yes | The watchapp opens lists and saves changes through the plugin's actions. |
| `ReadWatchSettings` | no | Dark mode and accent color. Without it the app is light with the default accent color. |

Dictation needs no permission: `WatchMicrophone` is only for apps that record audio themselves.

## Making the images again

`python3 tools/draw_icons.py` draws the icons (needs Pillow). The screenshots are from the
emulators with made-up tasks on a local test server. Never use real lists for them.
