// Vermittler zwischen dem eigenen Plugin und der Uhr. Kennt kein CalDAV.
var Sender = require('./sender');
var kuerzen = require('./text').kuerzen;

var PLUGIN = '8941bea8-f086-4eae-b077-5329813e4ef1'; // UUID dieser pbw
var MAX_LISTEN = 50;
var MAX_NAME = 63; // Bytes, passend zu NAME_BYTES in src/c/main.c
var MAX_MELDUNG = 159; // Bytes, passend zu MELDUNG_BYTES

var sender = new Sender(function (nachricht, erfolg, fehler) {
  Pebble.sendAppMessage(nachricht, erfolg, fehler);
});
var abo = null;
var statusAbo = null;
var listenGezeigt = false;

function sendeListen(instanzen) {
  var listen = instanzen.slice(0, MAX_LISTEN);
  var nachrichten = [{ ANZAHL: listen.length }];
  listen.forEach(function (instanz, i) {
    var name = instanz.properties.name || {};
    var text = (name.longText || name.shortText || {}).text || 'Ohne Namen';
    nachrichten.push({ INDEX: i, NAME: kuerzen(text, MAX_NAME) });
  });
  nachrichten.push({ FERTIG: 1 });
  sender.senden(nachrichten);
  listenGezeigt = true;
}

function sendeMeldung(text) {
  sender.senden([{ MELDUNG: kuerzen(text, MAX_MELDUNG) }]);
  listenGezeigt = false;
}

// Das Plugin meldet Fehler über die Quelle tasks/status: das Abo von tasks/list bleibt dabei stumm.
function zeigeStatus(instanz) {
  var werte = instanz ? instanz.properties : {};
  var code = werte.state ? werte.state.longText.text : '';
  var meldung = werte.message ? werte.message.longText.text : '';
  if (!meldung) return;
  // Ein kurzer Ausfall soll die schon gezeigten Listen nicht verdrängen.
  if (listenGezeigt && (code === 'NICHT_ERREICHBAR' || code === 'SERVER')) return;
  sendeMeldung(meldung);
}

function aboFehler(fehler) {
  console.log('Abo: ' + fehler.code);
  if (fehler.code === 'PERMISSION_DENIED') {
    sendeMeldung('Bitte TickDone in der Pebble-App den Zugriff auf Aufgaben erlauben.');
  } else if (!listenGezeigt) {
    sendeMeldung('Listen konnten nicht geladen werden.');
  }
}

function abonnieren(item, onData) {
  return Pebble.subscribeToSource({
    category: 'tasks', item: item, plugin: PLUGIN, limit: MAX_LISTEN, onData: onData, onError: aboFehler,
  });
}

function laden() {
  if (abo) abo.unsubscribe();
  if (statusAbo) statusAbo.unsubscribe();
  abo = abonnieren('list', function (daten) { sendeListen(daten.instances); });
  statusAbo = abonnieren('status', function (daten) { zeigeStatus(daten.instances[0]); });
}

Pebble.addEventListener('ready', laden);

Pebble.addEventListener('appmessage', function (ereignis) {
  if (ereignis.payload.NEU_LADEN) {
    listenGezeigt = false;
    laden();
  }
});
