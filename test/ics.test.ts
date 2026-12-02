import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs } from '../src/web/ics.ts';

const appliance = { id: 'byd', label: 'BYD charging', kw: 2.3, hours: 3.5, earliest: '00:00', latest: '24:00', kind: 'charge' as const };

test('calendar has one UTC event per window with CRLF lines', () => {
  const start = Date.UTC(2026, 11, 2, 3);
  const ics = buildIcs([{ appliance, best: { start, end: start + 3.5 * 3_600_000, costC: 7, gKwh: 150, typical: false } }], 'Grid: BYD');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /BEGIN:VEVENT\r\n/);
  assert.match(ics, /DTSTART:20261202T030000Z\r\n/);
  assert.match(ics, /DTEND:20261202T063000Z\r\n/);
  assert.ok(ics.includes(`UID:byd-${start}@grid.wattsweekly.com\r\n`));
  assert.match(ics, /REFRESH-INTERVAL;VALUE=DURATION:PT6H/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('commas and semicolons in text are escaped', () => {
  const start = Date.UTC(2026, 11, 2, 3);
  const ics = buildIcs([{ appliance: { ...appliance, label: 'A, B; C' }, best: { start, end: start + 3_600_000, costC: null, gKwh: 1, typical: false } }], 'x');
  assert.ok(ics.includes('SUMMARY:Best time: A\\, B\\; C\r\n'));
});

test('calendar carries the data attribution', () => {
  assert.ok(buildIcs([], "x").includes("X-WR-CALDESC:Data: Open Electricity (CC BY-NC 4.0)"));
});
