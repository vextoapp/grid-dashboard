import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { upsertGrid, insertHome } from '../src/store.ts';
import { storeRecommendations, accuracy, chargeSavings, batterySizing, actualSlots } from '../src/proof.ts';
import type { Me } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const me: Me = {
  plan: { type: 'flat-solar', flatC: 30, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5, home: true },
  byd: { kwhToAdd: 2.3, chargerKw: 2.3, away: [] },
};
const DAY = 86_400_000;

// A day of actuals: midday solar is strong, evenings are coal-heavy. Home PV follows the same shape.
function seedDay(db: ReturnType<typeof openDb>, date: string) {
  const rows = [];
  for (let m = 0; m < 24 * 60; m += 5) {
    const ts = localMs(date, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    const sunny = m >= 9 * 60 && m < 15 * 60;
    rows.push({ ts, price: sunny ? 10 : 150, demand: 8000, mix: { coal: sunny ? 3000 : 7000, solar: sunny ? 5000 : 0 }, emissionsT: ((sunny ? 3000 : 7000) * 0.9) / 12, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null });
    insertHome(db, { ts, pvW: sunny ? 4000 : 0, feedinW: 0, yieldToday: 0, feedinTotal: 0, consumeTotal: 0 });
  }
  upsertGrid(db, rows);
}

test('actualSlots averages stored actuals into half-hours with home PV', () => {
  const db = openDb(':memory:');
  seedDay(db, '2026-12-02');
  const s = actualSlots(db, localMs('2026-12-02', '12:00'), localMs('2026-12-02', '13:00'), me.plan);
  assert.equal(s.length, 2);
  assert.equal(s[0].solarKw, 4);
  assert.ok(s[0].gKwh > 0);
});

test('accuracy: a recommendation equal to the hindsight best has zero gap', () => {
  const db = openDb(':memory:');
  seedDay(db, '2026-12-01');
  seedDay(db, '2026-12-02');
  const start = localMs('2026-12-02', '09:00');
  db.prepare("INSERT INTO recommendations VALUES ('2026-12-02', 'byd', 'me', ?, ?, 7, 300)").run(start, start + 3_600_000);
  const a = accuracy(db, me, localMs('2026-12-03', '08:00'));
  const byd = a.find((r) => r.appliance === 'byd')!;
  assert.equal(byd.n, 1);
  assert.ok(Math.abs(byd.avgGapC) < 1e-9);
});

test('chargeSavings: a midday solar charge beats 6 pm and counts as a good window', () => {
  const db = openDb(':memory:');
  seedDay(db, '2026-12-02');
  db.prepare('INSERT INTO charges VALUES (?, 2.3)').run(localMs('2026-12-02', '12:00'));
  const s = chargeSavings(db, me, localMs('2026-12-02', '00:00'), localMs('2026-12-03', '00:00'));
  assert.equal(s.charges, 1);
  assert.equal(s.inGoodWindow, 1);
  assert.ok(s.savedC > 0);
  assert.ok(s.savedKgCo2 > 0);
});

test('batterySizing: null under 30 days; otherwise shifted energy × (rate − feed-in) × 365', () => {
  const db = openDb(':memory:');
  let feed = 0, cons = 0;
  const days = (from: number, n: number) => {
    for (let d = from; d < from + n; d++) {
      const date = new Date(Date.UTC(2026, 9, 1) + d * DAY).toISOString().slice(0, 10);
      const row = (hhmm: string) => insertHome(db, { ts: localMs(date, hhmm), pvW: 0, feedinW: 0, yieldToday: 0, feedinTotal: feed, consumeTotal: cons });
      row('00:00');
      feed += 10; row('15:59'); // 10 kWh exported during the day
      row('16:00');
      cons += 6; row('23:59'); // 6 kWh imported in the evening
    }
  };
  days(0, 29);
  assert.equal(batterySizing(db, me), null);
  days(29, 1);
  const r = batterySizing(db, me)!;
  const five = r.find((x) => x.sizeKwh === 5)!;
  assert.ok(Math.abs(five.yearlySavingC - 4.5 * (30 - 7) * 365) < 1);
});

test('storeRecommendations saves tomorrow\'s best window per appliance', () => {
  const db = openDb(':memory:');
  seedDay(db, '2026-12-02');
  storeRecommendations(db, me, localMs('2026-12-02', '18:00'));
  const rows = db.prepare("SELECT appliance FROM recommendations WHERE day = '2026-12-03'").all() as { appliance: string }[];
  assert.ok(rows.some((r) => r.appliance === 'byd'));
  assert.ok(rows.some((r) => r.appliance === 'dishwasher'));
});
