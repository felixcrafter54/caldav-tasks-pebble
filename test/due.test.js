process.env.TZ = 'Europe/Berlin'; // the phone's time zone
const test = require('node:test');
const assert = require('node:assert');
const { dueOf, isDueToday } = require('../src/plugin/due');

const task = (due, before = '') => ['BEGIN:VCALENDAR', before, 'BEGIN:VTODO', 'UID:t', due, 'BEGIN:VALARM',
  'DUE:20200101', 'END:VALARM', 'END:VTODO', 'END:VCALENDAR', ''].filter(Boolean).join('\r\n');
const show = (due, before) => {
  const result = dueOf(task(due, before));
  return result && new Date(result.time).toISOString().slice(0, 16) + (result.allDay ? ' all day' : '');
};
// As Outlook and Exchange name and describe it
const rules = (id) => `BEGIN:VTIMEZONE\r\nTZID:${id}\r\nBEGIN:STANDARD\r\nDTSTART:16010101T020000\r\nTZOFFSETFROM:-0400\r\n` +
  'TZOFFSETTO:-0500\r\nRRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:16010101T020000\r\n' +
  'TZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nRRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE';

test('a date without a time is the whole day on the phone', () => {
  assert.strictEqual(show('DUE;VALUE=DATE:20260710'), '2026-07-09T22:00 all day');
  assert.strictEqual(show('DUE:20261210'), '2026-12-09T23:00 all day');
  assert.strictEqual(show('DUE:20260710T000000'), '2026-07-09T22:00 all day');
});

test('UTC and floating times', () => {
  assert.strictEqual(show('DUE:20260710T143000Z'), '2026-07-10T14:30');
  assert.strictEqual(show('DUE;VALUE=DATE-TIME:20260710T143000'), '2026-07-10T12:30');
});

test('time zones the phone knows, in summer and winter', () => {
  assert.strictEqual(show('DUE;TZID=America/New_York:20260710T090000'), '2026-07-10T13:00');
  assert.strictEqual(show('DUE;TZID="America/New_York":20261210T090000'), '2026-12-10T14:00');
  assert.strictEqual(show('DUE;TZID=/freeassociation.sourceforge.net/Asia/Tokyo:20260710T090000'), '2026-07-10T00:00');
  assert.strictEqual(show('DUE;TZID=/mozilla.org/20050126_1/America/Argentina/Buenos_Aires:20260710T090000'), '2026-07-10T12:00');
  // Either side of the change to summer time
  assert.strictEqual(show('DUE;TZID=Europe/London:20260329T003000'), '2026-03-29T00:30');
  assert.strictEqual(show('DUE;TZID=Europe/London:20260329T030000'), '2026-03-29T02:00');
});

test('time zones only the task itself describes', () => {
  const zone = rules('Eastern Standard Time');
  for (const [due, expected] of [['20260710T090000', '2026-07-10T13:00'], ['20261210T090000', '2026-12-10T14:00'],
    ['20260115T090000', '2026-01-15T14:00'], ['20260308T010000', '2026-03-08T06:00'], ['20260308T030000', '2026-03-08T07:00'],
    ['20261101T010000', '2026-11-01T05:00'], ['20261101T030000', '2026-11-01T08:00']]) {
    assert.strictEqual(show('DUE;TZID=Eastern Standard Time:' + due, zone), expected, due);
  }
  const last = 'BEGIN:VTIMEZONE\r\nTZID:Home\r\nBEGIN:STANDARD\r\nDTSTART:19961027T030000\r\nTZOFFSETTO:+0100\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\n' +
    'END:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:19810329T020000\r\nTZOFFSETTO:+0200\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE';
  assert.strictEqual(show('DUE;TZID=Home:20261024T120000', last), '2026-10-24T10:00');
  assert.strictEqual(show('DUE;TZID=Home:20261025T120000', last), '2026-10-25T11:00');
  // Neither known nor described: as if it were local
  assert.strictEqual(show('DUE;TZID=Nowhere:20260710T090000'), '2026-07-10T07:00');
});

test('no due date, or one that makes no sense', () => {
  for (const due of ['SUMMARY:x', 'DUE:', 'DUE:tomorrow', 'DUE:20261340', 'DUE:20260230T100000', 'DUE:20260710T250000']) {
    assert.strictEqual(show(due), null, due);
  }
  assert.strictEqual(dueOf('BEGIN:VEVENT\nDUE:20260710\nEND:VEVENT'), null);
});

test('due today goes by the day on the phone', () => {
  const today = (due, ...now) => isDueToday(task(due), new Date(2026, 6, ...now));
  assert.deepStrictEqual([today('DUE;VALUE=DATE:20260710', 9, 23, 59), today('DUE;VALUE=DATE:20260710', 10, 0, 0),
    today('DUE;VALUE=DATE:20260710', 10, 23, 59), today('DUE;VALUE=DATE:20260710', 11, 0, 0)], [false, true, true, false]);
  assert.strictEqual(today('DUE:20260709T223000Z', 10, 12), true); // half past midnight in Berlin
  assert.strictEqual(today('SUMMARY:x', 10, 12), false);
});
