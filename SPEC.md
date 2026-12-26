# TickDone für Pebble: Spezifikation

## Ziel
Watchapp für die Pebble Round 2 (`gabbro`), die CalDAV-Aufgabenlisten (VTODO) mit Untertasks
anzeigt und bearbeitet. Server: Radicale, per HTTPS mit gültigem Zertifikat erreichbar.
Handy: Android (Pebble-App). Veröffentlichung im Pebble Appstore.

Fachliche Vorlage ist TickDone (`../tickdone`): `TICKDONE_MOBILE_SPEC.md`,
`lib/services/caldav_service.dart`, `lib/models/aufgabe.dart`, `lib/services/vtodo_patch.dart`,
dazu die Tests in `test/`.

## Aufbau
Plugin und Watchapp liegen von Anfang an in einer `.pbw` (eine UUID, ein Store-Eintrag).
Benötigt SDK 4.44+, pebble-tool 5.1.0+ und die Pebble-App 2.0.0+.
Anleitung: https://developer.repebble.com/guides/plugins/preview.md (zuerst vollständig lesen).

- `plugin.js` (Block `pebble.plugin` in `package.json`): die gesamte CalDAV-Logik.
  - `caldav.js`: PROPFIND, REPORT, PUT per `fetch`.
  - `vtodo.js`: Parsen und verlustfreies Patchen, ohne Pebble-APIs, mit Node testbar.
  - Keine WebView-APIs (kein DOMParser). Das Plugin startet pro Anfrage neu, also kein
    Zustand in Variablen.
- `config.html` (`configPage`): Server-URL, Benutzer, App-Passwort. Kein Clay.
  Zugangsdaten nur in `Pebble.secureStorage`.
- `src/pkjs/`: nur Vermittler. Abonniert das eigene Plugin (UUID der pbw als `plugin`),
  ruft dessen Aktionen auf und spricht per AppMessage mit der Uhr.
- `src/c/`: Oberfläche. Kennt weder CalDAV noch iCalendar.
- Kein eigener Zwischenserver.

## Plugin-Schnittstelle
Quellen (Kategorie `tasks`):
- `tasks/list`: `name`; `instanceId` = Pfad der Collection.
- `tasks/task`: Aufgaben der gewählten Liste: `name`, `done`, `parentId` (leer bei
  Wurzel-Aufgaben), `order`; `instanceId` = UID. Höchstens 200 Instanzen: erledigte
  Wurzel-Aufgaben weglassen, Untertasks offener Aufgaben alle liefern.

Abos können derzeit keine Parameter übergeben, deshalb wird die Liste per Aktion gewählt.

Aktionen:
- `select_list { listId }`
- `set_done { uid, done }`
- `add_task { title, listId?, parentUid? }` (ohne `listId` die gewählte Liste)

Jede Aktion meldet die geänderten Quellen in `refreshed`.

Berechtigungen:
- `Internet` ohne feste Domain (jeder Nutzer hat einen eigenen Server), mit `reason`.
- Andere Apps dürfen Aufgaben nur mit Zustimmung des Nutzers lesen oder ändern
  (Abschnitt "Permissions" der Anleitung).

## CalDAV-Regeln (aus TickDone)
- Discovery: gespeicherte URL, eingegebene URL, `.well-known/caldav`, `/caldav/`, `/radicale/`.
  Abschließende Slashes nicht entfernen. Bei 401 sofort abbrechen.
- Nur Collections mit VTODO anzeigen. Meldet der Server keine Komponenten, alle anzeigen.
- Alle Aufgaben einer Liste in einem REPORT (calendar-query, comp-filter VTODO,
  calendar-data und getetag). Nicht nach STATUS filtern.
- Fehlender STATUS bedeutet offen.
- Untertask: `RELATED-TO` mit `RELTYPE=PARENT` oder ohne RELTYPE. Beim Schreiben immer
  `RELTYPE=PARENT`.
- Reihenfolge: `X-APPLE-SORT-ORDER` (kann als Kommazahl kommen).
- Speichern: SEQUENCE +1, LAST-MODIFIED und DTSTAMP neu, PUT mit `If-Match`.
  Bei 412 neu laden, Änderung erneut anwenden, einmal wiederholen.
- Neue Aufgabe: PUT mit `If-None-Match: *`.
- Unbekannte Properties und Komponenten (z. B. VALARM, CATEGORIES) unverändert lassen.
- Zeilenfaltung und Text-Escaping nach RFC 5545.

## Bedienung
1. Startseite: Listen.
2. Liste: nur Wurzel-Aufgaben, offene zuerst, mit Fortschritt "x/y" bei Untertasks.
3. Select auf einer Aufgabe: Detail mit Titel, Untertasks und "Erledigen".
4. Langer Druck auf Select: Aufgabe direkt abhaken oder wieder öffnen.
5. Ab Meilenstein 4: Eintrag "Neu" mit Diktat (Aufgabe oder Untertask).

## Robustheit
- Daten stückweise senden und auf die Bestätigung warten, bevor das nächste Stück folgt.
- Titel für die Uhr UTF-8-sicher kürzen; das Original auf dem Server bleibt unverändert.
- Letzte Liste auf der Uhr zwischenspeichern, soweit der Speicher reicht.
- Klare Meldungen für: nicht konfiguriert, Anmeldung falsch, Server nicht erreichbar.
- Keine Passwörter oder Aufgabeninhalte loggen.

## Meilensteine
1. **Machbarkeit:** Plugin mit Einstellungsseite und Quelle `tasks/list`, Listennamen auf
   der Uhr. Auf der echten Uhr klären: erlaubt `fetch` PROPFIND und REPORT, und lässt die
   Berechtigung ohne Domain den eigenen Server zu? Falls nicht: anhalten und berichten.
2. **Lesen:** `select_list` und `tasks/task`, Aufgaben und Untertasks anzeigen.
3. **Abhaken:** `set_done` mit ETag, vorher Tests für `vtodo.js`.
4. **Anlegen:** `add_task`, auf der Uhr per Diktat (Dictation-API der C-SDK).
5. **Store:** Berechtigungen prüfen, Icons, Screenshots, Beschreibung, `pebble publish`.

## Nicht in Version 1
Offline-Änderungen, Listen anlegen oder löschen, Löschen von Aufgaben, mehrere Konten.

## Offen
- Sollen beim Abhaken einer Aufgabe die Untertasks mit erledigt werden?
  Vorschlag für Version 1: nein.
