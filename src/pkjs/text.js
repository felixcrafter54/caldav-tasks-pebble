// Kürzt einen Text auf höchstens maxBytes UTF-8-Bytes, ohne ein Zeichen zu zerschneiden.
function kuerzen(text, maxBytes) {
  var sauber = String(text).replace(/\s+/g, ' ').trim();
  if (bytes(sauber) <= maxBytes) return sauber;
  var ergebnis = '';
  var laenge = 3; // für das Auslassungszeichen
  for (var zeichen of sauber) {
    laenge += bytes(zeichen);
    if (laenge > maxBytes) break;
    ergebnis += zeichen;
  }
  return ergebnis.trim() + '…';
}

function bytes(text) {
  var summe = 0;
  for (var zeichen of text) {
    var punkt = zeichen.codePointAt(0);
    summe += punkt < 0x80 ? 1 : punkt < 0x800 ? 2 : punkt < 0x10000 ? 3 : 4;
  }
  return summe;
}

module.exports = { kuerzen: kuerzen, bytes: bytes };
