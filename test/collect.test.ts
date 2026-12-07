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
    fetchFacilities: async () => { calls.push('facilities'); return [{ code: 'BAYSWATER', name: 'Bayswater', fuel: 'coal', lat: -32.3, lng: 150.9, capacityMw: 2640, duids: ['BW01', 'BW02'] }]; },
    fetchPredispatch: async () => { calls.push('aemo'); return [{ slotEnd: NOW + 1_800_000, price: 40, demand: 9000, solarMw: 2000, windMw: 500 }]; },
    fetchDispatch: async () => {
      calls.push('dispatch');
      return {
        flows: [{ ts: NOW, id: 'NSW1-QLD1', mw: -700 }, { ts: NOW - 3 * 86_400_000, id: 'NSW1-QLD1', mw: 1 }, { ts: NOW, id: 'NSW1-WA1', mw: 9 }],
        units: [{ ts: NOW, duid: 'BW02', mw: 600 }],
        curtail: { ts: NOW - 300_000, solarMw: 1100, windMw: 0 },
      };
    },
    fetchWeather: async () => { calls.push('weather'); return [{ ts: NOW, gti: 800, tempCbr: 20, tempSyd: 25 }]; },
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
  assert.deepEqual(d.calls.sort(), ['aemo', 'dispatch', 'facilities', 'grid', 'rooftop', 'weather']);
  d.calls.length = 0;
  await runCollect(db, NOW + 300_000, d); // 5 min later: only dispatch is due
  assert.deepEqual(d.calls, ['dispatch']);
  d.calls.length = 0;
  await runCollect(db, NOW + 600_000, d); // 10 min later: grid again
  assert.deepEqual(d.calls.sort(), ['dispatch', 'grid']);
  const withSolax = deps({ env: { OE_KEY: 'k', SOLAX_TOKEN: 't', SOLAX_SN: 's' } });
  await runCollect(openDb(':memory:'), NOW, withSolax);
  assert.ok(withSolax.calls.includes('solax'));
});

test('collected rows land in their tables', async () => {
  const db = openDb(':memory:');
  await runCollect(db, NOW, deps());
  const count = (t: string) => (db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
  assert.equal(count('grid_5m'), 2); // the Open Electricity row, and the switched-off row 5 minutes before it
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
    fetchWeather: async () => { order.push('weather'); return []; },
  });
  await runCollect(db, NOW, d);
  assert.equal(order.at(-1), 'aemo');
  assert.ok(markedBefore);
});

test('collector stores dispatch, prunes flows older than 2 days, and fills switched-off solar and wind', async () => {
  const db = openDb(':memory:');
  const lines = await runCollect(db, NOW, deps());
  assert.ok(lines.some((l) => l.startsWith('dispatch: 3 flows, 1 units; unknown links: NSW1-WA1')));
  assert.deepEqual(db.prepare('SELECT ts, id, mw FROM flows_5m').all().map((r) => ({ ...r })), [{ ts: NOW, id: 'NSW1-QLD1', mw: -700 }]);
  assert.deepEqual(db.prepare('SELECT duid, mw FROM unit_now').all().map((r) => ({ ...r })), [{ duid: 'BW02', mw: 600 }]);
  const row = db.prepare('SELECT mix, curtail_solar, curtail_wind FROM grid_5m WHERE ts = ?').get(NOW - 300_000) as Record<string, unknown>;
  assert.deepEqual({ ...row }, { mix: null, curtail_solar: 1100, curtail_wind: 0 });
});

test('switched-off figures land on the Open Electricity row without erasing its data, and vice versa', async () => {
  const db = openDb(':memory:');
  const d = deps({ fetchDispatch: async () => ({ flows: [], units: [], curtail: { ts: NOW, solarMw: 50, windMw: 5 } }) });
  await runCollect(db, NOW, d); // grid row at NOW first, then switched-off on top
  const row = db.prepare('SELECT mix, curtail_solar FROM grid_5m WHERE ts = ?').get(NOW) as { mix: string; curtail_solar: number };
  assert.equal(row.curtail_solar, 50);
  assert.ok(row.mix.includes('coal'));
  await runCollect(db, NOW + 600_000, d); // OE re-sends the row with null curtail: must not erase it
  assert.equal((db.prepare('SELECT curtail_solar AS c FROM grid_5m WHERE ts = ?').get(NOW) as { c: number }).c, 50);
});

