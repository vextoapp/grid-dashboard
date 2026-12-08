import { test } from 'node:test';
import assert from 'node:assert/strict';
import { powerFacts } from '../src/web/power-facts.ts';
import { renderHome, type HomeView } from '../src/web/page-home.ts';
import { homesFor, type Picture } from '../src/engine/picture.ts';
import { readerPlan } from '../src/engine/defaults.ts';
import type { Slot } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const T0 = localMs('2026-12-02', '13:00');
const slots: Slot[] = Array.from({ length: 48 }, (_, i) => ({
  start: T0 + i * 1_800_000, end: T0 + (i + 1) * 1_800_000, price: 80, renewShare: 0.4, gKwh: 500, solarKw: 2, typical: false,
}));
const PIC: Picture = {
  ts: T0, stale: false,
  sources: [
    { key: 'coal', label: 'Coal', mw: 5000 },
    { key: 'rooftop', label: 'Rooftop solar', mw: 2500 },
    { key: 'import', label: 'From Queensland', mw: 620, neighbour: 'Queensland' },
  ],
  sinks: [
    { key: 'homes', label: 'Homes and businesses', mw: 7710 },
    { key: 'battery', label: 'Into big batteries', mw: 210 },
    { key: 'export', label: 'To Victoria', mw: 200, neighbour: 'Victoria' },
  ],
  switchedOff: null, temps: { sydney: 31.4, canberra: 27 }, demandNote: 'high', renewShare: 0.3,
};
const appliance = { id: 'dishwasher', label: 'Dishwasher', kw: 1.8, hours: 2, earliest: '00:00', latest: '24:00', kind: 'delay' as const };
const view = (over: Partial<HomeView> = {}): HomeView => ({
  live: { ts: T0, price: 80, renewShare: 0.42, gKwh: 480, mix: { coal: 5000, solar: 2500, wind: 600 } },
  lastTs: T0,
  verdict: 'good',
  windows: [{ appliance, best: { start: T0 + 3_600_000, end: T0 + 3 * 3_600_000, costC: 7, gKwh: 200, typical: false }, worst: null }],
  slots,
  plan: readerPlan('flat-solar', 'evoenergy'),
  type: 'flat-solar',
  distributor: 'evoenergy',
  generatedAt: T0,
  picture: PIC,
  records: { greenest: { ts: T0, share: 0.87 }, vsLastYear: null, greenestDayThisMonth: { day: 4, share: 0.8 }, negativeHours: 212, greenestHour: 13 },
  stations: [{ name: 'Bayswater', fuel: 'coal', lat: -32.39, lng: 150.95, capacityMw: 2640, mw: 1820 }],
  fresh: { grid: T0, dispatch: T0, aemo: T0, weather: T0, facilities: T0 },
  ...over,
});

test('facts: biggest share, batteries, largest trade, in that order', () => {
  const f = powerFacts(PIC);
  assert.deepEqual(f.map((x) => x.big), ['62% coal', '210 MW', '620 MW']);
  assert.equal(f[0].line, 'of NSW’s power');
  assert.equal(f[1].line, 'into big batteries');
  assert.equal(f[2].line, `buying from Queensland, enough for ${homesFor(620)}`);
});
test('facts: solar and rooftop are combined', () => {
  const p = { ...PIC, sources: [{ key: 'solar', label: 'Solar farms', mw: 3000 }, { key: 'rooftop', label: 'Rooftop solar', mw: 3000 }, { key: 'coal', label: 'Coal', mw: 4000 }] } as Picture;
  assert.deepEqual(powerFacts(p)[0], { big: '60% solar', line: 'big farms and rooftops together' });
});
test('facts: under 100 MW is left out; switched off counts solar plus wind', () => {
  const p = { ...PIC, sinks: [{ key: 'homes', label: 'Homes', mw: 7000 }], sources: PIC.sources.filter((s) => s.key !== 'import'), switchedOff: { solarMw: 60, windMw: 50 } } as Picture;
  const f = powerFacts(p);
  assert.equal(f.length, 2);
  assert.deepEqual(f[1], { big: '110 MW', line: 'of solar and wind switched off: more than the grid needs' });
});
test('power section: summary stays for screen readers, facts sit beside the card', () => {
  const h = renderHome(view());
  assert.match(h, /<p id="power-summary" class="visually-hidden">/);
  assert.ok(h.indexOf('class="facts"') < h.indexOf('class="power-card"'));
});
test('power section: no facts means no empty column', () => {
  const h = renderHome(view({ picture: { ...PIC, sources: [{ key: 'coal', label: 'Coal', mw: 0 }], sinks: [{ key: 'homes', label: 'Homes', mw: 0 }] } }));
  assert.match(h, /class="power-card"/);
  assert.doesNotMatch(h, /class="facts"|split-facts/);
});
