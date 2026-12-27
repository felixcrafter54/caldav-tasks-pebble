// When a task is due, for every way calendar apps write it: a date alone, UTC, a time zone, or
// floating local time. Uses no Pebble APIs, so it can be tested with Node.
const { propertiesOf, unfold, parseLine } = require('./vtodo');

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DAY_MS = 24 * 60 * 60 * 1000;

// "20260705T143000Z" -> { wall, date, utc }; wall is the time as written, as if it were UTC, in ms.
// null if it isn't a valid date.
function parseDate(text) {
  const match = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/i.exec(text.trim());
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map((part) => Number(part || 0));
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const date = new Date(wall);
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  return { wall, date: match[4] === undefined, utc: !!match[7] };
}

// The moment at which the phone's clock shows this time
function fromLocal(wall) {
  const d = new Date(wall);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
}

// Milliseconds a zone is ahead of UTC at a moment. Throws if the phone doesn't know the zone.
function offsetIn(zone, time) {
  const values = {};
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric',
    month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  for (const { type, value } of format.formatToParts(new Date(time))) values[type] = Number(value);
  return Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second) - time;
}

// By the phone's own time zones. Some apps put something before the name, such as
// "/freeassociation.sourceforge.net/Europe/Berlin". null if there is none of this name.
function fromKnownZone(wall, tzid) {
  const parts = tzid.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const zone = parts.slice(i).join('/');
    try {
      return wall - offsetIn(zone, wall - offsetIn(zone, wall));
    } catch (e) { /* try the rest of the name */ }
  }
  return null;
}

// The parts of the VTIMEZONE with this name, each { name: value }
function observancesOf(ical, tzid) {
  let zone = null;
  let part = null;
  for (const line of unfold(ical)) {
    const property = parseLine(line);
    if (!property) continue;
    const component = property.value.trim().toUpperCase();
    if (property.name === 'BEGIN' && component === 'VTIMEZONE') {
      zone = { id: '', parts: [] };
    } else if (zone && property.name === 'END' && component === 'VTIMEZONE') {
      if (zone.id === tzid) return zone.parts;
      zone = null;
    } else if (zone && property.name === 'BEGIN') {
      zone.parts.push(part = { RDATE: '' });
    } else if (zone && property.name === 'END') {
      part = null;
    } else if (part) {
      part[property.name] = property.name === 'RDATE' ? part.RDATE + ',' + property.value : property.value.trim();
    } else if (zone && property.name === 'TZID') {
      zone.id = property.value.trim();
    }
  }
  return [];
}

function parseOffset(text) {
  const match = /^([+-])(\d\d)(\d\d)/.exec(text || '');
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) * 60000 : null;
}

// When a yearly rule such as "FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU" applies in a year
function yearlyOnset(start, rule, year) {
  const first = new Date(start);
  const month = rule.BYMONTH ? Number(rule.BYMONTH) - 1 : first.getUTCMonth();
  const time = start - Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate());
  const match = /^([+-]?\d)(SU|MO|TU|WE|TH|FR|SA)$/.exec(rule.BYDAY || '');
  if (!match) return Date.UTC(year, month, first.getUTCDate()) + time;
  const [nth, weekday] = [Number(match[1]), WEEKDAYS.indexOf(match[2])];
  const edge = Date.UTC(year, nth > 0 ? month : month + 1, nth > 0 ? 1 : 0); // first or last day of the month
  const days = nth > 0 ? (weekday - new Date(edge).getUTCDay() + 7) % 7 + (nth - 1) * 7
    : -((new Date(edge).getUTCDay() - weekday + 7) % 7) + (nth + 1) * 7;
  return edge + days * DAY_MS + time;
}

// The last time up to wall at which this part of a time zone began to apply, null if it hadn't yet
function lastOnset(part, wall) {
  const start = parseDate(part.DTSTART || '');
  if (!start) return null;
  const onsets = [start.wall];
  for (const text of part.RDATE.split(',')) {
    const date = parseDate(text);
    if (date) onsets.push(date.wall);
  }
  if (/FREQ=YEARLY/i.test(part.RRULE || '')) {
    const rule = {};
    for (const [, key, value] of part.RRULE.toUpperCase().matchAll(/([A-Z]+)=([^;]*)/g)) rule[key] = value;
    const until = parseDate(rule.UNTIL || '');
    const year = new Date(wall).getUTCFullYear();
    for (const y of [year - 1, year]) {
      const onset = yearlyOnset(start.wall, rule, y);
      if (onset >= start.wall && !(until && onset > until.wall + DAY_MS)) onsets.push(onset);
    }
  }
  const past = onsets.filter((onset) => onset <= wall);
  return past.length ? Math.max(...past) : null;
}

// By the rules that come with the task, for names only the app that wrote it knows. null without them.
function fromOwnRules(wall, tzid, ical) {
  let latest = null;
  for (const part of observancesOf(ical, tzid)) {
    const offset = parseOffset(part.TZOFFSETTO);
    const onset = lastOnset(part, wall);
    if (offset !== null && onset !== null && (!latest || onset > latest.onset)) latest = { onset, offset };
  }
  return latest && wall - latest.offset;
}

// iCalendar text -> { time, allDay }, time in ms; null if the task has no due date. Without a time of
// its own the task is due all day, and time is when that day starts on the phone.
function dueOf(ical) {
  const property = (propertiesOf(ical) || []).find((p) => p.name === 'DUE');
  const due = property && parseDate(property.value);
  if (!due) return null;
  if (due.date) return { time: fromLocal(due.wall), allDay: true };
  const tzid = property.params.TZID;
  let time = due.utc ? due.wall : null;
  if (time === null && tzid) time = fromKnownZone(due.wall, tzid);
  if (time === null && tzid) time = fromOwnRules(due.wall, tzid, ical);
  if (time === null) time = fromLocal(due.wall);
  // Apps that only know dates may write them as midnight
  const local = new Date(time);
  return { time, allDay: local.getHours() === 0 && local.getMinutes() === 0 && local.getSeconds() === 0 };
}

// Whether the task is due on the day that now is on the phone
function isDueToday(ical, now) {
  const due = dueOf(ical);
  return !!due && new Date(due.time).toDateString() === now.toDateString();
}

module.exports = { dueOf, isDueToday };
