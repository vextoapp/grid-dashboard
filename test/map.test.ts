import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../src/db.ts';
import { replaceFacilities, replaceUnits } from '../src/store.ts';
import { parseOeFacilities } from '../src/sources/openelectricity.ts';
import { project } from '../src/web/nsw-outline.ts';
import { mapSvg, stationsFor, type Station } from '../src/web/map.ts';
import type { Picture } from '../src/engine/picture.ts';

const TS = Date.UTC(2026, 11, 7, 4, 0);
const PIC: Picture = {
  ts: TS, stale: false,
  sources: [
    { key: 'coal', label: 'Coal', mw: 4281 },
    { key: 'rooftop', label: 'Rooftop solar', mw: 3100 },
    { key: 'import', label: 'From Queensland', mw: 620, neighbour: 'Queensland' },
  ],
  sinks: [
    { key: 'homes', label: 'Homes and businesses', mw: 7821 },
    { key: 'export', label: 'To Victoria', mw: 180, neighbour: 'Victoria' },
  ],
  switchedOff: null, temps: { sydney: null, canberra: null }, demandNote: null, renewShare: 0.3,
};

// The fixture's nine NSW stations, with live output for most of their units.
function fixtureStations(now = TS): Station[] {
  const db = openDb(':memory:');
  replaceFacilities(db, parseOeFacilities(JSON.parse(readFileSync(new URL('./fixtures/oe-facilities.json', import.meta.url), 'utf8'))));
  const mw: Record<string, number> = {
    BW01: 455, BW02: 455, BW03: 455, BW04: 455, // Bayswater 1,820 of 2,640
    ER01: 600, ER02: 600, ER03: 0, ER04: 0, TALWA1: 300, COLNSG1: -0.4, COLNSG2: -0.2, TUMUT3: 900, SHPUMP: 300,
    GUTHEGA: 40, SAPHWF1: 150, NYNGAN1: 80,
    VPGS1: 600, LYA1: 500, // Victorian units: never counted
  };
  replaceUnits(db, Object.entries(mw).map(([duid, v]) => ({ duid, ts: TS, mw: v })));
  return stationsFor(db, now); // Wallgrove has no reading at all
}