test('an empty dispatch report keeps the previous unit readings', async () => {
  const db = openDb(':memory:');
  await runCollect(db, NOW, deps());
  await runCollect(db, NOW + 300_000, deps({ fetchDispatch: async () => ({ flows: [], units: [] }) }));
  assert.equal((db.prepare('SELECT count(*) AS n FROM unit_now').get() as { n: number }).n, 1);
});

test('collector fetches facilities at most once a day', async () => {
  const db = openDb(':memory:');
  const d = deps();
  await runCollect(db, NOW, d);
  await runCollect(db, NOW + 5 * 60_000, d);
  assert.equal(d.calls.filter((c) => c === 'facilities').length, 1);
  const row = db.prepare('SELECT name, fuel, duids FROM facilities').get() as { name: string; fuel: string; duids: string };
  assert.deepEqual([row.name, row.fuel, row.duids], ['Bayswater', 'coal', '["BW01","BW02"]']);
});

test('a bad facility row is skipped and logged; the good ones are still stored', async () => {
  const db = openDb(':memory:');
  const good = { code: 'BAYSWATER', name: 'Bayswater', fuel: 'coal', lat: -32.3, lng: 150.9, capacityMw: 2640, duids: ['BW01'] };
  const lines = await runCollect(db, NOW, deps({ fetchFacilities: async () => [
    good,
    { ...good, code: 'NOWHERE', lat: null as unknown as number }, // would break NOT NULL
    { ...good, name: 'Bayswater again' }, // would break the primary key
    { ...good, code: 'ERARING', name: 'Eraring' },
  ] }));
  assert.deepEqual((db.prepare('SELECT name FROM facilities ORDER BY code').all() as { name: string }[]).map((r) => r.name), ['Bayswater', 'Eraring']);
  assert.ok(lines.includes('facilities: 2 stations, skipped 2 bad rows (NOWHERE, BAYSWATER)'), lines.join('\n'));
  assert.ok((db.prepare("SELECT value FROM meta WHERE key = 'ok:facilities'").get() as { value: string } | undefined));
});

test('a facilities list with no usable rows keeps the stations already stored', async () => {
  const db = openDb(':memory:');
  await runCollect(db, NOW, deps());
  const bad = { code: 'X', name: 'X', fuel: 'coal', lat: Number.NaN, lng: 150, capacityMw: 1, duids: [] };
  await runCollect(db, NOW + 86_400_000, deps({ fetchFacilities: async () => [bad] }));
  assert.deepEqual((db.prepare('SELECT name FROM facilities').all() as { name: string }[]).map((r) => r.name), ['Bayswater']);
});

test('a facilities run that writes no stations is a failure, not ok', async () => {
  const db = openDb(':memory:');
  const bad = { code: 'X', name: 'X', fuel: 'coal', lat: Number.NaN, lng: 150, capacityMw: 1, duids: [] };
  const lines = await runCollect(db, NOW, deps({ fetchFacilities: async () => [bad] }));
  assert.ok(lines.includes('facilities: failed (no usable stations, skipped 1 bad row (X))'), lines.join('\n'));
  assert.equal(db.prepare("SELECT value FROM meta WHERE key = 'ok:facilities'").get(), undefined);
});

test('a source that succeeds records ok:<source>; a failed one keeps only last:<source>', async () => {
  const db = openDb(':memory:');
  await runCollect(db, NOW, deps({ fetchGrid: async () => { throw new HttpError(429); } }));
  const meta = (k: string) => (db.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
  assert.equal(meta('last:grid'), String(NOW));
  assert.equal(meta('ok:grid'), null);
  assert.equal(meta('ok:dispatch'), String(NOW));
  assert.equal(meta('ok:aemo'), String(NOW));
});
