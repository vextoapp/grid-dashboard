import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { upsertGrid, upsertForecast, upsertRooftop, upsertWeather, insertHome } from '../src/store.ts';
import { buildSlots, liveNow } from '../src/engine/slots.ts';
import type { Plan } from '../src/engine/types.ts';
import { slotStart } from '../src/time.ts';

const HALF = 1_800_000;
const NOW = Date.UTC(2026, 11, 2, 2, 7); // 13:07 AEDT
const plan: Plan = { type: 'flat-solar', flatC: 31.5, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5, home: false };

function seed() {
  const db = openDb(':memory:');
  const rows = [];
  for (let t = NOW - 28 * 86_400_000; t < NOW - 600_000; t += 300_000) {
    const sunny = new Date(t).getUTCHours() < 8; // daytime in Canberra
    const mix = { coal: 5000, solar: sunny ? 3000 : 0, wind: 500, hydro: 400 };
    const total = 5000 + (sunny ? 3000 : 0) + 900;
    rows.push({ ts: t, price: sunny ? 20 : 150, demand: 8000, mix, emissionsT: 5000 * 0.9 / 12 * (total / total), rooftopMw: null, curtailSolarMw: null, curtailWindMw: null });
  }
  upsertGrid(db, rows);
  return db;
}

test('48 half-hour slots from the current half hour; forecast slots are not typical', () => {
  const db = seed();
  const s0 = slotStart(NOW);
  upsertForecast(db, [{ slotEnd: s0 + HALF, price: 55, demand: 9000, solarMw: 3000, windMw: 600 }, { slotEnd: s0 + 2 * HALF, price: 60, demand: 9000, solarMw: 2800, windMw: 600 }], NOW);
  upsertRooftop(db, [{ slotEnd: s0 + HALF, mw: 4000 }]);
  const slots = buildSlots(db, NOW, plan);
  assert.equal(slots.length, 48);
  assert.equal(slots[0].start, s0);
  assert.equal(slots[0].typical, false);
  assert.equal(slots[0].price, 55);
  assert.equal(slots[1].typical, false);
  assert.equal(slots[2].typical, true);
  for (const s of slots) {
    assert.ok(s.renewShare >= 0 && s.renewShare <= 1);
    assert.ok(s.gKwh > 0);
  }
  // forecast renewables: (3000 + 600 + 4000 + hydro 400) / (9000 + 4000)
  assert.ok(Math.abs(slots[0].renewShare - 8000 / 13000) < 0.01);
});

test('no weather means no solar; weather gives an estimate; live SolaX overrides now for home plans', () => {
  const db = seed();
  assert.equal(buildSlots(db, NOW, plan)[0].solarKw, 0);
  upsertWeather(db, [{ ts: Date.UTC(2026, 11, 2, 2), gti: 1000, tempCbr: null, tempSyd: null }, { ts: Date.UTC(2026, 11, 2, 3), gti: 1000, tempCbr: null, tempSyd: null }]);
  assert.ok(Math.abs(buildSlots(db, NOW, plan)[0].solarKw - 6.6 * 0.8) < 1e-9);
  insertHome(db, { ts: NOW - 120_000, pvW: 2500, feedinW: 0, yieldToday: 1, feedinTotal: 1, consumeTotal: 1 });
  assert.equal(buildSlots(db, NOW, { ...plan, home: true })[0].solarKw, 2.5);
});

test('liveNow: newest row, or null when older than 30 minutes', () => {
  const db = seed();
  const live = liveNow(db, NOW)!;
  assert.ok(live.renewShare > 0 && live.gKwh > 0);
  assert.equal(liveNow(db, NOW + 3_600_000), null);
});

test('liveNow uses the last known intensity when the newest row has no emissions yet', () => {
  const db = seed();
  upsertGrid(db, [{ ts: NOW - 60_000, price: 50, demand: 8000, mix: { coal: 5000, solar: 3000, wind: 500, hydro: 400 }, emissionsT: null, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]);
  const live = liveNow(db, NOW)!;
  assert.equal(live.ts, NOW - 60_000);
  assert.ok(live.gKwh > 100);
});

test('history (typical values) is computed once per half-hour and reused', () => {
  const db = seed();
  const typicalPrice = () => buildSlots(db, NOW, plan).find((s) => s.typical)!.price;
  const before = typicalPrice();
  db.exec('UPDATE grid_5m SET price = price + 1000');
  assert.equal(typicalPrice(), before); // same half-hour: cached
  assert.notEqual(buildSlots(db, NOW + HALF, plan).find((s) => s.typical)!.price, before); // next half-hour: recomputed
});

test('liveNow skips a newest row that has price but no generation yet', () => {
  const db = seed();
  upsertGrid(db, [{ ts: NOW - 60_000, price: 50, demand: 8000, mix: {}, emissionsT: null, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]);
  const live = liveNow(db, NOW)!;
  assert.ok(live);
  assert.ok(live.ts < NOW - 60_000);
});