const stationTags = (svg: string) => [...svg.matchAll(/<g class="stn[^"]*"[^>]*>/g)].map((m) => m[0]);
const labelOf = (tag: string) => /aria-label="([^"]+)"/.exec(tag)![1];
const visibleLabels = (svg: string) =>
  [...svg.matchAll(/<text class="name"[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]);

test('project puts Sydney east of Canberra and north of it', () => {
  const [sx, sy] = project(-33.87, 151.21);
  const [cx, cy] = project(-35.28, 149.13);
  assert.ok(sx > cx, 'east');
  assert.ok(sy < cy, 'north');
});

test('stationsFor sums only each NSW station\'s own units, clamps at zero, and is null with no reading', () => {
  const by = Object.fromEntries(fixtureStations().map((s) => [s.name, s]));
  assert.equal(Object.keys(by).length, 9);
  assert.deepEqual(by.Bayswater, { name: 'Bayswater', fuel: 'coal', lat: -32.3361, lng: 150.9489, capacityMw: 2640, mw: 1820 });
  assert.equal(by['Tumut 3'].mw, 900); // the pump unit isn't part of the station
  assert.equal(by.Colongra.mw, 0);
  assert.equal(by['Wallgrove Battery'].mw, null);
});

test('unit readings more than 15 minutes old count as unavailable, so the map never shows old output as now', () => {
  const MIN = 60_000;
  assert.equal(fixtureStations(TS + 15 * MIN).find((s) => s.name === 'Bayswater')!.mw, 1820);
  const old = fixtureStations(TS + 16 * MIN);
  assert.ok(old.every((s) => s.mw === null));
  const svg = mapSvg(PIC, old);
  assert.ok(stationTags(svg).map(labelOf).includes('Bayswater, coal, live output unavailable'));
});

test('one focusable station per facility with an accessible name', () => {
  const st = fixtureStations();
  const svg = mapSvg(PIC, st);
  assert.match(svg, /^<svg class="map" viewBox="0 0 \d+ \d+" role="group" aria-labelledby="power-summary">/);
  const tags = stationTags(svg);
  assert.equal(tags.length, st.length);
  for (const t of tags) assert.match(t, /tabindex="-?[01]" role="img" aria-label="[^"]+"/);
  const labels = tags.map(labelOf);
  assert.ok(labels.includes('Bayswater, coal, 1,820 MW now, 69% of its maximum'));
  assert.ok(labels.includes('Colongra, gas, not running now'));
  assert.ok(labels.includes('Wallgrove Battery, big battery, live output unavailable'));
  assert.match(svg, /<g class="stn f-coal"[^>]*aria-label="Bayswater/);
  // Every station has an invisible hit circle of at least 28 units (22 px when the map is 252 px wide).
  const hits = [...svg.matchAll(/<circle class="hit"[^>]* r="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(hits.length, st.length);
  for (const r of hits) assert.ok(r >= 28);
});

test('the map is one tab stop: the first focusable item in DOM order has tabindex 0 and the rest -1', () => {
  const focusable = (svg: string) => [...svg.matchAll(/<g [^>]*tabindex="(-?\d)"[^>]*>/g)];
  const svg = mapSvg(PIC, fixtureStations());
  const items = focusable(svg);
  assert.equal(items.filter((m) => m[1] === '0').length, 1, 'one tab stop');
  assert.equal(items[0][1], '0', 'the first in DOM order (grid.js Home key) is the tab stop');
  assert.match(items[0][0], /class="roof"/);
  assert.deepEqual(stationTags(svg).filter((t) => t.includes('tabindex="0"')), []);

  const noStations = focusable(mapSvg(PIC, []));
  assert.equal(noStations[0][1], '0', 'with no stations, the rooftop patch or an arrow is still reachable');
  assert.equal(noStations.filter((m) => m[1] === '0').length, 1);

  const night = focusable(mapSvg({ ...PIC, sources: PIC.sources.filter((x) => x.key !== 'rooftop'), sinks: [] }, []));
  assert.match(night[0][0], /class="arrow[^"]*" data-neighbour="Queensland"[^>]* tabindex="0"/);

  const stationsOnly = mapSvg({ ...PIC, sources: [], sinks: [] }, fixtureStations());
  assert.match(labelOf(stationTags(stationsOnly).find((t) => t.includes('tabindex="0"'))!), /^Bayswater,/);
  assert.doesNotMatch(mapSvg({ ...PIC, sources: [], sinks: [] }, []), /tabindex/);
});

test('circle area is proportional to output', () => {
  const svg = mapSvg(PIC, fixtureStations());
  const r = (name: string) => Number(new RegExp(`aria-label="${name},[^"]*">[\\s\\S]*?<circle class="dot"[^>]* r="([\\d.]+)"`).exec(svg)![1]);
  const ratio = (r('Bayswater') / r('Tallawarra')) ** 2;
  assert.ok(Math.abs(ratio - 1820 / 300) < 0.15, `area ratio ${ratio}`);
});

test('largest five are labelled', () => {
  const names = visibleLabels(mapSvg(PIC, fixtureStations()));
  assert.deepEqual(names.sort(), ['Bayswater', 'Eraring', 'Sapphire Wind Farm', 'Tallawarra', 'Tumut 3']);
});

test('stations with no live output are hollow', () => {
  const svg = mapSvg(PIC, fixtureStations());
  const dot = (name: string) => new RegExp(`aria-label="${name},[^"]*">[\\s\\S]*?(<circle class="dot[^"]*")`).exec(svg)![1];
  assert.equal(dot('Colongra'), '<circle class="dot off"');
  assert.equal(dot('Wallgrove Battery'), '<circle class="dot off"');
  assert.equal(dot('Bayswater'), '<circle class="dot"');
});

test('arrows only for neighbours with flows', () => {
  const svg = mapSvg(PIC, []);
  const arrows = [...svg.matchAll(/<g class="arrow[^"]*" data-neighbour="([^"]+)"[^>]*>/g)];
  assert.deepEqual(arrows.map((m) => m[1]), ['Queensland', 'Victoria']);
  assert.match(svg, />\+620 MW from Queensland</);
  assert.match(svg, />180 MW to Victoria</);
  assert.match(svg, /data-neighbour="Queensland"[^>]* tabindex="-1" role="img" aria-label="\+620 MW from Queensland"/);
  const width = (n: string) => Number(new RegExp(`data-neighbour="${n}"[\\s\\S]*?data-w="([\\d.]+)"`).exec(svg)![1]);
  assert.ok(width('Queensland') > width('Victoria'));
  assert.doesNotMatch(svg, /South Australia/);
});

test('renders without facilities (outline, arrows, rooftop only)', () => {
  const svg = mapSvg(PIC, []);
  assert.match(svg, /<path class="land"/);
  assert.match(svg, /<path class="act"/);
  assert.match(svg, /<path class="near"/);
  assert.equal(stationTags(svg).length, 0);
  assert.match(svg, /<g class="roof"[^>]*aria-label="Rooftop solar on about 1 million homes: 3,100 MW"/);
  assert.equal(visibleLabels(svg).length, 0);
  // No rooftop figure, no overlay.
  assert.doesNotMatch(mapSvg({ ...PIC, sources: PIC.sources.filter((s) => s.key !== 'rooftop') }, []), /class="roof"/);
});

test('station names are escaped', () => {
  const svg = mapSvg(PIC, [{ name: 'A & <B>', fuel: 'gas', lat: -33, lng: 150, capacityMw: 100, mw: 50 }]);
  assert.match(svg, /aria-label="A &amp; &lt;B&gt;, gas, 50 MW now, 50% of its maximum"/);
  assert.doesNotMatch(svg, /<B>/);
});
