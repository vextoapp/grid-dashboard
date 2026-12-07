import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { upsertGrid } from '../src/store.ts';
import { hourlyPattern, greenestHour } from '../src/patterns.ts';

const NOW = Date.UTC(2026, 11, 20);
const row = (ts: number, coal: number, solar: number) => ({ ts, price: 50, demand: 8000, mix: { coal, solar }, emissionsT: (coal * 0.9) / 12, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null });

test('hourlyPattern buckets by Canberra local hour (DST aware)', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [row(Date.UTC(2026, 11, 2, 2), 1000, 1000), row(Date.UTC(2026, 5, 2, 2), 1000, 1000)]);
  const p = hourlyPattern(db, NOW, 365);
  assert.ok(p.some((c) => c.hour === 13 && c.weekday === 3)); // 2 Dec: 02:00 UTC = 13:00 AEDT, Wednesday
  assert.ok(p.some((c) => c.hour === 12 && c.weekday === 2)); // 2 Jun: 02:00 UTC = 12:00 AEST, Tuesday
});

test('greenestHour picks the lowest-emissions cell', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [row(Date.UTC(2026, 11, 2, 2), 1000, 9000), row(Date.UTC(2026, 11, 2, 10), 9000, 0)]);
  const g = greenestHour(hourlyPattern(db, NOW, 90))!;
  assert.equal(g.hour, 13);
});

test('hourlyPattern samples half-hour marks only (cheap on the Pi)', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [row(Date.UTC(2026, 11, 2, 2, 0), 1000, 1000), row(Date.UTC(2026, 11, 2, 2, 5), 9000, 0)]);
  const p = hourlyPattern(db, NOW, 90);
  assert.equal(p.length, 1);
  assert.equal(p[0].n, 1);
});
