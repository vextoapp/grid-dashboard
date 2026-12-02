import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { due, markRun, upsertGrid, newestGridTs } from '../src/store.ts';

test('due is true first, false right after a run, true again after the interval', () => {
  const db = openDb(':memory:');
  assert.equal(due(db, 'oe', 600_000, 1_000_000), true);
  markRun(db, 'oe', 1_000_000);
  assert.equal(due(db, 'oe', 600_000, 1_300_000), false);
  assert.equal(due(db, 'oe', 600_000, 1_600_000), true);
});

test('upsertGrid keeps one row per ts with the newer values', () => {
  const db = openDb(':memory:');
  upsertGrid(db, [{ ts: 5, price: 1, demand: 2, mix: { coal: 3 }, emissionsT: 4 }]);
  upsertGrid(db, [{ ts: 5, price: 9, demand: 2, mix: { coal: 3, wind: 1 }, emissionsT: 4 }]);
  const rows = db.prepare('SELECT * FROM grid_5m').all() as { price: number; mix: string }[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, 9);
  assert.deepEqual(JSON.parse(rows[0].mix), { coal: 3, wind: 1 });
  assert.equal(newestGridTs(db), 5);
});
