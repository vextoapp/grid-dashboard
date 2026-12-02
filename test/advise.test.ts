import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestWindow, worstWindow, verdictNow, bydAppliance } from '../src/engine/advise.ts';
import type { Appliance, Plan, Slot } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const HALF = 1_800_000;
const T0 = localMs('2026-12-02', '00:00'); // a Wednesday, Canberra
function slots(price: (i: number) => number, g: (i: number) => number = () => 500): Slot[] {
  return Array.from({ length: 48 }, (_, i) => ({ start: T0 + i * HALF, end: T0 + (i + 1) * HALF, price: price(i), renewShare: 0.4, gKwh: g(i), solarKw: 0, typical: i > 40 }));
}
const wholesale: Plan = { type: 'wholesale', flatC: 30, fitC: 5, networkC: 10, solarKw: 0, baseLoadKw: 0.5, home: false };
const anytime = (hours: number): Appliance => ({ id: 'x', label: 'X', kw: 2, hours, earliest: '00:00', latest: '24:00', kind: 'delay' });
const live = { ts: T0, price: 1, renewShare: 0.5, gKwh: 400, mix: {} };

test('bestWindow picks the cheapest contiguous run', () => {
  const s = slots((i) => (i >= 20 && i < 23 ? -10 : 100));
  const w = bestWindow(s, anytime(1.5), wholesale)!;
  assert.equal(w.start, T0 + 20 * HALF);
  assert.equal(w.end, T0 + 23 * HALF);
  assert.ok(w.costC! < 10); // negative prices win
  assert.ok(Math.abs(worstWindow(s, anytime(1.5), wholesale)!.costC! - 21) < 1e-9); // $100/MWh → 11c + 10c network
});

test('bestWindow respects an overnight 18:00-07:00 window', () => {
  const s = slots((i) => (i === 30 ? -500 : i === 44 ? 0 : 100)); // 15:00 is cheapest but outside
  const w = bestWindow(s, { ...anytime(0.5), earliest: '18:00', latest: '07:00' }, wholesale)!;
  assert.equal(w.start, T0 + 44 * HALF);
});

test('ties on cost break on emissions', () => {
  const s = slots(() => 100, (i) => (i === 10 ? 100 : 500));
  assert.equal(bestWindow(s, anytime(0.5), wholesale)!.start, T0 + 10 * HALF);
});

test('no window fits: null', () => {
  assert.equal(bestWindow(slots(() => 1), anytime(30), wholesale), null);
  assert.equal(bestWindow(slots(() => 1), { ...anytime(3), earliest: '10:00', latest: '11:00' }, wholesale), null);
});

test('greenest plans rank by emissions', () => {
  const s = slots(() => 100, (i) => (i === 5 ? 50 : 500));
  assert.equal(bestWindow(s, anytime(0.5), { ...wholesale, type: 'green' })!.start, T0 + 5 * HALF);
});

test('verdictNow: unknown without live data; good when now is among the cheapest', () => {
  const s = slots((i) => (i === 0 ? -5 : 100 + i));
  assert.equal(verdictNow(s, wholesale, 2, null), 'unknown');
  assert.equal(verdictNow(s, wholesale, 2, live), 'good');
  assert.equal(verdictNow(slots((i) => (i === 0 ? 999 : i)), wholesale, 2, live), 'poor');
});

test('bydAppliance: away days charge overnight, hours from kWh and charger', () => {
  const me = { byd: { kwhToAdd: 8, chargerKw: 2.3, away: [3] } };
  const wed = bydAppliance(me, 3);
  assert.equal(wed.earliest, '18:00');
  assert.equal(wed.latest, '07:00');
  assert.ok(Math.abs(wed.hours - 8 / 2.3) < 1e-9);
  assert.equal(wed.kw, 2.3);
  assert.equal(bydAppliance(me, 4).earliest, '00:00');
});

test('wholesale: windows without a price are never ranked against priced ones', () => {
  const s = slots((i) => 100 + i);
  for (let i = 30; i < 48; i++) s[i].price = null; // no price data later in the day
  const worst = worstWindow(s, anytime(1), wholesale)!;
  assert.ok(worst.costC !== null);
  assert.equal(worst.end <= s[29].end, true);
  // now is the cheapest priced slot, so the verdict is good despite unpriced slots
  assert.equal(verdictNow(s, wholesale, 2, live), 'good');
});
