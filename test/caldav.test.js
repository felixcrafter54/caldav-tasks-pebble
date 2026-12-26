const test = require('node:test');
const assert = require('node:assert');
const { CalDavClient, adressePruefen, aufloesen } = require('../src/plugin/caldav');

const KONTO = { url: 'https://cal.example.com', benutzer: 'test', passwort: 'geheim-ä' };

function ms(...antworten) {
  return '<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">' +
    antworten.join('') + '</multistatus>';
}
function eintrag(href, prop, status = '200 OK') {
  return `<response><href>${href}</href><propstat><prop>${prop}</prop><status>HTTP/1.1 ${status}</status></propstat></response>`;
}
const HOME = ms(eintrag('/', '<C:calendar-home-set><href>/test/</href></C:calendar-home-set>'));
function liste(href, name, ...komponenten) {
  return eintrag(href, `<resourcetype><C:calendar/><collection/></resourcetype><displayname>${name}</displayname>` +
    (komponenten.length ? `<C:supported-calendar-component-set>${komponenten.map((k) => `<C:comp name="${k}"/>`).join('')}</C:supported-calendar-component-set>` : ''));
}

// routen: { 'METHODE pfad': [status, text, header] }, alles andere ist 404
function server(routen) {
  const aufrufe = [];
  const fetch = async (url, optionen) => {
    aufrufe.push({ url, ...optionen });
    const [status, text = '', kopf = {}] = routen[optionen.method + ' ' + url.replace(/^https:\/\/[^/]+/, '')] || [404];
    return { status, headers: { get: (n) => kopf[n.toLowerCase()] || null }, text: async () => text };
  };
  return { fetch, aufrufe, client: (extra) => new CalDavClient({ ...KONTO, ...extra }, fetch) };
}
const code = (erwartet) => (e) => { assert.strictEqual(e.code, erwartet); return true; };

test('findet Listen und zeigt nur solche mit VTODO', async () => {
  const s = server({
    'PROPFIND ': [207, HOME],
    'PROPFIND /test/': [207, ms(
      eintrag('/test/', '<resourcetype><principal/></resourcetype>'),
      liste('/test/a/', 'Einkauf &amp; Co', 'VTODO'),
      liste('/test/b/', 'Termine', 'VEVENT'))],
  });
  const { home, listen } = await s.client().ladeListen();
  assert.strictEqual(home, 'https://cal.example.com/test/');
  assert.deepStrictEqual(listen, [{ id: '/test/a/', name: 'Einkauf & Co' }]);
  assert.strictEqual(s.aufrufe[1].headers.Depth, '1');
  const erwartet = 'Basic ' + Buffer.from('test:geheim-ä', 'utf8').toString('base64');
  assert.strictEqual(s.aufrufe[0].headers.Authorization, erwartet);
});

test('ohne Angabe von Komponenten werden alle Listen gezeigt, ohne Namen der Pfad', async () => {
  const s = server({ 'PROPFIND /h/': [207, ms(liste('/h/m%C3%BCll/', ''), liste('/h/b/', 'B'))] });
  const { listen } = await s.client({ home: 'https://cal.example.com/h/' }).ladeListen();
  assert.deepStrictEqual(listen.map((l) => l.name), ['müll', 'B']);
});

test('geht über den Principal, wenn calendar-home-set fehlt (404-propstat)', async () => {
  const s = server({
    'PROPFIND ': [207, ms('<response><href>/</href>' +
      '<propstat><prop><current-user-principal><href>/p/</href></current-user-principal></prop><status>HTTP/1.1 200 OK</status></propstat>' +
      '<propstat><prop><C:calendar-home-set><href>/falsch/</href></C:calendar-home-set></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>')],
    'PROPFIND /p/': [207, HOME],
    'PROPFIND /test/': [207, ms(liste('/test/a/', 'A', 'VTODO'))],
  });
  assert.strictEqual((await s.client().ladeListen()).listen.length, 1);
});

test('probiert .well-known, folgt der Umleitung und behält den End-Slash', async () => {
  const s = server({
    'PROPFIND /.well-known/caldav': [301, '', { location: '/dav/' }],
    'PROPFIND /dav/': [207, HOME],
    'PROPFIND /test/': [207, ms(liste('/test/a/', 'A', 'VTODO'))],
  });
  assert.strictEqual((await s.client().ladeListen()).listen[0].name, 'A');
});

