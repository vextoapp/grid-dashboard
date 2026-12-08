import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { upsertGrid, insertFlows } from '../src/store.ts';
import { guideFacts, formatFacts } from '../src/guide-facts.ts';
import { ATTRIBUTION } from '../src/web/html.ts';

const NOW = Date.UTC(2026, 11, 8, 12); // Tue 8 Dec 2026, 23:00 Sydney
const HALF = 1_800_000;
type Mix = Record<string, number>;
const row = (ts: number, mix: Mix, price: number | null = 50, curtail: [number, number] | null = null) =>
  ({ ts, price, demand: 8000, mix, emissionsT: 50, rooftopMw: null, curtailSolarMw: curtail?.[0] ?? null, curtailWindMw: curtail?.[1] ?? null });

// A whole week of half-hours: solar by day (negative prices at midday), coal at night.
function seedWeek(db: ReturnType<typeof openDb>) {
  const rows = [];
  for (let ts = Date.UTC(2026, 11, 1, 14); ts < Date.UTC(2026, 11, 8, 14); ts += HALF) { // from 1 Dec 01:00 Sydney
    const hour = Number(new Date(ts + 11 * 3_600_000).toISOString().slice(11, 13)); // Sydney (AEDT, UTC+11)
    const day = hour >= 10 && hour < 15;
    rows.push(row(ts, day ? { solar: 6000, coal: 2000, battery: -1000 } : { coal: 6000, gas: 2000 }, day ? -5 : 80));
  }
  upsertGrid(db, rows);
}

test('guideFacts reports coverage, summary, fuel shares and negative prices', () => {
  const db = openDb(':memory:');
  seedWeek(db);
  const f = guideFacts(db, NOW);
  assert.equal(f.coverage.halfHours, 7 * 48);
  assert.equal(f.coverage.first, Date.UTC(2026, 11, 1, 14));
  assert.equal(f.coverage.last, Date.UTC(2026, 11, 8, 13, 30));
  assert.ok(f.summary);
  // Midday: solar 6000 of (6000 + 2000) supply; battery charging is not supply.
  assert.equal(Math.round(f.fuelShare.solar[12] * 100), 75);
  assert.equal(Math.round(f.fuelShare.coal[12] * 100), 25);
  assert.equal(f.fuelShare.battery[12], 0);
  assert.equal(Math.round(f.fuelShare.coal[2] * 100), 75);
  assert.equal(Math.round(f.fuelShare.gas[2] * 100), 25);
  // 5 of 24 hours have negative prices.
  assert.equal(f.negative.count, 7 * 10);
  assert.equal(f.negative.of, 7 * 48);
  assert.deepEqual(f.negative.hours, [10, 11, 12, 13, 14]);
});

test('curtailment and flows report their own, shorter coverage', () => {
  const db = openDb(':memory:');
  const t0 = Date.UTC(2026, 11, 7, 2);
  upsertGrid(db, [row(t0, { coal: 1 }, 50, [100, 300]), row(t0 + HALF, { coal: 1 }, 50, [200, 0]), row(t0 + 2 * HALF, { coal: 1 })]);
  insertFlows(db, [{ ts: t0, id: 'VIC1-NSW1', mw: 400 }, { ts: t0, id: 'NSW1-QLD1', mw: 100 }, { ts: t0 + HALF, id: 'VIC1-NSW1', mw: 200 }], NOW);
  const f = guideFacts(db, NOW);
  assert.equal(f.curtailment.halfHours, 2);
  assert.equal(f.curtailment.first, t0);
  assert.equal(f.curtailment.solarMw, 150);
  assert.equal(f.curtailment.windMw, 150);
  assert.equal(f.flows.halfHours, 2);
  assert.equal(f.flows.intoNsw['Victoria'], 300);
  assert.equal(f.flows.intoNsw['Queensland'], -100); // mean over the half-hours that reported it; negative = leaves NSW
  assert.equal(f.coverage.halfHours, 3);
});

test('formatFacts opens with the as-of line, states short histories, and ends with the attribution', () => {
  const db = openDb(':memory:');
  seedWeek(db);
  const text = formatFacts(guideFacts(db, NOW));
  assert.match(text, /^As of 8 Dec 2026, over 8 days/);
  assert.match(text, /curtailment: no data/i);
  assert.match(text, /interconnector flows: no data/i);
  assert.match(text, /kept for only 2 days/);
  assert.ok(text.trimEnd().endsWith(ATTRIBUTION));
});

test('guideFacts copes with an empty database', () => {
  const f = guideFacts(openDb(':memory:'), NOW);
  assert.equal(f.coverage.halfHours, 0);
  assert.equal(f.summary, null);
  assert.match(formatFacts(f), /^As of 8 Dec 2026, over 0 days/);
});

test('headline days count dates with data, not elapsed span, and the coverage line gives the percentage', () => {
  const db = openDb(':memory:');
  const rows = [];
  // Days 1-2 Dec and 29-30 Dec (Sydney) with a gap between: 4 days of 48 half-hours each.
  for (const [m, d] of [[10, 1], [10, 2], [10, 29], [10, 30]]) {
    for (let i = 0; i < 48; i++) rows.push(row(Date.UTC(2026, m + 1, d, 13) + i * HALF, { coal: 1000 }));
  }
  upsertGrid(db, rows);
  const f = guideFacts(db, Date.UTC(2026, 11, 31));
  assert.equal(f.coverage.days, 4);
  assert.equal(f.coverage.halfHours, 192);
  assert.equal(f.coverage.expected, (Date.UTC(2026, 11, 30, 12, 30) - Date.UTC(2026, 10, 30, 13)) / HALF + 1); // 1 Dec 00:00 to 30 Dec 23:30 Sydney, minus the 28 untouched days
  const text = formatFacts(f);
  assert.match(text, /^As of 31 Dec 2026, over 4 days/);
  assert.match(text, /192 half-hours \(1[34]% of the expected 1[34]\d\d\)/);
});

test('the usual-day summary says how many days and samples it rests on', () => {
  const db = openDb(':memory:');
  seedWeek(db); // 2 Dec 01:00 to 9 Dec 00:30 Sydney: 8 dates, 6 weekdays, 2 weekend days
  const f = guideFacts(db, NOW);
  assert.equal(f.usual.weekdayDays, 6);
  assert.equal(f.usual.weekendDays, 2);
  assert.equal(f.usual.weekendMinSamples, 4); // 2 weekend days x 2 half-hours per hour
  assert.equal(f.usual.weekdayMinSamples, 10);
  assert.match(formatFacts(f), /Based on 6 weekdays and 2 weekend days; fewest samples in any hour: 10 \(weekdays\), 4 \(weekends\)\./);
});
