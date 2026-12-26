// Kleiner XML-Leser für WebDAV-Antworten. Im Plugin gibt es keinen DOMParser.
// Präfixe werden entfernt: <D:href> und <href> ergeben beide den Namen "href".

const ENTITAETEN = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function entschluesseln(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (alles, name) => {
    if (name[0] === '#') {
      const zahl = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return zahl <= 0x10ffff ? String.fromCodePoint(zahl) : alles;
    }
    return ENTITAETEN[name] || alles;
  });
}

function attribute(text) {
  const ergebnis = {};
  const muster = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let treffer;
  while ((treffer = muster.exec(text))) {
    const wert = treffer[2] === undefined ? treffer[3] : treffer[2];
    ergebnis[treffer[1].replace(/^.*:/, '')] = entschluesseln(wert);
  }
  return ergebnis;
}

// Liefert einen Wurzelknoten { name, attribute, kinder, text }. Wirft bei kaputtem XML.
function lesen(quelle) {
  const wurzel = { name: '', attribute: {}, kinder: [], text: '' };
  const stapel = [wurzel];
  const muster = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([^\s>/]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g;
  let treffer;
  while ((treffer = muster.exec(quelle))) {
    const oben = stapel[stapel.length - 1];
    if (treffer[1] !== undefined) {
      oben.text += treffer[1];
    } else if (treffer[5] !== undefined) {
      oben.text += entschluesseln(treffer[5]);
    } else if (treffer[3] !== undefined) {
      const name = treffer[3].replace(/^.*:/, '');
      if (treffer[2]) {
        if (stapel.length < 2 || oben.name !== name) throw new Error('XML: unerwartetes </' + name + '>');
        stapel.pop();
        continue;
      }
      const knoten = { name, attribute: attribute(treffer[4]), kinder: [], text: '' };
      oben.kinder.push(knoten);
      if (!/\/\s*$/.test(treffer[4])) stapel.push(knoten);
    }
  }
  if (stapel.length !== 1 || !wurzel.kinder.length) throw new Error('XML: unvollständig');
  return wurzel;
}

function kinder(knoten, name) {
  return knoten ? knoten.kinder.filter((k) => k.name === name) : [];
}

// Folgt einem Pfad aus Kindnamen, sonst null.
function finde(knoten, ...pfad) {
  for (const name of pfad) {
    knoten = kinder(knoten, name)[0];
    if (!knoten) return null;
  }
  return knoten;
}

module.exports = { lesen, kinder, finde };
