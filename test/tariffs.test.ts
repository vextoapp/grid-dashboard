import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costC } from '../src/engine/tariffs.ts';
import { readerPlan } from '../src/engine/defaults.ts';
import type { Plan, Slot } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const slot = (over: Partial<Slot> = {}): Slot => ({ start: 0, end: 1_800_000, price: 100, renewShare: 0.5, gKwh: 400, solarKw: 0, typical: false, ...over });
const mine: Plan = { type: 'flat-solar', flatC: 30, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5, home: true };

test('flat-solar: fully covered by solar costs the feed-in forgone', () => {
  assert.equal(costC(mine, slot({ solarKw: 3 }), 2.3), 7);
});

test('flat-solar: partly covered blends feed-in and grid rate', () => {
  const c = costC(mine, slot({ solarKw: 1 }), 2.3)!;
  assert.ok(Math.abs(c - (0.5 * 7 + 1.8 * 30) / 2.3) < 1e-9);
});

test('wholesale: $/MWh to c/kWh with GST plus network (negative prices allowed)', () => {
  const p: Plan = { ...mine, type: 'wholesale', networkC: 10 };
  assert.ok(Math.abs(costC(p, slot({ price: -50 }), 2)! - 4.5) < 1e-9);
});

test('tou: a 17:30 Canberra slot is peak', () => {
  const p = readerPlan('tou', 'evoenergy');
  const start = localMs('2026-12-02', '17:30');
  assert.equal(costC(p, slot({ start, end: start + 1_800_000 }), 2), p.tou!.peakC);
  const night = localMs('2026-12-02', '23:00');
  assert.equal(costC(p, slot({ start: night, end: night + 1_800_000 }), 2), p.tou!.offpeakC);
});

test('flat is the flat rate; green has no cost', () => {
  assert.equal(costC({ ...mine, type: 'flat' }, slot(), 2), 30);
  assert.equal(costC({ ...mine, type: 'green' }, slot(), 2), null);
});
