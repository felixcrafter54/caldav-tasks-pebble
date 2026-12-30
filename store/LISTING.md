# Store listing

Everything the Pebble appstore asks for. Nothing here is published automatically.

| Field | Value |
| --- | --- |
| App name | CalDAV Tasks |
| Category | Tools & Utilities |
| Version | 1.6.1 |
| Platforms | gabbro (Pebble Round 2), emery (Pebble Time 2), flint (Pebble 2 Duo) |
| Source code URL | https://github.com/felixcrafter54/caldav-tasks-pebble |
| Small icon | `store/icon_small_80.png` |
| Large icon | `store/icon_large_144.png` |
| Banners | `store/banner_<platform>.png`, one per platform |
| Screenshots | `store/screenshots/`, five per platform, in the order of their numbers. For emery `emery_6_keyboard.gif` takes the place of `emery_3_lists.png`, which is not in the store |

Banners can only be uploaded in the Developer Dashboard, not with `pebble publish`. When replacing the
screenshots, remove the old ones there too: there is room for five per platform.

The store has a single description field, so both languages go into it, English first.

## Description

```text
Check off your tasks right from your wrist. CalDAV Tasks shows the task lists from your own server, with no extra service and no extra account.

- Check off tasks and subtasks with one long press, or a tap where your watch has touch
- Add tasks by voice, or type them with a touch keyboard on a Pebble Time 2 set to English
- All your lists, with progress for tasks that have subtasks
- Completed something by mistake? Find it again and mark it as open
- Due tasks in your watch's timeline, with reminders, if you turn it on
- Optional lists for My Day and your favorites, and you can mark tasks for them on the watch
- Group a list by category if you like, such as groceries and paperwork, and hide the categories you don't need
- Matches your watch's dark mode and accent color
- Make it yours: start list, hidden lists, vibration and more
- In English and German

WHAT YOU NEED
A CalDAV server that stores tasks (VTODO), for example Radicale. HTTPS is recommended; servers with only HTTP work too if you agree to it in the settings. After installing, open the settings in the Pebble app and enter the server address, your user name and an app password.

PRIVACY
Your phone talks directly to your server. Your password is kept in the phone's secure storage and is only sent to the server you enter. Voice input is turned into text by Pebble's own dictation.

NOT INCLUDED
Changing due dates, deleting tasks, changes while offline, more than one account.

---

DEUTSCH

Hake deine Aufgaben direkt am Handgelenk ab. CalDAV Tasks zeigt die Aufgabenlisten von deinem eigenen Server, ohne zusätzlichen Dienst und ohne zusätzliches Konto.

- Aufgaben und Unteraufgaben abhaken: einmal lange drücken, oder antippen, wenn deine Uhr Touch hat
- Aufgaben per Sprache hinzufügen, oder auf einer Pebble Time 2 mit Sprache Englisch über eine Touch-Tastatur
- Alle deine Listen, mit Fortschritt bei Aufgaben mit Unteraufgaben
- Aus Versehen erledigt? Wiederfinden und als offen markieren
- Fällige Aufgaben in der Timeline deiner Uhr, mit Erinnerungen, wenn du das einschaltest
- Auf Wunsch Listen für „Mein Tag“ und deine Favoriten, und Aufgaben dafür direkt auf der Uhr markieren
- Auf Wunsch eine Liste nach Kategorien gruppieren, etwa Einkauf und Papierkram, und ausblenden, was du nicht brauchst
- Passt sich Dunkelmodus und Akzentfarbe deiner Uhr an
- Nach deinem Geschmack: Startliste, ausgeblendete Listen, Vibration und mehr
- Auf Deutsch und Englisch

WAS DU BRAUCHST
Einen CalDAV-Server, der Aufgaben (VTODO) speichert, zum Beispiel Radicale. HTTPS ist empfohlen; Server mit reinem HTTP gehen auch, wenn du in den Einstellungen zustimmst. Öffne nach der Installation die Einstellungen in der Pebble-App und gib Server-Adresse, Benutzer und App-Passwort ein.

DATENSCHUTZ
Dein Handy spricht direkt mit deinem Server. Dein Passwort liegt im sicheren Speicher des Handys und geht nur an den Server, den du einträgst. Spracheingaben wandelt die Diktierfunktion von Pebble in Text um.

NICHT ENTHALTEN
Fälligkeitsdaten ändern, Aufgaben löschen, Änderungen ohne Verbindung, mehrere Konten.
```

## Release notes for 1.6.1

1.6.0 was in the store for a few minutes only and is a draft there. Its number can't be used again.

```text
New for the Pebble Time 2 with the watch in English, off until you turn it on in the settings:
- Touch keyboard: type new tasks and subtasks instead of speaking them. Tap a key for its large letter, or swipe from it towards a small one. Select shows your text, Select again saves the task.
- Choose what "New task" opens: voice, the keyboard, or a choice each time. Hold Select for the other one, or tap the symbol in the row.
Open the app once on the watch after the update, then the setting shows up.
The keyboard is swiper-typer by S1lentWanderer: https://codeberg.org/s1lentwanderer/swiper-typer Thank you!

Neu für die Pebble Time 2, wenn die Uhr auf Englisch ist, aus, bis du es in den Einstellungen einschaltest:
- Touch-Tastatur: Tippe neue Aufgaben und Unteraufgaben, statt sie zu sprechen. Tippe auf ein Feld für den großen Buchstaben oder wische von dort zu einem kleinen. Select zeigt den Text, nochmal Select speichert die Aufgabe.
- Wähle, was „New task“ öffnet: Sprache, die Tastatur oder jedes Mal eine Auswahl. Für das jeweils andere hältst du Select oder tippst auf das Symbol in der Zeile.
Öffne die App nach dem Update einmal auf der Uhr, dann erscheint die Einstellung.
Die Tastatur ist swiper-typer von S1lentWanderer: https://codeberg.org/s1lentwanderer/swiper-typer Danke!
```

