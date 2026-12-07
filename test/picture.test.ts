import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { upsertGrid, upsertCurtailment, insertFlows, upsertRooftop, upsertWeather } from '../src/store.ts';
import { buildPicture, summarySentence, homesFor, HOME_AVG_KW } from '../src/engine/picture.ts';
import type { Flow } from '../src/sources/dispatch.ts';

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 7, 2, 7); // 1:07 pm in Sydney
const ROW = NOW - 7 * MIN; // newest grid row (interval start), 1:00 pm

type Opts = { rooftop?: number | null; demand?: number | null; ts?: number };
function grid(db: DatabaseSync, mix: Record<string, number>, o: Opts = {}) {
  upsertGrid(db, [{ ts: o.ts ?? ROW, price: 50, demand: o.demand ?? null, mix, emissionsT: 300, rooftopMw: o.rooftop ?? null, curtailSolarMw: null, curtailWindMw: null }]);
}
// flows_5m ts is the interval END, so the flow for the newest grid row sits 5 minutes after it.
function flows(db: DatabaseSync, rows: Omit<Flow, 'ts'>[], ts = ROW + 5 * MIN) {
  insertFlows(db, rows.map((r) => ({ ...r, ts })), NOW);
}

const MIDDAY = { coal: 4000, solar: 5200, wind: 500, hydro: 300 }; // solar includes 3,000 MW of rooftops
const NIGHT = { coal: 6500, gas: 300, wind: 700, hydro: 900, solar: 0 };

test('midday: solar first, rooftop split out, sentence names solar and coal shares', () => {
  const db = openDb(':memory:');
  grid(db, MIDDAY, { rooftop: 3000 });
  const p = buildPicture(db, NOW)!;
  assert.equal(p.ts, ROW);
  assert.equal(p.stale, false);
  assert.equal(p.sources.find((s) => s.key === 'rooftop')?.mw, 3000);
  assert.equal(p.sources.find((s) => s.key === 'solar')?.mw, 2200);
  assert.deepEqual(p.sources.map((s) => s.mw), [...p.sources.map((s) => s.mw)].sort((a, b) => b - a));
  assert.equal(p.sinks.find((s) => s.key === 'homes')?.mw, 10000);
  assert.ok(Math.abs(p.renewShare - 0.6) < 1e-9);
  const s = summarySentence(p);
  assert.ok(s.startsWith("Right now solar (big farms and rooftops) makes 52% of NSW's power and coal 40%."), s);
});

test('night: no solar clause, no switched-off clause', () => {
  const db = openDb(':memory:');
  grid(db, NIGHT, { rooftop: 0 });
  const s = summarySentence(buildPicture(db, NOW)!);
  assert.ok(s.startsWith("Right now coal makes 77% of NSW's power and hydro 11%."), s);
  assert.doesNotMatch(s, /solar/i);
  assert.doesNotMatch(s, /switched off/);
});

test('importing from Queensland adds a clause with homes equivalent', () => {
  const db = openDb(':memory:');
  grid(db, NIGHT, { rooftop: 0 });
  flows(db, [{ id: 'NSW1-QLD1', mw: -500 }, { id: 'N-Q-MNSP1', mw: -120 }]); // NSW is the "from" end: negative = into NSW
  const p = buildPicture(db, NOW)!;
  const imp = p.sources.find((s) => s.key === 'import')!;
  assert.equal(imp.neighbour, 'Queensland');
  assert.equal(imp.mw, 620);
  assert.equal(imp.label, 'From Queensland');
  const s = summarySentence(p);
  assert.match(s, /buying/);
  assert.match(s, /from Queensland/);
  assert.match(s, /homes/);
  assert.match(s, /NSW is buying 620 MW from Queensland \(enough for about [\d,]+ homes\)\./);
});

test('exporting to Victoria reads as selling', () => {
  const db = openDb(':memory:');
  grid(db, NIGHT, { rooftop: 0 });
  flows(db, [{ id: 'VIC1-NSW1', mw: -400 }]); // VIC is the "from" end: negative = out of NSW
  const p = buildPicture(db, NOW)!;
  const exp = p.sinks.find((s) => s.key === 'export')!;
  assert.equal(exp.neighbour, 'Victoria');
  assert.equal(exp.mw, 400);
  assert.equal(p.sinks.find((s) => s.key === 'homes')!.mw, 8400 - 400);
  const s = summarySentence(p);
  assert.match(s, /selling 400 MW to Victoria/);
  assert.doesNotMatch(s, /buying/);
});

