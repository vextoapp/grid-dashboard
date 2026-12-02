import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nemToMs, localParts, localMs, slotStart, fmtTime } from '../src/time.ts';

test('nemToMs reads NEM time as UTC+10', () => {
  assert.equal(nemToMs('2026/12/02 18:00:00'), Date.UTC(2026, 11, 2, 8, 0));
  assert.equal(nemToMs('2026-12-02 18:00:00'), Date.UTC(2026, 11, 2, 8, 0));
});

test('localParts uses Canberra daylight saving', () => {
  assert.equal(localParts(Date.UTC(2026, 11, 2, 8, 0)).hhmm, '19:00'); // AEDT
  assert.equal(localParts(Date.UTC(2026, 5, 2, 8, 0)).hhmm, '18:00'); // AEST
  assert.equal(localParts(Date.UTC(2026, 11, 2, 8, 0)).date, '2026-12-02');
  assert.equal(localParts(Date.UTC(2026, 11, 2, 8, 0)).weekday, 3); // Wednesday
});

test('localMs maps Canberra wall-clock to epoch, across DST', () => {
  assert.equal(localMs('2026-12-02', '19:00'), Date.UTC(2026, 11, 2, 8, 0));
  assert.equal(localMs('2026-06-02', '18:00'), Date.UTC(2026, 5, 2, 8, 0));
  // 4 Oct 2026: clocks jump 02:00 -> 03:00 AEDT. 03:00 AEDT is 16:00 UTC on 3 Oct.
  assert.equal(localMs('2026-10-04', '03:00'), Date.UTC(2026, 9, 3, 16, 0));
  // 5 Apr 2026: 02:30 happens twice; take the first (AEDT, UTC+11).
  assert.equal(localMs('2026-04-05', '02:30'), Date.UTC(2026, 3, 4, 15, 30));
});

test('slotStart floors to the half hour', () => {
  assert.equal(slotStart(Date.UTC(2026, 11, 2, 8, 47, 12)), Date.UTC(2026, 11, 2, 8, 30));
  assert.equal(slotStart(Date.UTC(2026, 11, 2, 8, 0)), Date.UTC(2026, 11, 2, 8, 0));
});

test('fmtTime is short and local', () => {
  assert.equal(fmtTime(Date.UTC(2026, 11, 2, 2, 30)), '1:30 pm');
});
