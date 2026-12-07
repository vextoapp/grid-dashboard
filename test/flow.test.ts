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
const offRect = (band: string) => {
  const [, x, y, w, h] = /<rect class="off-band" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(band)!;
  return { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
};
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
  assert.ok(Math.abs(offRect(both.get('solar-off')!).h / 1520 - perMw) / perMw < 0.02);
});

// The switched-off band's own lane, in both layouts: no solid end cap, a gap under its source, ending before any bend.
for (const size of ['narrow', 'wide'] as const) {
  test(`${size}: switched-off solar has its own lane, clear of the solar band and short of NSW`, () => {
    const svg = flowSvg(withOff({ solarMw: 1520, windMw: 75 }), size);
    const b = bands(svg);
    const off = offRect(b.get('solar-off')!);
    assert.doesNotMatch(b.get('solar-off')!, /class="node"/, 'no solid cap, so it does not read as running power');
    const solar = /<rect class="node" x="0" y="([\d.]+)" width="\d+" height="([\d.]+)"/.exec(b.get('solar')!)!;
    assert.ok(off.y >= Number(solar[1]) + Number(solar[2]) + 4, 'a visible gap under the solar band');
    const bendStart = Math.min(...[...svg.matchAll(/<path class="stream" d="M0 [\d.]+H([\d.]+)C/g)].map((m) => Number(m[1])));
    assert.ok(off.x + off.w < bendStart, 'ends before the bands bend towards NSW');
    const [, lx, ly] = /<tspan x="([\d.]+)" y="([\d.]+)">/.exec(b.get('solar-off')!)!;
    if (size === 'wide') {
      assert.ok(Number(lx) > off.x + off.w, 'label beside the band');
      assert.ok(Number(ly) > off.y && Number(ly) < off.y + off.h + 16, 'label level with the band');
    } else assert.ok(Number(ly) > off.y + off.h, 'label under the band');
  });
}

for (const [size, width] of [['narrow', 320], ['wide', 720]] as const) test(`fits a ${width}-wide viewBox without labels overflowing`, () => {
  const p = withOff({ solarMw: 400, windMw: 120 });
  p.sinks = [...p.sinks, { key: 'export', label: 'To South Australia', mw: 60, neighbour: 'South Australia' }];
  const svg = flowSvg(p, size);
  const [, w, h] = /viewBox="0 0 (\d+) ([\d.]+)"/.exec(svg)!;
  assert.equal(Number(w), width);
  const est = (s: string) => s.length * 14 * 0.6; // 14-unit text, generous average glyph width
  const spans = [...svg.matchAll(/<tspan x="([\d.]+)" y="([\d.]+)">([^<]*)<\/tspan>/g)];
  assert.ok(spans.length > 10);
  for (const [, x, y, text] of spans) {
    assert.ok(Number(x) + est(text) <= width, `"${text}" overflows`);
    assert.ok(Number(y) <= Number(h), `"${text}" below the picture`);
  }
  assert.equal(visibleText(bands(svg).get('import-south-australia')!), 'From South Australia 620 MW');
  assert.equal(visibleText(bands(svg).get('export-south-australia')!), 'To South Australia 60 MW');
});

test('the wide layout is marked for CSS and keeps one tab stop', () => {
  const svg = flowSvg(BASE, 'wide');
  assert.match(svg, /^<svg class="flow flow-wide" viewBox="0 0 720 [\d.]+" role="group" aria-labelledby="power-summary">/);
  assert.equal((svg.match(/tabindex="0"/g) ?? []).length, 1);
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