test('small flows under 50 MW are left out', () => {
  const db = openDb(':memory:');
  grid(db, NIGHT, { rooftop: 0 });
  flows(db, [{ id: 'NSW1-QLD1', mw: -30 }, { id: 'VIC1-NSW1', mw: -40 }]);
  const p = buildPicture(db, NOW)!;
  assert.equal(p.sources.some((s) => s.key === 'import'), false);
  assert.equal(p.sinks.some((s) => s.key === 'export'), false);
  assert.doesNotMatch(summarySentence(p), /buying|selling|Queensland|Victoria/);
});

test('flows more than 15 minutes older than the grid row are left out', () => {
  const db = openDb(':memory:');
  grid(db, NIGHT, { rooftop: 0 });
  flows(db, [{ id: 'NSW1-QLD1', mw: -600 }], ROW - 20 * MIN);
  assert.equal(buildPicture(db, NOW)!.sources.some((s) => s.key === 'import'), false);
});

test(`switched-off solar over 50 MW adds the clause "switched off because there's more than the grid needs"`, () => {
  const db = openDb(':memory:');
  grid(db, MIDDAY, { rooftop: 3000 });
  upsertCurtailment(db, { ts: ROW + 5 * MIN, solarMw: 400, windMw: 20 }); // from AEMO, on the next row
  const p = buildPicture(db, NOW)!;
  assert.deepEqual(p.switchedOff, { solarMw: 400, windMw: 20 });
  assert.equal(p.ts, ROW, 'a switched-off-only row is not the picture row');
  const s = summarySentence(p);
  assert.match(s, /switched off because there's more than the grid needs/);
  assert.match(s, /Solar farms could make another 400 MW, but that power is switched off/);
  assert.doesNotMatch(s, /wind/i);
});

test('switched-off under 50 MW, or older than 15 minutes, adds nothing', () => {
  const db = openDb(':memory:');
  grid(db, MIDDAY, { rooftop: 3000 });
  upsertCurtailment(db, { ts: ROW, solarMw: 30, windMw: 10 });
  assert.doesNotMatch(summarySentence(buildPicture(db, NOW)!), /switched off/);
  const old = openDb(':memory:');
  grid(old, MIDDAY, { rooftop: 3000 });
  upsertCurtailment(old, { ts: ROW - 20 * MIN, solarMw: 400, windMw: 0 });
  assert.equal(buildPicture(old, NOW)!.switchedOff, null);
});

test('battery discharging is a source; charging is a sink', () => {
  const db = openDb(':memory:');
  grid(db, { ...MIDDAY, battery: -210 }, { rooftop: 3000 });
  const p = buildPicture(db, NOW)!;
  assert.equal(p.sinks.find((s) => s.key === 'battery')?.mw, 210);
  assert.equal(p.sinks.find((s) => s.key === 'homes')?.mw, 10000 - 210);
  const d = openDb(':memory:');
  grid(d, { ...NIGHT, battery: 300 }, { rooftop: 0 });
  assert.equal(buildPicture(d, NOW)!.sources.find((s) => s.key === 'battery')?.mw, 300);
});

test('sources under 1% of the total merge into other', () => {
  const db = openDb(':memory:');
  grid(db, { ...NIGHT, bioenergy: 40, distillate: 5 }, { rooftop: 0 });
  const p = buildPicture(db, NOW)!;
  assert.equal(p.sources.some((s) => s.key === 'bioenergy' || s.key === 'distillate'), false);
  assert.equal(p.sources.find((s) => s.key === 'other')?.mw, 45);
});

test('rooftop: falls back to a recent row, then the rooftop forecast, then one combined solar source', () => {
  const recent = openDb(':memory:');
  grid(recent, MIDDAY, { rooftop: 2900, ts: ROW - 40 * MIN });
  grid(recent, MIDDAY);
  assert.equal(buildPicture(recent, NOW)!.sources.find((s) => s.key === 'rooftop')?.mw, 2900);

  const forecast = openDb(':memory:');
  grid(forecast, MIDDAY, { rooftop: 2900, ts: ROW - 70 * MIN }); // too old
  grid(forecast, MIDDAY);
  upsertRooftop(forecast, [{ slotEnd: Date.UTC(2026, 11, 7, 2, 30), mw: 3100 }]); // the half-hour holding 1:00 pm
  assert.equal(buildPicture(forecast, NOW)!.sources.find((s) => s.key === 'rooftop')?.mw, 3100);

  const none = openDb(':memory:');
  grid(none, MIDDAY);
  const p = buildPicture(none, NOW)!;
  assert.equal(p.sources.some((s) => s.key === 'rooftop'), false);
  assert.equal(p.sources.find((s) => s.key === 'solar')?.mw, 5200);
  assert.equal(p.sources.find((s) => s.key === 'solar')?.label, 'Solar (farms and rooftops)');
  assert.ok(summarySentence(p).startsWith("Right now solar (farms and rooftops together) makes 52%"));
});

test('temperatures from the nearest hour within 2 hours; demand note against the 28-day mean', () => {
  const db = openDb(':memory:');
  for (let d = 1; d <= 3; d++) grid(db, NIGHT, { ts: ROW - d * 86_400_000, demand: 8000 });
  grid(db, NIGHT, { rooftop: 0, demand: 9000 });
  upsertWeather(db, [{ ts: NOW - 3 * 3_600_000, gti: 0, tempCbr: 10, tempSyd: 12 }, { ts: NOW + 53 * MIN, gti: 500, tempCbr: 24, tempSyd: 31 }]);
  const p = buildPicture(db, NOW)!;
  assert.deepEqual(p.temps, { sydney: 31, canberra: 24 });
  assert.equal(p.demandNote, 'high');
  const plain = openDb(':memory:');
  grid(plain, NIGHT, { rooftop: 0 });
  const q = buildPicture(plain, NOW)!;
  assert.deepEqual(q.temps, { sydney: null, canberra: null });
  assert.equal(q.demandNote, null);
});

test('demand note matches past rows anywhere in the same half-hour, not only on the boundary', () => {
  const db = openDb(':memory:');
  const at = ROW + 5 * MIN; // 12:05 pm NEM
  for (let d = 1; d <= 3; d++) for (const m of [5, 10]) grid(db, NIGHT, { ts: ROW - d * 86_400_000 + m * MIN, demand: 8000 });
  grid(db, NIGHT, { ts: ROW - 86_400_000 + 30 * MIN, demand: 20000 }); // next half-hour: must not count
  grid(db, NIGHT, { rooftop: 0, demand: 8000, ts: at }); // 'low' if the next half-hour leaked in
  assert.equal(buildPicture(db, NOW)!.demandNote, 'normal');
});

test('missing flows and facilities still builds a picture', () => {
  const db = openDb(':memory:');
  grid(db, MIDDAY, { rooftop: 3000 });
  const p = buildPicture(db, NOW)!;
  assert.ok(p);
  assert.equal(p.switchedOff, null);
  assert.ok(summarySentence(p).length > 0);
});

test('no grid rows → null', () => {
  const db = openDb(':memory:');
  upsertCurtailment(db, { ts: ROW, solarMw: 400, windMw: 0 }); // a switched-off-only row is not a grid row
  assert.equal(buildPicture(db, NOW), null);
});

test('stale when newest row is 40 minutes old', () => {
  const db = openDb(':memory:');
  grid(db, NIGHT, { rooftop: 0, ts: NOW - 40 * MIN });
  const p = buildPicture(db, NOW)!;
  assert.equal(p.stale, true);
  const s = summarySentence(p);
  assert.ok(s.startsWith('As of 12:32 pm, coal makes'), s);
  assert.equal(buildPicture(openDb(':memory:'), NOW), null);
});

test('sentence never contains MW without words', () => {
  const db = openDb(':memory:');
  grid(db, { ...MIDDAY, battery: -200 }, { rooftop: 3000 });
  flows(db, [{ id: 'NSW1-QLD1', mw: -1250 }, { id: 'VIC1-NSW1', mw: -300 }]);
  upsertCurtailment(db, { ts: ROW, solarMw: 400, windMw: 120 });
  const s = summarySentence(buildPicture(db, NOW)!);
  assert.ok(s.split(/(?<=\.) /).length <= 3, s);
  for (const m of s.matchAll(/[\d,]+ MW/g)) {
    const before = s.slice(0, m.index).split(/(?<=\.) /).at(-1)!;
    assert.match(before, /\b(buying|selling|farms|another)\b/, `"${m[0]}" lacks plain words before it in: ${s}`);
  }
});

test('homesFor rounds to 2 significant figures', () => {
  assert.equal(HOME_AVG_KW, 0.65);
  assert.equal(homesFor(620), 'about 950,000 homes'); // 620,000 kW ÷ 0.65 kW = 953,846
  assert.equal(homesFor(1), 'about 1,500 homes');
  assert.equal(homesFor(1250), 'about 1.9 million homes');
});
