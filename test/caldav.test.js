const test = require('node:test');
const assert = require('node:assert');
const { CalDavClient, checkAddress, resolve } = require('../src/plugin/caldav');

const ACCOUNT = { url: 'https://cal.example.com', user: 'test', password: 'secret-ä' };

function ms(...responses) {
  return '<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">' +
    responses.join('') + '</multistatus>';
}
function entry(href, prop, status = '200 OK') {
  return `<response><href>${href}</href><propstat><prop>${prop}</prop><status>HTTP/1.1 ${status}</status></propstat></response>`;
}
const HOME = ms(entry('/', '<C:calendar-home-set><href>/test/</href></C:calendar-home-set>'));
function list(href, name, ...components) {
  return entry(href, `<resourcetype><C:calendar/><collection/></resourcetype><displayname>${name}</displayname>` +
    (components.length ? `<C:supported-calendar-component-set>${components.map((k) => `<C:comp name="${k}"/>`).join('')}</C:supported-calendar-component-set>` : ''));
}

// routes: { 'METHOD path': [status, text, headers] }, anything else is a 404
function server(routes) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, ...options });
    const [status, text = '', headers = {}] = routes[options.method + ' ' + url.replace(/^https:\/\/[^/]+/, '')] || [404];
    return { status, headers: { get: (n) => headers[n.toLowerCase()] || null }, text: async () => text };
  };
  return { fetch, calls, client: (extra) => new CalDavClient({ ...ACCOUNT, ...extra }, fetch) };
}
const code = (expected) => (e) => { assert.strictEqual(e.code, expected); return true; };

test('finds lists and shows only those with VTODO', async () => {
  const s = server({
    'PROPFIND ': [207, HOME],
    'PROPFIND /test/': [207, ms(
      entry('/test/', '<resourcetype><principal/></resourcetype>'),
      list('/test/a/', 'Shopping &amp; Co', 'VTODO'),
      list('/test/b/', 'Events', 'VEVENT'))],
  });
  const { home, lists } = await s.client().loadLists();
  assert.strictEqual(home, 'https://cal.example.com/test/');
  assert.deepStrictEqual(lists, [{ id: '/test/a/', name: 'Shopping & Co' }]);
  assert.strictEqual(s.calls[1].headers.Depth, '1');
  const expected = 'Basic ' + Buffer.from('test:secret-ä', 'utf8').toString('base64');
  assert.strictEqual(s.calls[0].headers.Authorization, expected);
});

test('shows every list if no components are reported, and the path if there is no name', async () => {
  const s = server({ 'PROPFIND /h/': [207, ms(list('/h/m%C3%BCsli/', ''), list('/h/b/', 'B'))] });
  const { lists } = await s.client({ home: 'https://cal.example.com/h/' }).loadLists();
  assert.deepStrictEqual(lists.map((l) => l.name), ['müsli', 'B']);
});

test('goes through the principal if calendar-home-set is missing (404 propstat)', async () => {
  const s = server({
    'PROPFIND ': [207, ms('<response><href>/</href>' +
      '<propstat><prop><current-user-principal><href>/p/</href></current-user-principal></prop><status>HTTP/1.1 200 OK</status></propstat>' +
      '<propstat><prop><C:calendar-home-set><href>/wrong/</href></C:calendar-home-set></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>')],
    'PROPFIND /p/': [207, HOME],
    'PROPFIND /test/': [207, ms(list('/test/a/', 'A', 'VTODO'))],
  });
  assert.strictEqual((await s.client().loadLists()).lists.length, 1);
});

test('tries .well-known, follows the redirect and keeps the trailing slash', async () => {
  const s = server({
    'PROPFIND /.well-known/caldav': [301, '', { location: '/dav/' }],
    'PROPFIND /dav/': [207, HOME],
    'PROPFIND /test/': [207, ms(list('/test/a/', 'A', 'VTODO'))],
  });
  assert.strictEqual((await s.client().loadLists()).lists[0].name, 'A');
});

test('then tries /caldav/ and /radicale/', async () => {
  const s = server({ 'PROPFIND /radicale/': [207, HOME], 'PROPFIND /test/': [207, ms()] });
  await s.client().loadLists();
  assert.deepStrictEqual(s.calls.slice(0, 4).map((a) => a.url.slice(23)),
    ['', '/.well-known/caldav', '/caldav/', '/radicale/']);
});

test('stops at once on a 401', async () => {
  const s = server({ 'PROPFIND ': [401] });
  await assert.rejects(s.client().loadLists(), code('AUTH'));
  assert.strictEqual(s.calls.length, 1);
});

test('never sends credentials to another server', async () => {
  const s = server({ 'PROPFIND ': [302, '', { location: 'https://evil.example.org/' }] });
  await assert.rejects(s.client().findHome());
  assert.ok(s.calls.every((a) => a.url.startsWith('https://cal.example.com')));
});

test('searches again if the stored home no longer works', async () => {
  const s = server({ 'PROPFIND ': [207, HOME], 'PROPFIND /test/': [207, ms()] });
  const { home } = await s.client({ home: 'https://cal.example.com/old/' }).loadLists();
  assert.strictEqual(home, 'https://cal.example.com/test/');
});

test('tells a missing permission from a network error', async () => {
  const failing = (error) => new CalDavClient(ACCOUNT, async () => { throw error; }).loadLists();
  await assert.rejects(failing(Object.assign(new Error('x'), { name: 'NotAllowedError' })), code('PERMISSION'));
  await assert.rejects(failing(new TypeError('x')), code('UNREACHABLE'));
});

test('reports HTML instead of XML as NOT_CALDAV', async () => {
  const s = server({ 'PROPFIND /h/': [207, '<html><br><p>x</html>'] });
  await assert.rejects(s.client().dav('PROPFIND', 'https://cal.example.com/h/', 1, ''), code('NOT_CALDAV'));
});

test('reads tasks with REPORT, from CDATA too', async () => {
  const s = server({ 'REPORT /test/a/': [207, ms(
    entry('/test/a/1.ics', '<getetag>"e1"</getetag><C:calendar-data>A&#13;\nB</C:calendar-data>'),
    entry('/test/a/2.ics', '<getetag>"e2"</getetag><C:calendar-data><![CDATA[A<B]]></C:calendar-data>'))] });
  assert.deepStrictEqual(await s.client().loadRawTasks('/test/a/'), [
    { href: '/test/a/1.ics', etag: '"e1"', ical: 'A\r\nB' }, { href: '/test/a/2.ics', etag: '"e2"', ical: 'A<B' }]);
  assert.match(s.calls[0].body, /VTODO/);
});

test('address: adds the scheme, keeps the slash, refuses http', () => {
  assert.strictEqual(checkAddress(' cal.example.com/dav/ '), 'https://cal.example.com/dav/');
  assert.throws(() => checkAddress('http://cal.example.com'), code('INSECURE_ADDRESS'));
  assert.throws(() => checkAddress('http://localhost.example.com'), code('INSECURE_ADDRESS'));
  assert.throws(() => checkAddress('https://name:pw@example.com'), code('BAD_ADDRESS'));
  assert.throws(() => checkAddress(''), code('BAD_ADDRESS'));
  assert.strictEqual(checkAddress('http://localhost:5232/'), 'http://localhost:5232/');
});

test('resolves relative addresses', () => {
  assert.strictEqual(resolve('https://a.de/x/y', 'z'), 'https://a.de/x/z');
  assert.strictEqual(resolve('https://a.de', '/z/'), 'https://a.de/z/');
  assert.strictEqual(resolve('https://a.de', 'z'), 'https://a.de/z');
});