test('probiert danach /caldav/ und /radicale/', async () => {
  const s = server({ 'PROPFIND /radicale/': [207, HOME], 'PROPFIND /test/': [207, ms()] });
  await s.client().ladeListen();
  assert.deepStrictEqual(s.aufrufe.slice(0, 4).map((a) => a.url.slice(23)),
    ['', '/.well-known/caldav', '/caldav/', '/radicale/']);
});

test('bricht bei 401 sofort ab', async () => {
  const s = server({ 'PROPFIND ': [401] });
  await assert.rejects(s.client().ladeListen(), code('ANMELDUNG'));
  assert.strictEqual(s.aufrufe.length, 1);
});

test('schickt Zugangsdaten nie an einen fremden Server', async () => {
  const s = server({ 'PROPFIND ': [302, '', { location: 'https://boese.example.org/' }] });
  await assert.rejects(s.client().findeHome());
  assert.ok(s.aufrufe.every((a) => a.url.startsWith('https://cal.example.com')));
});

test('sucht neu, wenn der gespeicherte Ort nicht mehr stimmt', async () => {
  const s = server({ 'PROPFIND ': [207, HOME], 'PROPFIND /test/': [207, ms()] });
  const { home } = await s.client({ home: 'https://cal.example.com/alt/' }).ladeListen();
  assert.strictEqual(home, 'https://cal.example.com/test/');
});

test('unterscheidet fehlende Berechtigung und Netzfehler', async () => {
  const mit = (fehler) => new CalDavClient(KONTO, async () => { throw fehler; }).ladeListen();
  await assert.rejects(mit(Object.assign(new Error('x'), { name: 'NotAllowedError' })), code('BERECHTIGUNG'));
  await assert.rejects(mit(new TypeError('x')), code('NICHT_ERREICHBAR'));
});

test('HTML statt XML ergibt eine klare Meldung', async () => {
  const s = server({ 'PROPFIND /h/': [207, '<html><br><p>x</html>'] });
  await assert.rejects(s.client().dav('PROPFIND', 'https://cal.example.com/h/', 1, ''), code('KEIN_CALDAV'));
});

test('liest Aufgaben per REPORT, auch aus CDATA', async () => {
  const s = server({ 'REPORT /test/a/': [207, ms(
    eintrag('/test/a/1.ics', '<getetag>"e1"</getetag><C:calendar-data>A&#13;\nB</C:calendar-data>'),
    eintrag('/test/a/2.ics', '<getetag>"e2"</getetag><C:calendar-data><![CDATA[A<B]]></C:calendar-data>'))] });
  assert.deepStrictEqual(await s.client().ladeRohAufgaben('/test/a/'), [
    { href: '/test/a/1.ics', etag: '"e1"', ical: 'A\r\nB' }, { href: '/test/a/2.ics', etag: '"e2"', ical: 'A<B' }]);
  assert.match(s.aufrufe[0].body, /VTODO/);
});

test('Adresse: Schema ergänzen, Slash behalten, http ablehnen', () => {
  assert.strictEqual(adressePruefen(' cal.example.com/dav/ '), 'https://cal.example.com/dav/');
  assert.throws(() => adressePruefen('http://cal.example.com'), code('ADRESSE'));
  assert.throws(() => adressePruefen('http://localhost.example.com'), code('ADRESSE'));
  assert.throws(() => adressePruefen('https://name:pw@example.com'), code('ADRESSE'));
  assert.throws(() => adressePruefen(''), code('ADRESSE'));
  assert.strictEqual(adressePruefen('http://localhost:5232/'), 'http://localhost:5232/');
});

test('löst relative Adressen auf', () => {
  assert.strictEqual(aufloesen('https://a.de/x/y', 'z'), 'https://a.de/x/z');
  assert.strictEqual(aufloesen('https://a.de', '/z/'), 'https://a.de/z/');
  assert.strictEqual(aufloesen('https://a.de', 'z'), 'https://a.de/z');
});
