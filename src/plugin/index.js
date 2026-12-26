// Einstieg des Plugins: verbindet die Pebble-Schnittstelle mit der CalDAV-Logik.
// Startet für jede Anfrage neu, deshalb liegt aller Zustand im Speicher des Handys.
const { CalDavClient, CalDavFehler, adressePruefen, ursprung } = require('./caldav');

const KONTO = 'konto'; // secureStorage: { url, benutzer, passwort, home }
const STATUS = 'status'; // localStorage: letzter Zustand { code, meldung }, ohne Zugangsdaten
const MAX_LISTEN = 50;

async function ladeKonto() {
  const roh = await Pebble.secureStorage.getItem(KONTO);
  return roh ? JSON.parse(roh) : null;
}

function speichereKonto(konto) {
  return Pebble.secureStorage.setItem(KONTO, JSON.stringify(konto));
}

function client(konto) {
  return new CalDavClient(konto, (url, optionen) => fetch(url, optionen));
}

function merkeStatus(code, meldung) {
  const neu = JSON.stringify({ code, meldung });
  if (localStorage.getItem(STATUS) === neu) return;
  localStorage.setItem(STATUS, neu);
  Pebble.refreshSources(['tasks/status']);
}

function alsFehler(e) {
  return e instanceof CalDavFehler ? e : new CalDavFehler('UNBEKANNT', 'Unerwarteter Fehler.', String(e));
}

async function listenLaden(konto) {
  const { home, listen } = await client(konto).ladeListen();
  if (home !== konto.home) await speichereKonto(Object.assign({}, konto, { home }));
  return listen;
}

async function quelleListen(request, respond) {
  try {
    const konto = await ladeKonto();
    if (!konto) {
      throw new CalDavFehler('NICHT_KONFIGURIERT', 'Bitte TickDone am Handy einrichten.');
    }
    const listen = await listenLaden(konto);
    merkeStatus('OK', '');
    respond.data({
      instances: listen.slice(0, request.limit || MAX_LISTEN).map(({ id, name }) => ({
        instanceId: id,
        properties: { name: { shortText: { text: name }, longText: { text: name } } },
      })),
    });
  } catch (e) {
    const fehler = alsFehler(e);
    // Ein Quellenfehler erreicht den Abonnenten nicht zuverlässig, deshalb steht der Grund in tasks/status.
    merkeStatus(fehler.code, fehler.message);
    respond.error(fehler.code === 'ANMELDUNG' ? 'AUTH_REQUIRED' : 'PLUGIN_UNAVAILABLE', fehler.message);
  }
}

function quelleStatus(respond) {
  const status = JSON.parse(localStorage.getItem(STATUS) || '{"code":"UNBEKANNT","meldung":""}');
  respond.data({
    instances: [{
      instanceId: 'status',
      properties: {
        state: { longText: { text: status.code } },
        message: { longText: { text: status.meldung } },
      },
    }],
  });
}

Pebble.registerSourceHandler((request, respond) => {
  if (request.category === 'tasks' && request.item === 'list') return quelleListen(request, respond);
  if (request.category === 'tasks' && request.item === 'status') return quelleStatus(respond);
  return respond.error('PLUGIN_UNAVAILABLE');
});

// Prüft Schritt für Schritt, was das Handy erlaubt. Liest nur, ändert nichts auf dem Server.
async function verbindungTesten(konto) {
  const schritte = [];
  const schritt = async (name, arbeit) => {
    try {
      schritte.push({ name, ok: true, text: await arbeit() });
      return true;
    } catch (e) {
      const fehler = alsFehler(e);
      schritte.push({ name, ok: false, text: fehler.message + (fehler.detail ? ' (' + fehler.detail + ')' : '') });
      return false;
    }
  };

  const dav = client(konto);
  let listen = [];
  // Klappt GET, aber PROPFIND nicht, liegt es an der Methode und nicht am Server.
  await schritt('Server erreichbar (GET)', async () => {
    try {
      return 'HTTP ' + (await dav.anfrage('GET', konto.url)).status;
    } catch (e) {
      // Auch eine Ablehnung ist eine Antwort: der Server ist erreichbar.
      if (e.code === 'ANMELDUNG' || e.code === 'SERVER') return e.message;
      throw e;
    }
  });
  const gefunden = await schritt('Listen suchen (PROPFIND)', async () => {
    listen = await listenLaden(konto);
    return listen.length === 1 ? '1 Liste gefunden' : listen.length + ' Listen gefunden';
  });
  if (gefunden && listen.length) {
    await schritt('Aufgaben lesen (REPORT)', async () => {
      // Bis zur ersten gefüllten Liste, damit auch das Lesen der Inhalte geprüft ist
      for (const liste of listen.slice(0, 5)) {
        const aufgaben = await dav.ladeRohAufgaben(liste.id);
        if (aufgaben.length) return aufgaben.length + ' Aufgaben in „' + liste.name + '“';
      }
      return 'Erlaubt, aber keine Aufgaben gefunden';
    });
  }
  return { schritte, listen: listen.map((l) => l.name) };
}

async function speichern(nachricht) {
  const alt = await ladeKonto();
  const url = adressePruefen(nachricht.url);
  const benutzer = String(nachricht.benutzer || '').trim();
  if (!benutzer) throw new CalDavFehler('ADRESSE', 'Bitte den Benutzer eingeben.');
  let passwort = String(nachricht.passwort || '');
  if (!passwort) {
    // Das gespeicherte Passwort nur für denselben Benutzer auf demselben Server weiterverwenden.
    if (!alt || alt.benutzer !== benutzer || ursprung(alt.url) !== ursprung(url)) {
      throw new CalDavFehler('ADRESSE', 'Bitte das App-Passwort eingeben.');
    }
    passwort = alt.passwort;
  }
  const konto = { url, benutzer, passwort };
  if (alt && alt.url === url && alt.benutzer === benutzer && alt.home) konto.home = alt.home;
  await speichereKonto(konto);
}

function ansicht(konto) {
  // Das Passwort verlässt den sicheren Speicher nicht, die Seite erfährt nur, dass es eins gibt.
  return konto
    ? { url: konto.url, benutzer: konto.benutzer, eingerichtet: true }
    : { url: '', benutzer: '', eingerichtet: false };
}

async function einstellung(nachricht) {
  switch (nachricht && nachricht.type) {
    case 'laden':
      return ansicht(await ladeKonto());
    case 'speichern': {
      await speichern(nachricht);
      const ergebnis = await verbindungTesten(await ladeKonto());
      Pebble.refreshSources(['tasks/list']);
      return Object.assign(ansicht(await ladeKonto()), ergebnis);
    }
    case 'loeschen':
      await Pebble.secureStorage.removeItem(KONTO);
      Pebble.refreshSources(['tasks/list']);
      return ansicht(null);
    default:
      throw new CalDavFehler('UNBEKANNT', 'Unbekannte Nachricht.');
  }
}

Pebble.registerConfigHandler((nachricht, respond) => {
  einstellung(nachricht).then(respond, (e) => respond({ fehler: alsFehler(e).message }));
});
