import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAround, runText, summarise, typicalLine } from '../src/web/pattern-summary.ts';
import { hourLabel } from '../src/web/page-patterns.ts';
import type { Cell } from '../src/patterns.ts';

const day = (f: (h: number) => number) => Array.from({ length: 24 }, (_, h) => f(h));
const cells = (weekdays: number[], f: (h: number) => number, price: (h: number) => number | null = () => null, hours = 24): Cell[] =>
  weekdays.flatMap((weekday) => Array.from({ length: hours }, (_, hour) => ({ weekday, hour, gKwh: f(hour), price: price(hour), n: 1 })));
const shapeFn = (h: number) => (h >= 11 && h <= 13 ? 200 : h >= 22 || h <= 4 ? 900 : 600);

test('runAround finds a clear dip', () => {
  assert.deepEqual(runAround(day((h) => (h >= 11 && h <= 13 ? 200 : 600)), 'min'), { from: 11, to: 14, value: 200 });
});
test('runAround wraps midnight and runText reads naturally', () => {
  const r = runAround(day((h) => (h >= 22 || h <= 4 ? 900 : 300)), 'max')!;
  assert.equal(r.from, 22);
  assert.equal(r.to, 5);
  assert.equal(runText(r), '10 pm to 5 am');
});
test('runAround is null for a flat day', () => assert.equal(runAround(day(() => 400), 'min'), null));
test('a null hour stops a run', () => {
  const a = day((h) => (h >= 10 && h <= 14 ? 200 : 600)) as (number | null)[];
  a[12] = null;
  const r = runAround(a, 'min')!;
  assert.ok(!(r.from <= 12 && 12 < r.to));
});
test('runAround is null with fewer than 20 hours of data', () => {
  const a = day((h) => (h === 5 ? 100 : 500)) as (number | null)[];
  for (let h = 0; h < 5; h++) a[h] = null;
  assert.equal(runAround(a, 'min'), null);
});
test('runs never exceed 12 hours', () => {
  const r = runAround(day((h) => (h >= 3 && h <= 20 ? 100 : 200)), 'min')!;
  const len = (r.to - r.from + 24) % 24 || 24;
  assert.ok(len <= 12);
  assert.ok(len >= 1);
});
test('summarise is null for no data or too few weekday hours', () => {
  assert.equal(summarise([]), null);
  assert.equal(summarise(cells([1, 2, 3], shapeFn, () => null, 10)), null);
});
test('summarise splits weekdays from weekends and averages across days', () => {
  const all = [
    ...cells([1, 2, 3, 4, 5], shapeFn),
    ...cells([0, 6], (h) => (h >= 8 && h <= 9 ? 100 : 500)),
  ];
  const s = summarise(all)!;
  assert.deepEqual(s.weekday.cleanest, { from: 11, to: 14, value: 200 });
  assert.deepEqual(s.weekend.cleanest, { from: 8, to: 10, value: 100 });
  // averaging: two weekday cells for one hour mean to 300
  const avg = summarise([...cells([1], (h) => (h === 12 ? 100 : 500)), ...cells([2], (h) => (h === 12 ? 500 : 500))])!;
  assert.deepEqual(avg.weekday.cleanest, { from: 12, to: 13, value: 300 });
});
test('a weekend group with too little data gives empty runs, not a null summary', () => {
  const s = summarise(cells([1, 2], shapeFn))!;
  assert.deepEqual(s.weekend, { cleanest: null, dirtiest: null, cheapest: null });
});
test('cheapest uses price and ignores null prices', () => {
  const s = summarise(cells([1], () => 400, (h) => (h >= 12 && h <= 13 ? 10 : 100)))!;
  assert.deepEqual(s.weekday.cheapest, { from: 12, to: 14, value: 10 });
  const none = summarise(cells([1], shapeFn))!;
  assert.equal(none.weekday.cheapest, null);
});
test('typicalLine words the weekday shape, null when a run is missing', () => {
  const s = summarise(cells([1, 2, 3, 4, 5], shapeFn))!;
  assert.equal(typicalLine(s, 90), 'Usually cleanest 11 am to 2 pm and dirtiest 10 pm to 5 am on weekdays (last 90 days).');
  assert.equal(typicalLine({ ...s, weekday: { ...s.weekday, dirtiest: null } }, 90), null);
});
test('hourLabel is still exported from page-patterns', () => assert.equal(hourLabel(13), '1 pm'));
