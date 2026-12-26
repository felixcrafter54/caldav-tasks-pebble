@AGENTS.md

## Projekt: TickDone für Pebble

- Zuerst `SPEC.md` lesen. Vorlage für die CalDAV-Logik liegt in `../tickdone` (nur lesen).
- Zielplattform ist `gabbro` (Pebble Round 2), nicht `emery`.
- UI-Texte und Code-Kommentare auf Deutsch.
- Vor dem Benutzen einer API die passende `.md`-Seite über
  https://developer.repebble.com/llms.txt nachschlagen.
- Immer nur einen Meilenstein bearbeiten und danach auf meine Prüfung warten.

### Prüfen
- `pebble build`, dann `pebble install --emulator gabbro` und einen Screenshot ansehen.
- `vtodo.js` mit `node --test` testen.
- Nur gegen den Testbenutzer auf dem Server arbeiten, nie gegen meine echten Listen.
- Zugangsdaten niemals in Code, Tests oder Commits schreiben.

### Git
- Nicht direkt auf `main` committen, pro Aufgabe ein Branch `feature/<name>`.
- Kleine Commits mit deutscher Nachricht. Mergen erst nach meinem Review.
- Push nur nach `origin` (Forgejo). Nicht veröffentlichen (`pebble publish`) ohne meine Zustimmung.
