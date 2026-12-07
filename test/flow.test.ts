import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowSvg, flowTable } from '../src/web/flow.ts';
import type { Picture } from '../src/engine/picture.ts';

// Real numbers from a 2 pm reading, plus a South Australian import for the longest label.
const BASE: Picture = {
  ts: Date.UTC(2026, 11, 7, 4, 0), stale: false,
  sources: [
    { key: 'coal', label: 'Coal', mw: 4281 },
    { key: 'rooftop', label: 'Rooftop solar', mw: 3100 },
    { key: 'solar', label: 'Big solar farms', mw: 2448 },
    { key: 'import', label: 'From South Australia', mw: 620, neighbour: 'South Australia' },
    { key: 'wind', label: 'Wind', mw: 319 },
    { key: 'hydro', label: 'Hydro', mw: 104 },
    { key: 'gas', label: 'Gas', mw: 83 },
    { key: 'battery', label: 'Big batteries (discharging)', mw: 12 },
  ],
  sinks: [
    { key: 'homes', label: 'Homes and businesses', mw: 10_787 },
    { key: 'export', label: 'To Victoria', mw: 180, neighbour: 'Victoria' },
  ],
  switchedOff: null,
  temps: { sydney: 31, canberra: 27 }, demandNote: 'high', renewShare: 0.55,
};
const withOff = (off: Picture['switchedOff']): Picture => ({ ...BASE, switchedOff: off });

// Each band's markup, keyed by data-key.
function bands(svg: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of svg.matchAll(/<g class="band[^"]*" data-key="([^"]+)"[^>]*>([\s\S]*?)<\/g>/g)) out.set(m[1], m[2]);
  return out;
}
// The visible label text of a band (not its hover title), lines joined with spaces.
const visibleText = (band: string) =>
  band.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/<\/tspan>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const nodeHeight = (band: string) => Number(/<rect class="node"[^>]* height="([\d.]+)"/.exec(band)![1]);

test('one band per source and sink with labels', () => {
  const svg = flowSvg(BASE);
  assert.match(svg, /^<svg class="flow" viewBox="0 0 320 [\d.]+" role="group" aria-labelledby="power-summary">/);
  const b = bands(svg);
  assert.equal(b.size, BASE.sources.length + BASE.sinks.length);
  assert.equal((svg.match(/tabindex="0"/g) ?? []).length, 1, 'one tab stop; grid.js roves between bands');
  assert.equal((svg.match(/tabindex="-1"/g) ?? []).length, b.size - 1);
  assert.equal(visibleText(b.get('coal')!), 'Coal 4,281 MW');
  assert.equal(visibleText(b.get('import-south-australia')!), 'From South Australia 620 MW');
  assert.equal(visibleText(b.get('battery')!), 'Big batteries (discharging) 12 MW');
  assert.equal(visibleText(b.get('homes')!), 'Homes and businesses 10,787 MW');
  assert.equal(visibleText(b.get('export-victoria')!), 'To Victoria 180 MW');
  assert.match(b.get('coal')!, /<title>Coal, 4,281 MW<\/title>/);
  const tags = [...svg.matchAll(/<g class="band[^>]*>/g)].map((m) => m[0]);
  assert.equal(tags.length, b.size);
  for (const t of tags) assert.match(t, /tabindex="-?[01]" role="img" aria-label="[^"]+ [\d,]+ MW"/);
  assert.match(svg, /data-key="coal" tabindex="0" role="img" aria-label="Coal, 4,281 MW"/);
  assert.match(svg, /class="band f-coal"/);
  assert.match(svg, /class="band f-import"/);
  assert.match(svg, />NSW</);
});

test('band heights are proportional to MW', () => {
  const b = bands(flowSvg(BASE));
  const perMw = nodeHeight(b.get('coal')!) / 4281;
  for (const [key, mw] of [['rooftop', 3100], ['solar', 2448], ['wind', 319], ['homes', 10_787]] as const) {
    assert.ok(Math.abs(nodeHeight(b.get(key)!) / mw - perMw) / perMw < 0.02, key);
  }
  assert.equal(nodeHeight(b.get('battery')!), 2); // 12 MW would be under the 2 px minimum
});

test('switched-off band only when present', () => {
  assert.doesNotMatch(flowSvg(BASE), /switched off/);
  assert.doesNotMatch(flowSvg(withOff({ solarMw: 0, windMw: 0 })), /switched off/);

  const svg = flowSvg(withOff({ solarMw: 400, windMw: 0 }));
  const b = bands(svg);
  assert.equal(b.size, BASE.sources.length + BASE.sinks.length + 1);
  assert.equal(visibleText(b.get('solar-off')!), 'switched off: 400 MW');
  assert.match(b.get('solar-off')!, /class="off-band"/);
  assert.equal(b.has('wind-off'), false);

  const both = bands(flowSvg(withOff({ solarMw: 1520, windMw: 75 })));
  assert.equal(visibleText(both.get('wind-off')!), 'switched off: 75 MW');
  // Same scale as the bands that reach NSW.
  const perMw = nodeHeight(both.get('coal')!) / 4281;
  assert.ok(Math.abs(nodeHeight(both.get('solar-off')!) / 1520 - perMw) / perMw < 0.02);
});

test('fits a 320-wide viewBox without labels overflowing', () => {
  const p = withOff({ solarMw: 400, windMw: 120 });
  p.sinks = [...p.sinks, { key: 'export', label: 'To South Australia', mw: 60, neighbour: 'South Australia' }];
  const svg = flowSvg(p);
  const [, w, h] = /viewBox="0 0 (\d+) ([\d.]+)"/.exec(svg)!;
  assert.equal(Number(w), 320);
  const est = (s: string) => s.length * 14 * 0.6; // 14-unit text, generous average glyph width
  const spans = [...svg.matchAll(/<tspan x="([\d.]+)" y="([\d.]+)">([^<]*)<\/tspan>/g)];
  assert.ok(spans.length > 10);
  for (const [, x, y, text] of spans) {
    assert.ok(Number(x) + est(text) <= 320, `"${text}" overflows`);
    assert.ok(Number(y) <= Number(h), `"${text}" below the picture`);
  }
  assert.equal(visibleText(bands(svg).get('import-south-australia')!), 'From South Australia 620 MW');
  assert.equal(visibleText(bands(svg).get('export-south-australia')!), 'To South Australia 60 MW');
});

test('table lists the same numbers', () => {
  const p = withOff({ solarMw: 400, windMw: 0 });
  const t = flowTable(p);
  assert.match(t, /^<table class="visually-hidden">/);
  for (const s of [...p.sources, ...p.sinks]) {
    assert.match(t, new RegExp(`<th scope="row">${s.label.replace(/[()]/g, '\\$&')}</th><td>${Math.round(s.mw).toLocaleString('en-AU')} MW</td>`), s.label);
  }
  assert.match(t, /<th scope="row">Solar farms<\/th><td>400 MW<\/td>/);
  assert.doesNotMatch(t, /Wind farms/);
});
