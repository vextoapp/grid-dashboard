import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nowCard } from '../src/web/now-card.ts';
import type { Live } from '../src/engine/types.ts';
import type { Picture } from '../src/engine/picture.ts';
import { localMs } from '../src/time.ts';

const T0 = localMs('2026-12-02', '13:00');
const LIVE: Live = { ts: T0, price: 80, renewShare: 0.42, gKwh: 480, mix: { coal: 5000, solar: 2500, wind: 600 } };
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

test('full card: renewable share, a rect per source, top-four legend, three stats, link', () => {
  const h = nowCard(LIVE, PIC);
  assert.match(h, /42% renewable/);
  assert.equal((h.match(/<rect /g) ?? []).length, PIC.sources.length);
  assert.match(h, /class="f-rooftop"/);
  assert.equal((h.match(/<li>/g) ?? []).length, Math.min(4, PIC.sources.length));
  assert.match(h, /480 g\/kWh/);
  assert.match(h, /8\.0c\/kWh/);
  assert.match(h, /7,710 MW/);
  assert.match(h, /href="#power"/);
  assert.doesNotMatch(h, /style=/);
});
test('bioenergy and distillate use the f-other colour class, in the bar and the legend', () => {
  const p: Picture = { ...PIC, sources: [...PIC.sources, { key: 'bioenergy', label: 'Bioenergy', mw: 900 }] };
  const h = nowCard(LIVE, p);
  assert.match(h, /class="f-other"/);
  assert.match(h, /class="swatch f-other"/);
  assert.doesNotMatch(h, /f-bioenergy/);
});
test('no picture: live figures only', () => {
  const h = nowCard(LIVE, null);
  assert.match(h, /42% renewable/);
  assert.doesNotMatch(h, /<svg|mix-legend|NSW demand|href="#power"/);
});
test('no live: picture share and demand, no CO₂ or wholesale', () => {
  const h = nowCard(null, PIC);
  assert.match(h, /30% renewable/);
  assert.doesNotMatch(h, /g\/kWh|Wholesale/);
});
test('no live and no picture: no card', () => {
  assert.equal(nowCard(null, null), '');
});
test('no stats at all: no empty definition list', () => {
  const h = nowCard(null, { ...PIC, sinks: [] });
  assert.match(h, /30% renewable/);
  assert.doesNotMatch(h, /<dl/);
});
