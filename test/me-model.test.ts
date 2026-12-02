import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { insertHome } from '../src/store.ts';
import { todayCost, logCharge } from '../src/me-model.ts';
import type { Me } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const me: Me = { plan: { type: 'flat-solar', flatC: 30, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5, home: true }, byd: { kwhToAdd: 8, chargerKw: 2.3, away: [] } };

test('todayCost: import and export since local midnight from the lifetime counters', () => {
  const db = openDb(':memory:');
  assert.equal(todayCost(db, me, localMs('2026-12-02', '15:00')), null);
  insertHome(db, { ts: localMs('2026-12-02', '00:05'), pvW: 0, feedinW: 0, yieldToday: 0, feedinTotal: 50, consumeTotal: 100 });
  insertHome(db, { ts: localMs('2026-12-02', '14:55'), pvW: 0, feedinW: 0, yieldToday: 0, feedinTotal: 58, consumeTotal: 103 });
  const c = todayCost(db, me, localMs('2026-12-02', '15:00'))!;
  assert.equal(c.importKwh, 3);
  assert.equal(c.exportKwh, 8);
  assert.ok(Math.abs(c.costC - (3 * 30 - 8 * 7)) < 1e-9);
});

test('logCharge stores a charge', () => {
  const db = openDb(':memory:');
  logCharge(db, 1000, 8);
  assert.deepEqual({ ...(db.prepare('SELECT ts, kwh FROM charges').get() as object) }, { ts: 1000, kwh: 8 });
});
