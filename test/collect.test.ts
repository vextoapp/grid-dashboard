import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { runCollect, type Deps } from '../src/collect-run.ts';
import { HttpError } from '../src/http.ts';

const NOW = Date.UTC(2026, 11, 2, 2, 0);

function deps(over: Partial<Deps> = {}): Deps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    env: { OE_KEY: 'k' },
    fetchGrid: async () => { calls.push('grid'); return [{ ts: NOW, price: 50, demand: 9000, mix: { coal: 5000 }, emissionsT: 400, rooftopMw: null, curtailSolarMw: null, curtailWindMw: null }]; },
    fetchRooftop: async () => { calls.push('rooftop'); return [{ slotEnd: NOW + 1_800_000, mw: 3000 }]; },
    fetchPredispatch: async () => { calls.push('aemo'); return [{ slotEnd: NOW + 1_800_000, price: 40, demand: 9000, solarMw: 2000, windMw: 500 }]; },
    fetchIrradiance: async () => { calls.push('weather'); return [{ ts: NOW, gti: 800 }]; },
    fetchSolax: async () => { calls.push('solax'); return null; },
    ...over,
  };
}

test('a 429 from Open Electricity does not stop the other sources', async () => {
  const db = openDb(':memory:');
  const d = deps({ fetchGrid: async () => { throw new HttpError(429); } });
  const lines = await runCollect(db, NOW, d);
  assert.ok(lines.some((l) => l.includes('429')));
  assert.ok(d.calls.includes('aemo') && d.calls.includes('weather'));
});

test('sources run on their own schedules; SolaX only with a token', async () => {
  const db = openDb(':memory:');
  const d = deps();
  await runCollect(db, NOW, d);
  assert.deepEqual(d.calls.sort(), ['aemo', 'grid', 'rooftop', 'weather']);
  d.calls.length = 0;
  await runCollect(db, NOW + 300_000, d); // 5 min later: nothing due
  assert.deepEqual(d.calls, []);
  d.calls.length = 0;
  await runCollect(db, NOW + 600_000, d); // 10 min later: grid again
  assert.deepEqual(d.calls, ['grid']);
  const withSolax = deps({ env: { OE_KEY: 'k', SOLAX_TOKEN: 't', SOLAX_SN: 's' } });
  await runCollect(openDb(':memory:'), NOW, withSolax);
  assert.ok(withSolax.calls.includes('solax'));
});

test('collected rows land in their tables', async () => {
  const db = openDb(':memory:');
  await runCollect(db, NOW, deps());
  const count = (t: string) => (db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
  assert.equal(count('grid_5m'), 1);
  assert.equal(count('forecast_30m'), 1);
  assert.equal(count('rooftop_30m'), 1);
  assert.equal(count('weather_1h'), 1);
});

test('AEMO runs last and is marked before it starts, so a crash there cannot starve other sources', async () => {
  const db = openDb(':memory:');
  const order: string[] = [];
  let markedBefore = false;
  const d = deps({
    env: { OE_KEY: 'k', SOLAX_TOKEN: 't', SOLAX_SN: 's' },
    fetchPredispatch: async () => {
      order.push('aemo');
      markedBefore = db.prepare("SELECT value FROM meta WHERE key = 'last:aemo'").get() !== undefined;
      return [];
    },
    fetchSolax: async () => { order.push('solax'); return null; },
    fetchIrradiance: async () => { order.push('weather'); return []; },
  });
  await runCollect(db, NOW, d);
  assert.equal(order.at(-1), 'aemo');
  assert.ok(markedBefore);
});
