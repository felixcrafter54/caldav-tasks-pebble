// CalDAV access over fetch. Uses no Pebble APIs, so it can be tested with Node.
const xml = require('./xml');
const { parseTask } = require('./vtodo');

const MAX_REDIRECTS = 3;

// Carries a code, never a text for the user: the watch and the settings page translate it.
// Codes: NOT_CONFIGURED, BAD_ADDRESS, INSECURE_ADDRESS, AUTH, PERMISSION, UNREACHABLE, NOT_CALDAV,
// SERVER, FOREIGN_REDIRECT, MISSING_USER, MISSING_PASSWORD, UNKNOWN
// and when saving: GONE (no such task), FORBIDDEN, CONFLICT (changed elsewhere, twice in a row)
class CalDavError extends Error {
  constructor(code, detail) {
    super(code + (detail ? ': ' + detail : ''));
    this.name = 'CalDavError';
    this.code = code;
    this.detail = detail || '';
  }
}

function base64Utf8(text) {
  const binary = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g,
    (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return btoa(binary);
}

// "https://host:port" of a URL in lower case; null if it isn't an http(s) URL.
function originOf(url) {
  const match = /^(https?:\/\/[^/?#\s@]+)(?=[/?#]|$)/i.exec(url);
  return match ? match[1].toLowerCase().replace(/^(https:.*):443$|^(http:.*):80$/, '$1$2') : null;
}

// Without the port
function hostOf(url) {
  return (originOf(url) || '').replace(/^https?:\/\/|:\d+$/g, '');
}

// Whether the address itself shows that the server is in the local network
function isLocalAddress(url) {
  return /^((10|127)(\.\d+){3}|(192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))(\.\d+){2}|\[(::1|f[cde][^\]]*)\]|[^.:]+|.*\.local)$/.test(hostOf(url));
}

function isLocalhost(url) {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(originOf(url) || '');
}

// Adds https:// if missing and leaves everything else (including a trailing slash) alone.
// allowHttp: the user agreed on the settings page to connect without encryption.
function checkAddress(input, allowHttp = false) {
  let url = String(input || '').trim();
  if (!url) throw new CalDavError('BAD_ADDRESS');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'https://' + url;
  if (!originOf(url)) throw new CalDavError('BAD_ADDRESS');
  // Plain HTTP exposes the password, so the user has to agree to it. Exception: a test server on
  // the development machine.
  if (!/^https:/i.test(url) && allowHttp !== true && !isLocalhost(url)) throw new CalDavError('INSECURE_ADDRESS');
  return url;
}

// Resolves an href against the URL of the request it came from.
function resolve(base, href) {
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return base.split(':')[0] + ':' + href;
  if (href.startsWith('/')) return originOf(base) + href;
  const withoutQuery = base.split(/[?#]/)[0];
  const folder = withoutQuery.length > originOf(base).length
    ? withoutQuery.slice(0, withoutQuery.lastIndexOf('/') + 1) : withoutQuery + '/';
  return folder + href;
}

function pathOf(url) {
  const start = /^https?:\/\/[^/?#]+/i.exec(url);
  return (start ? url.slice(start[0].length) : url) || '/';
}

const PROPFIND_ACCOUNT = '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>' +
  '<d:current-user-principal/><c:calendar-home-set/></d:prop></d:propfind>';

const PROPFIND_LISTS = '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>' +
  '<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/></d:prop></d:propfind>';

const reportTasks = (filter) => '<?xml version="1.0" encoding="utf-8"?>' +
  '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
  '<d:prop><d:getetag/><c:calendar-data/></d:prop>' +
  '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO">' + filter + '</c:comp-filter></c:comp-filter></c:filter>' +
  '</c:calendar-query>';

const REPORT_TASKS = reportTasks('');

function escapeXml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Multistatus -> [{ href, prop }], keeping only properties with a 2xx status.
function parseMultistatus(text) {
  let root;
  try {
    root = xml.find(xml.parse(text), 'multistatus');
  } catch (e) {
    root = null;
  }
  if (!root) throw new CalDavError('NOT_CALDAV', 'no multistatus');
  return xml.children(root, 'response').map((response) => {
    const prop = { name: 'prop', attributes: {}, children: [], text: '' };
    for (const propstat of xml.children(response, 'propstat')) {
      const status = xml.find(propstat, 'status');
      if (status && !/\s2\d\d(\s|$)/.test(status.text)) continue;
      const part = xml.find(propstat, 'prop');
      if (part) prop.children.push(...part.children);
    }
    const href = xml.find(response, 'href');
    return { href: href ? href.text.trim() : '', prop };
  }).filter((entry) => entry.href);
}

function listsFrom(entries) {
  const lists = [];
  for (const { href, prop } of entries) {
    if (!xml.find(prop, 'resourcetype', 'calendar')) continue;
    const set = xml.find(prop, 'supported-calendar-component-set');
    const components = xml.children(set, 'comp').map((c) => (c.attributes.name || '').toUpperCase());
    const displayName = xml.find(prop, 'displayname');
    const path = pathOf(href);
    let fallback = path.replace(/\/+$/, '').split('/').pop();
    try { fallback = decodeURIComponent(fallback); } catch (e) { /* show it undecoded */ }
    lists.push({ id: path, name: (displayName && displayName.text.trim()) || fallback, components });
  }
  // If the server reports no components at all, show every list rather than none.
  const unreported = lists.every((list) => !list.components.length);
  return lists
    .filter((list) => unreported || list.components.includes('VTODO'))
    .map(({ id, name }) => ({ id, name }));
}

function checkSaved(status) {
  if (status >= 200 && status < 300) return;
  throw new CalDavError(status === 403 ? 'FORBIDDEN' : 'SERVER', 'PUT: HTTP ' + status);
}

class CalDavClient {
  // account: { url, user, password, home? }
  constructor(account, fetchFunction) {
    this.account = account;
    this.fetch = fetchFunction;
    this.origin = originOf(account.url);
    this.authorization = 'Basic ' + base64Utf8(account.user + ':' + account.password);
  }

  // One request, following redirects only within the same server.
  async request(method, url, { depth, body, headers: extra } = {}) {
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      // Credentials only ever go to the server the user entered.
      if (originOf(url) !== this.origin) throw new CalDavError('FOREIGN_REDIRECT', originOf(url) || '');
      const headers = { Authorization: this.authorization };
      if (depth !== undefined) headers.Depth = String(depth);
      if (body) headers['Content-Type'] = 'application/xml; charset=utf-8';
      Object.assign(headers, extra);
      const response = await this.send(url, { method, headers, body, redirect: 'manual' });
      if (response.status === 401) throw new CalDavError('AUTH', method + ': HTTP 401');
      const target = response.headers && response.headers.get('location');
      if ([301, 302, 307, 308].includes(response.status) && target) {
        url = resolve(url, target);
        continue;
      }
      return { status: response.status, text: await response.text(), url };
    }
    throw new CalDavError('SERVER', 'too many redirects');
  }

  // Without a timeout of its own: the phone doesn't let plugins use setTimeout.
  async send(url, options) {
    try {
      return await this.fetch(url, options);
    } catch (e) {
      const detail = options.method + ': ' + (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : e);
      throw new CalDavError(e && e.name === 'NotAllowedError' ? 'PERMISSION' : 'UNREACHABLE', detail);
    }
  }

  async dav(method, url, depth, body) {
    const response = await this.request(method, url, { depth, body });
    if (response.status !== 207) {
      throw new CalDavError(response.status >= 500 ? 'SERVER' : 'NOT_CALDAV',
        method + ': HTTP ' + response.status);
    }
    return { entries: parseMultistatus(response.text), url: response.url };
  }

  // The address as entered, .well-known/caldav, /caldav/, /radicale/.
  candidates() {
    const base = this.account.url.replace(/\/+$/, '');
    return [this.account.url, this.origin + '/.well-known/caldav', base + '/caldav/', base + '/radicale/']
      .filter((url, i, all) => all.indexOf(url) === i);
  }

  async homeFrom(url) {
    const answer = await this.dav('PROPFIND', url, 0, PROPFIND_ACCOUNT);
    const homeIn = ({ entries, url: base }) => {
      for (const { prop } of entries) {
        const href = xml.find(prop, 'calendar-home-set', 'href');
        if (href && href.text.trim()) return resolve(base, href.text.trim());
      }
      return null;
    };
    const direct = homeIn(answer);
    if (direct) return direct;
    for (const { prop } of answer.entries) {
      const href = xml.find(prop, 'current-user-principal', 'href');
      if (href && href.text.trim()) {
        const principal = resolve(answer.url, href.text.trim());
        return homeIn(await this.dav('PROPFIND', principal, 0, PROPFIND_ACCOUNT)) || principal;
      }
    }
    throw new CalDavError('NOT_CALDAV', 'no principal');
  }

  async findHome() {
    let first;
    for (const url of this.candidates()) {
      try {
        return await this.homeFrom(url);
      } catch (e) {
        // Wrong credentials, no connection, no permission: another path won't change that.
        if (!(e instanceof CalDavError) || !['NOT_CALDAV', 'SERVER'].includes(e.code)) throw e;
        first = first || e;
      }
    }
    throw first;
  }

  // Returns { home, lists }. A stored home saves the discovery; if it no longer works, search again.
  async loadLists() {
    if (this.account.home) {
      try {
        return { home: this.account.home, lists: await this.listsUnder(this.account.home) };
      } catch (e) {
        if (!(e instanceof CalDavError) || e.code !== 'NOT_CALDAV') throw e;
      }
    }
    const home = await this.findHome();
    return { home, lists: await this.listsUnder(home) };
  }

  async listsUnder(home) {
    return listsFrom((await this.dav('PROPFIND', home, 1, PROPFIND_LISTS)).entries);
  }

  // Every task of a list in one REPORT: [{ href, etag, ical }].
  async loadRawTasks(listId, body = REPORT_TASKS) {
    const { entries } = await this.dav('REPORT', resolve(this.account.url, listId), 1, body);
    return entries.map(({ href, prop }) => {
      const etag = xml.find(prop, 'getetag');
      const data = xml.find(prop, 'calendar-data');
      return { href, etag: etag ? etag.text.trim() : null, ical: data ? data.text : '' };
    }).filter((task) => task.ical);
  }

  // The current state of one task. The server's filter also finds UIDs that only contain this one.
  async loadRawTask(listId, uid) {
    const isIt = (task) => (parseTask(task.ical) || {}).uid === uid;
    const filter = '<c:prop-filter name="UID"><c:text-match collation="i;octet">' + escapeXml(uid) +
      '</c:text-match></c:prop-filter>';
    const found = (await this.loadRawTasks(listId, reportTasks(filter))).find(isIt) ||
      (await this.loadRawTasks(listId)).find(isIt); // for servers that can't filter by UID
    if (!found) throw new CalDavError('GONE');
    return found;
  }

  // Applies change(ical) to a task and saves it, unless someone else changed the task in between:
  // then the change is applied once more, to the new state. change returns the same text if there
  // is nothing to do.
  async changeTask(listId, uid, change) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const { href, etag, ical } = await this.loadRawTask(listId, uid);
      const body = change(ical);
      if (body === ical) return;
      // Without an ETag a change made elsewhere could be overwritten unnoticed
      if (!etag) throw new CalDavError('SERVER', 'no ETag');
      const { status } = await this.request('PUT', resolve(this.account.url, href), {
        body, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'If-Match': etag },
      });
      if (status !== 412) return checkSaved(status);
    }
    throw new CalDavError('CONFLICT', 'PUT: HTTP 412');
  }

  // Creates a task. If there is already one with this UID, it is from an earlier attempt whose
  // answer got lost, and stays as it is.
  async createTask(listId, uid, ical) {
    const folder = resolve(this.account.url, listId).replace(/\/*$/, '/');
    const { status } = await this.request('PUT', folder + encodeURIComponent(uid) + '.ics', {
      body: ical, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'If-None-Match': '*' },
    });
    if (status !== 412) checkSaved(status);
  }
}

module.exports = { CalDavClient, CalDavError, checkAddress, resolve, originOf, hostOf, isLocalAddress };
