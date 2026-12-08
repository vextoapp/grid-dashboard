import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { upsertGrid } from '../src/store.ts';
import { yearRecords, recordsStrip, type Records } from '../src/records.ts';

const NOW = Date.UTC(2026, 11, 7, 2); // 7 Dec 2026, 1 pm Sydney
const MIN = 60_000;
const DAY = 86_400_000;
// share = solar / (coal + solar)
const row = (ts: number, solar: number, coal: number, price = 50) =>
  ({ ts, price, demand: 8000, mix: { coal, solar }, emissionsT: (coal * 0.9) / 12, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null });
const empty: Records = { greenest: null, vsLastYear: null, greenestDayThisMonth: null, negativeHours: 0, greenestHour: null };

test('greenest moment is the highest share', () => {
  const db = openDb(':memory:');
  const best = Date.UTC(2026, 9, 13, 14, 30); // 14 Oct, 1:30 am Sydney
  upsertGrid(db, [row(Date.UTC(2026, 9, 1), 3000, 7000), row(best, 9000, 1000), row(Date.UTC(2026, 10, 1), 5000, 5000)]);
  upsertGrid(db, [row(NOW - 400 * DAY, 10000, 0)]); // older than a year: ignored
  const r = yearRecords(db, NOW);
  assert.equal(r.greenest?.ts, best);
  assert.ok(Math.abs(r.greenest!.share - 0.9) < 1e-9);
});

test('negative hours weight 30m and 5m rows correctly', () => {
  const db = openDb(':memory:');
  const a = Date.UTC(2026, 3, 1, 0);
  const b = Date.UTC(2026, 8, 1, 0);
  upsertGrid(db, [
    row(a, 1, 1, -5), row(a + 30 * MIN, 1, 1, -5), row(a + 60 * MIN, 1, 1, 40), // two 30-minute rows: 1 h
    row(b, 1, 1, -1), row(b + 5 * MIN, 1, 1, -1), row(b + 10 * MIN, 1, 1, -1), row(b + 15 * MIN, 1, 1, 40), // three 5-minute rows: 0.25 h
  ]);
  upsertGrid(db, [row(NOW - 400 * DAY, 1, 1, -50)]); // older than a year: ignored
  assert.ok(Math.abs(yearRecords(db, NOW).negativeHours - 1.25) < 1e-9);
});

test('vsLastYear is null with 12 months of data and present with 13', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [row(Date.UTC(2026, 11, 3), 8000, 2000)]); // this December: 80%
  upsertGrid(db, [row(Date.UTC(2025, 11, 10), 6000, 4000)]); // last December, 60%, but the data only starts on 10 Dec
  assert.equal(yearRecords(db, NOW).vsLastYear, null);
  upsertGrid(db, [row(Date.UTC(2025, 11, 1), 6000, 4000), row(Date.UTC(2025, 11, 3), 6000, 4000)]);
  const v = yearRecords(db, NOW).vsLastYear!;
  assert.equal(v.month, 'December');
  assert.ok(Math.abs(v.points - 20) < 1e-9);
});

test('greenest day this month is the day with the highest average share', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [
    row(Date.UTC(2026, 11, 2, 1), 2000, 8000), row(Date.UTC(2026, 11, 2, 3), 4000, 6000), // 2 Dec: 30%
    row(Date.UTC(2026, 11, 4, 1), 7000, 3000), row(Date.UTC(2026, 11, 4, 3), 9000, 1000), // 4 Dec: 80%
    row(Date.UTC(2026, 11, 5, 1), 5000, 5000), // 5 Dec: 50% (also keeps 4 Dec's rows both 30 minutes long)
    row(Date.UTC(2026, 10, 20, 1), 10000, 0), // last month: ignored
  ]);
  const d = yearRecords(db, NOW).greenestDayThisMonth!;
  assert.equal(d.day, 4);
  assert.ok(Math.abs(d.share - 0.8) < 1e-9);
});

test('rows with no mix are ignored', () => {
  const db = openDb(':memory:');
  db.prepare('INSERT INTO grid_5m (ts, price, curtail_solar) VALUES (?, ?, ?)').run(Date.UTC(2026, 10, 1), -100, 5);
  const r = yearRecords(db, NOW);
  assert.equal(r.greenest, null);
  assert.equal(r.negativeHours, 0);
});

test('strip shows the four records with plain text', () => {
  const html = recordsStrip({
    greenest: { ts: Date.UTC(2026, 9, 13, 14, 30), share: 0.874 },
    vsLastYear: { month: 'December', points: 4.2 },
    greenestDayThisMonth: { day: 4, share: 0.8 },
    negativeHours: 212.4,
    greenestHour: 13,
  });
  assert.match(html, /This year on the grid/);
  assert.match(html, /87%/);
  assert.match(html, /1:30 am, 14 Oct/);
  assert.match(html, /\+4\.2 points/);
  assert.match(html, /212 hours/);
  assert.match(html, /1:00 pm/);
  assert.match(html, /href="\/patterns"/);
  assert.doesNotMatch(html, /Greenest day this month/);
});

test('strip swaps in greenest day this month when vsLastYear is null', () => {
  const html = recordsStrip({ ...empty, greenestDayThisMonth: { day: 4, share: 0.8 } });
  assert.match(html, /Greenest day this month/);
  assert.match(html, /4th/);
  assert.match(html, /80%/);
});

test('strip handles an empty database', () => {
  const db = openDb(':memory:');
  const r = yearRecords(db, NOW);
  assert.deepEqual(r, empty);
  const html = recordsStrip(r);
  assert.match(html, /This year on the grid/);
  assert.match(html, /Not enough data yet/);
  assert.match(html, /0 hours/);
  assert.doesNotMatch(html, /NaN|undefined|null/);
});

test('a full year of 5-minute rows is read at half-hour resolution, so the hourly pass stays bounded', () => {
  const db = openDb(':memory:');
  const st = db.prepare('INSERT INTO grid_5m (ts, price, mix, emissions_t) VALUES (?, ?, ?, ?)');
  db.exec('BEGIN');
  let negative = 0;
  for (let ts = NOW - 365 * DAY + 5 * MIN; ts <= NOW; ts += 5 * MIN) {
    const price = ts % (2 * 3_600_000) === 0 ? -10 : 40; // one 5-minute row in every 2 hours is negative
    if (price < 0) negative++;
    st.run(ts, price, JSON.stringify({ coal: 5000, solar: 1000 + (ts % 86_400_000) / 60_000 }), 400);
  }
  db.exec('COMMIT');
  const parse = JSON.parse;
  let parses = 0;
  JSON.parse = (...a: Parameters<typeof JSON.parse>) => { parses++; return parse(...a); };
  let r: Records;
  try { r = yearRecords(db, NOW); } finally { JSON.parse = parse; }
  // 105k rows a year; only the 17.5k half-hour rows (plus the 90-day weekly pattern's 4.3k) are parsed in JS.
  assert.ok(parses <= 365 * 48 + 90 * 48 + 10, `${parses} mixes parsed`);
  assert.ok(Math.abs(r.negativeHours - negative / 12) < 1e-9); // still counted from every 5-minute row
  assert.ok(r.greenest && r.greenestDayThisMonth);
});

test('records: patterns link sits in the intro, above the tiles', () => {
  const h = recordsStrip(empty);
  assert.match(h, /<p class="intro">The grid’s year so far\. <a href="\/patterns">See the full patterns over the year<\/a><\/p>/);
  assert.ok(h.indexOf('href="/patterns"') < h.indexOf('class="records"'));
  assert.equal(h.match(/href="\/patterns"/g)?.length, 1);
});