## Release notes for 1.5.0

```text
New, off until you turn it on in the settings:
- Group by category: when you open a list, you choose a category first and see only its tasks. Lists without categories open as before.
- Choose which categories the watch shows, and whether it shows tasks without one. If only one is left, its tasks open at once. New tasks get the category you add them in.
If the watch shows only one list, it now opens at once.
Setup: if a permission is missing, the settings page says which one and goes on by itself once you allow it.

Neu, aus, bis du es in den Einstellungen einschaltest:
- Nach Kategorie gruppieren: Wenn du eine Liste öffnest, wählst du zuerst eine Kategorie und siehst nur deren Aufgaben. Listen ohne Kategorien öffnen sich wie bisher.
- Wähle, welche Kategorien die Uhr zeigt und ob sie Aufgaben ohne Kategorie zeigt. Bleibt nur eine übrig, öffnen sich gleich deren Aufgaben. Neue Aufgaben bekommen die Kategorie, in der du sie hinzufügst.
Zeigt die Uhr nur eine Liste, öffnet sie sich jetzt sofort.
Einrichtung: Fehlt eine Berechtigung, nennt die Einstellungsseite sie und macht nach dem Erlauben von selbst weiter.
```

## Release notes for 1.4.0

```text
- New settings page: grouped by topic, with switches. It always shows whether a change was saved.
- For updates of the timeline in the background, you can now choose the minute of the hour. After changing it, open CalDAV Tasks once on the watch.

- Neue Einstellungsseite: nach Themen geordnet, mit Schaltern. Sie zeigt immer, ob eine Änderung gespeichert wurde.
- Für die Aktualisierung der Timeline im Hintergrund kannst du jetzt die Minute der Stunde wählen. Öffne CalDAV Tasks nach einer Änderung einmal auf der Uhr.
```

## Release notes for 1.3.0

```text
New, all off until you turn it on in the settings:
- Due tasks in the timeline: with reminders, and you can complete tasks there. Updated in the background as often as you choose; the watch doesn't react for about 8 seconds then.
- My Day: tasks from all lists that are due today or marked for today
- Favorites: tasks from all lists with a high priority
- Mark tasks on the watch: open a task and press Up
For the timeline, the Pebble app asks for permission. If you also allow opening apps, the app you were using opens again after an update in the background.

Neu, alles aus, bis du es in den Einstellungen einschaltest:
- Fällige Aufgaben in der Timeline: mit Erinnerungen, und du kannst Aufgaben dort erledigen. Wird so oft im Hintergrund aktualisiert, wie du möchtest; die Uhr reagiert dabei etwa 8 Sekunden nicht.
- Mein Tag: Aufgaben aus allen Listen, die heute fällig oder für heute markiert sind
- Favoriten: Aufgaben aus allen Listen mit hoher Priorität
- Aufgaben auf der Uhr markieren: Öffne eine Aufgabe und drücke die obere Taste
Für die Timeline fragt die Pebble-App nach der Erlaubnis. Erlaubst du auch das Öffnen von Apps, öffnet sich nach einer Aktualisierung im Hintergrund wieder die App, die du gerade benutzt hast.
```

## Release notes for 1.2.0

```text
Servers without HTTPS: enter the address with http:// and agree to connect without encryption. Your password and tasks can then be read in the network, so use it only in a network you trust.
For a server in your home network, the Pebble app asks for access to the local network.

Server ohne HTTPS: Gib die Adresse mit http:// ein und stimme der unverschlüsselten Verbindung zu. Dein Passwort und deine Aufgaben sind dann im Netzwerk lesbar, nutze es also nur in einem Netzwerk, dem du vertraust.
Bei einem Server im Heimnetz fragt die Pebble-App nach dem Zugriff auf das lokale Netzwerk.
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
| `LocalNetwork` | no | Load and save tasks on a server in the home network. |
| `ReadTasks`, `WriteTasks` | yes | Defined by the app's own plugin. They keep other apps from the tasks unless the user agrees. |
| `InvokeAction` | yes | The watchapp opens lists and saves changes through the plugin's actions. |
| `ReadWatchSettings` | no | Dark mode and accent color. Without it the app is light with the default accent color. |
| `Timeline` | no | Show tasks with a due date in the timeline, if the user turns that on. |
| `LaunchApps` | no | Go back to the app that was open before an update in the background. |

Dictation needs no permission: `WatchMicrophone` is only for apps that record audio themselves.

## Making the images again

1. `python3 tools/demo_server.py` serves made-up tasks on this machine. Never use real lists.
2. `tools/record_images.py` records the GIFs and the screenshots of the lists and of marking a task from the
   emulators. What it needs is described at its top. The dark ones were taken with `pebble screenshot`.
   `emery_6_keyboard.gif` was recorded separately, with simulated touches.
3. `python3 tools/draw_images.py` draws the icons, and the banners with a picture from the GIFs.
