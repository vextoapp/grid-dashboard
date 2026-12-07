import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { due, markRun, upsertGrid, upsertCurtailment, newestGridTs, upsertWeather } from '../src/store.ts';

test('due is true first, false right after a run, true again after the interval', () => {
  const db = openDb(':memory:');
  assert.equal(due(db, 'oe', 600_000, 1_000_000), true);
  markRun(db, 'oe', 1_000_000);
  assert.equal(due(db, 'oe', 600_000, 1_300_000), false);
  assert.equal(due(db, 'oe', 600_000, 1_600_000), true);
});

test('upsertGrid keeps one row per ts with the newer values', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [{ ts: 5, price: 1, demand: 2, mix: { coal: 3 }, emissionsT: 4, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]);
  upsertGrid(db, [{ ts: 5, price: 9, demand: 2, mix: { coal: 3, wind: 1 }, emissionsT: 4, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]);
  const rows = db.prepare('SELECT * FROM grid_5m').all() as { price: number; mix: string }[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, 9);
  assert.deepEqual(JSON.parse(rows[0].mix), { coal: 3, wind: 1 });
  assert.equal(newestGridTs(db), 5);
});

test('upsertGrid stores rooftop and curtailment, and a later null does not erase them', () => {
  const db = openDb(':memory:');
  const base = { ts: 7, price: 1, demand: 2, mix: { solar: 9 }, emissionsT: 4 };
  upsertGrid(db, [{ ...base, rooftopMw: 4000, curtailSolarMw: 120, curtailWindMw: 0 }]);
  const get = () => db.prepare('SELECT rooftop_mw AS r, curtail_solar AS s, curtail_wind AS w FROM grid_5m').get();
  assert.deepEqual({ ...get() }, { r: 4000, s: 120, w: 0 });
  upsertGrid(db, [{ ...base, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]);
  assert.deepEqual({ ...get() }, { r: 4000, s: 120, w: 0 });
  upsertGrid(db, [{ ...base, rooftopMw: 4100, curtailSolarMw: 130, curtailWindMw: 5 }]);
  assert.deepEqual({ ...get() }, { r: 4100, s: 130, w: 5 });
});

test('newestGridTs ignores rows that only carry switched-off figures', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [{ ts: 5, price: 1, demand: 2, mix: { coal: 1 }, emissionsT: 0, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]);
  upsertCurtailment(db, { ts: 10, solarMw: 1, windMw: 0 }); // dispatch is ahead of Open Electricity
  assert.equal(newestGridTs(db), 5);
});

test('upsertWeather stores temperatures', () => {
  const db = openDb(':memory:');
  upsertWeather(db, [{ ts: 1000, gti: 5, tempCbr: 18.5, tempSyd: null }]);
  upsertWeather(db, [{ ts: 1000, gti: 6, tempCbr: 19, tempSyd: 24 }]);
  assert.deepEqual({ ...(db.prepare('SELECT * FROM weather_1h').get() as object) }, { ts: 1000, gti: 6, temp_cbr: 19, temp_syd: 24 });
});

test('upsertWeather keeps stored temperatures when a later fetch has nulls', () => {
  const db = openDb(':memory:');
  upsertWeather(db, [{ ts: 1000, gti: 5, tempCbr: 18.5, tempSyd: 24 }]);
  upsertWeather(db, [{ ts: 1000, gti: 6, tempCbr: null, tempSyd: null }]);
  assert.deepEqual({ ...(db.prepare('SELECT * FROM weather_1h').get() as object) }, { ts: 1000, gti: 6, temp_cbr: 18.5, temp_syd: 24 });
});
