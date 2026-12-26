// CalDAV-Zugriff per fetch. Ohne Pebble-APIs, damit es sich mit Node testen lässt.
const xml = require('./xml');

const ZEITLIMIT_MS = 12000;
const MAX_UMLEITUNGEN = 3;

class CalDavFehler extends Error {
  // code: NICHT_KONFIGURIERT, ADRESSE, ANMELDUNG, BERECHTIGUNG, NICHT_ERREICHBAR, KEIN_CALDAV, SERVER
  constructor(code, meldung, detail) {
    super(meldung);
    this.name = 'CalDavFehler';
    this.code = code;
    this.detail = detail || '';
  }
}

function base64Utf8(text) {
  const binaer = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g,
    (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return btoa(binaer);
}

// "https://host:port" einer Adresse, kleingeschrieben; null, wenn es keine http(s)-Adresse ist.
function ursprung(url) {
  const treffer = /^(https?:\/\/[^/?#\s@]+)(?=[/?#]|$)/i.exec(url);
  return treffer ? treffer[1].toLowerCase().replace(/^(https:.*):443$/, '$1') : null;
}

function istLokalerRechner(url) {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(ursprung(url) || '');
}

// Ergänzt https://, lässt den Rest (auch den End-Slash) unangetastet.
function adressePruefen(eingabe) {
  let url = String(eingabe || '').trim();
  if (!url) throw new CalDavFehler('ADRESSE', 'Bitte die Server-Adresse eingeben.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'https://' + url;
  if (!ursprung(url)) throw new CalDavFehler('ADRESSE', 'Die Server-Adresse ist ungültig.');
  // Unverschlüsselt ginge das Passwort offen durchs Netz. Ausnahme: Testserver auf dem Entwicklungsrechner.
  if (!/^https:/i.test(url) && !istLokalerRechner(url)) {
    throw new CalDavFehler('ADRESSE', 'Die Server-Adresse muss mit https:// beginnen.');
  }
  return url;
}

// Löst einen href gegen die Adresse der Anfrage auf.
function aufloesen(basis, href) {
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return basis.split(':')[0] + ':' + href;
  if (href.startsWith('/')) return ursprung(basis) + href;
  const ohneAnfrage = basis.split(/[?#]/)[0];
  const ordner = ohneAnfrage.length > ursprung(basis).length
    ? ohneAnfrage.slice(0, ohneAnfrage.lastIndexOf('/') + 1) : ohneAnfrage + '/';
  return ordner + href;
}

function pfadVon(url) {
  const start = /^https?:\/\/[^/?#]+/i.exec(url);
  return (start ? url.slice(start[0].length) : url) || '/';
}

const PROPFIND_KONTO = '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>' +
  '<d:current-user-principal/><c:calendar-home-set/></d:prop></d:propfind>';

const PROPFIND_LISTEN = '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>' +
  '<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/></d:prop></d:propfind>';

const REPORT_AUFGABEN = '<?xml version="1.0" encoding="utf-8"?>' +
  '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
  '<d:prop><d:getetag/><c:calendar-data/></d:prop>' +
  '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"/></c:comp-filter></c:filter>' +
  '</c:calendar-query>';

// Multistatus -> [{ href, prop }], nur Eigenschaften mit Status 2xx.
function multistatus(text) {
  let wurzel;
  try {
    wurzel = xml.finde(xml.lesen(text), 'multistatus');
  } catch (e) {
    wurzel = null;
  }
  if (!wurzel) throw new CalDavFehler('KEIN_CALDAV', 'Der Server antwortet nicht wie ein CalDAV-Server.');
  return xml.kinder(wurzel, 'response').map((antwort) => {
    const prop = { name: 'prop', attribute: {}, kinder: [], text: '' };
    for (const propstat of xml.kinder(antwort, 'propstat')) {
      const status = xml.finde(propstat, 'status');
      if (status && !/\s2\d\d(\s|$)/.test(status.text)) continue;
      const teil = xml.finde(propstat, 'prop');
      if (teil) prop.kinder.push(...teil.kinder);
    }
    const href = xml.finde(antwort, 'href');
    return { href: href ? href.text.trim() : '', prop };
  }).filter((eintrag) => eintrag.href);
}

function listenAus(antworten) {
  const listen = [];
  for (const { href, prop } of antworten) {
    if (!xml.finde(prop, 'resourcetype', 'calendar')) continue;
    const satz = xml.finde(prop, 'supported-calendar-component-set');
    const komponenten = xml.kinder(satz, 'comp').map((k) => (k.attribute.name || '').toUpperCase());
    const anzeige = xml.finde(prop, 'displayname');
    const pfad = pfadVon(href);
    let ersatz = pfad.replace(/\/+$/, '').split('/').pop();
    try { ersatz = decodeURIComponent(ersatz); } catch (e) { /* roh anzeigen */ }
    listen.push({ id: pfad, name: (anzeige && anzeige.text.trim()) || ersatz, komponenten });
  }
  // Meldet der Server gar keine Komponenten, lieber alle Listen zeigen als keine.
  const ohneAngabe = listen.every((l) => !l.komponenten.length);
  return listen
    .filter((l) => ohneAngabe || l.komponenten.includes('VTODO'))
    .map(({ id, name }) => ({ id, name }));
}

class CalDavClient {
  // konto: { url, benutzer, passwort, home? }
  constructor(konto, fetchFunktion) {
    this.konto = konto;
    this.fetch = fetchFunktion;
    this.ursprung = ursprung(konto.url);
    this.anmeldung = 'Basic ' + base64Utf8(konto.benutzer + ':' + konto.passwort);
  }

  // Eine Anfrage, folgt Umleitungen nur auf demselben Server.
  async anfrage(methode, url, { tiefe, body } = {}) {
    for (let i = 0; i <= MAX_UMLEITUNGEN; i++) {
      // Die Zugangsdaten gehen nur an den Server, den der Nutzer eingetragen hat.
      if (ursprung(url) !== this.ursprung) {
        throw new CalDavFehler('SERVER', 'Der Server verweist auf ' + ursprung(url) +
          '. Bitte diese Adresse direkt eintragen.');
      }
      const headers = { Authorization: this.anmeldung };
      if (tiefe !== undefined) headers.Depth = String(tiefe);
      if (body) headers['Content-Type'] = 'application/xml; charset=utf-8';
      const antwort = await this.senden(url, { method: methode, headers, body, redirect: 'manual' });
      if (antwort.status === 401) {
        throw new CalDavFehler('ANMELDUNG', 'Anmeldung fehlgeschlagen: Benutzer oder Passwort ist falsch.');
      }
      const ziel = antwort.headers && antwort.headers.get('location');
      if ([301, 302, 307, 308].includes(antwort.status) && ziel) {
        url = aufloesen(url, ziel);
        continue;
      }
      return { status: antwort.status, text: await antwort.text(), url };
    }
    throw new CalDavFehler('SERVER', 'Der Server leitet zu oft um.');
  }

  async senden(url, optionen) {
    let wecker;
    const versuche = [Promise.resolve().then(() => this.fetch(url, optionen))];
    if (typeof setTimeout === 'function') {
      versuche.push(new Promise((_, ablehnen) => {
        wecker = setTimeout(() => ablehnen(new Error('Zeitüberschreitung')), ZEITLIMIT_MS);
      }));
    }
    try {
      return await Promise.race(versuche);
    } catch (e) {
      const detail = optionen.method + ': ' + (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : e);
      if (e && e.name === 'NotAllowedError') {
        throw new CalDavFehler('BERECHTIGUNG',
          'Zugriff noch nicht erlaubt. Bitte in der Pebble-App bei TickDone das Internet erlauben.', detail);
      }
      throw new CalDavFehler('NICHT_ERREICHBAR', 'Server nicht erreichbar.', detail);
    } finally {
      if (wecker !== undefined) clearTimeout(wecker);
    }
  }

  async dav(methode, url, tiefe, body) {
    const antwort = await this.anfrage(methode, url, { tiefe, body });
    if (antwort.status !== 207) {
      throw new CalDavFehler(antwort.status >= 500 ? 'SERVER' : 'KEIN_CALDAV',
        'Der Server meldet HTTP ' + antwort.status + ' auf ' + methode + '.');
    }
    return { eintraege: multistatus(antwort.text), url: antwort.url };
  }

  // Kandidaten: eingegebene Adresse, .well-known/caldav, /caldav/, /radicale/.
  kandidaten() {
    const basis = this.konto.url.replace(/\/+$/, '');
    return [this.konto.url, this.ursprung + '/.well-known/caldav', basis + '/caldav/', basis + '/radicale/']
      .filter((url, i, alle) => alle.indexOf(url) === i);
  }

  async homeVon(url) {
    const konto = await this.dav('PROPFIND', url, 0, PROPFIND_KONTO);
    const home = (antwort) => {
      for (const { prop } of antwort.eintraege) {
        const href = xml.finde(prop, 'calendar-home-set', 'href');
        if (href && href.text.trim()) return aufloesen(antwort.url, href.text.trim());
      }
      return null;
    };
    const direkt = home(konto);
    if (direkt) return direkt;
    for (const { prop } of konto.eintraege) {
      const principal = xml.finde(prop, 'current-user-principal', 'href');
      if (principal && principal.text.trim()) {
        const ziel = aufloesen(konto.url, principal.text.trim());
        return home(await this.dav('PROPFIND', ziel, 0, PROPFIND_KONTO)) || ziel;
      }
    }
    throw new CalDavFehler('KEIN_CALDAV', 'Unter dieser Adresse wurde kein CalDAV-Konto gefunden.');
  }

  async findeHome() {
    let letzter;
    for (const url of this.kandidaten()) {
      try {
        return await this.homeVon(url);
      } catch (e) {
        // Anmeldung falsch, keine Verbindung, keine Berechtigung: andere Pfade ändern daran nichts.
        if (!(e instanceof CalDavFehler) || !['KEIN_CALDAV', 'SERVER'].includes(e.code)) throw e;
        letzter = letzter || e;
      }
    }
    throw letzter;
  }

  // Liefert { home, listen }. Der gespeicherte Ort spart die Suche; stimmt er nicht mehr, wird neu gesucht.
  async ladeListen() {
    if (this.konto.home) {
      try {
        return { home: this.konto.home, listen: await this.listenUnter(this.konto.home) };
      } catch (e) {
        if (!(e instanceof CalDavFehler) || e.code !== 'KEIN_CALDAV') throw e;
      }
    }
    const home = await this.findeHome();
    return { home, listen: await this.listenUnter(home) };
  }

  async listenUnter(home) {
    return listenAus((await this.dav('PROPFIND', home, 1, PROPFIND_LISTEN)).eintraege);
  }

  // Alle Aufgaben einer Liste in einem REPORT: [{ href, etag, ical }].
  async ladeRohAufgaben(listenId) {
    const url = aufloesen(this.konto.url, listenId);
    const { eintraege } = await this.dav('REPORT', url, 1, REPORT_AUFGABEN);
    return eintraege.map(({ href, prop }) => {
      const etag = xml.finde(prop, 'getetag');
      const daten = xml.finde(prop, 'calendar-data');
      return { href, etag: etag ? etag.text.trim() : null, ical: daten ? daten.text : '' };
    }).filter((aufgabe) => aufgabe.ical);
  }
}

module.exports = { CalDavClient, CalDavFehler, adressePruefen, aufloesen, ursprung };
