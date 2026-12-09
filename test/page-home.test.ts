import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMe, type MeView } from '../src/web/page-me.ts';
import { renderHome, detailCharts, planChip, adviceParts, sharedLine, type HomeView } from '../src/web/page-home.ts';
import { ATTRIBUTION, REPO_URL, layout } from '../src/web/html.ts';
import { lineChart } from '../src/web/chart.ts';
import { readerPlan } from '../src/engine/defaults.ts';
import type { Slot } from '../src/engine/types.ts';
import type { Picture } from '../src/engine/picture.ts';
import { localMs, fmtTime } from '../src/time.ts';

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
  typical: null,
  ...over,
});

test('renders the verdict, windows and attribution', () => {
  const html = renderHome(view());
  assert.match(html, /Good time to run things/);
  assert.match(html, /<p class="lead">2:00 pm<\/p>/);
  assert.match(html, /Set the delay start/);
  assert.match(html, /Open Electricity \(CC BY-NC 4\.0\), AEMO, Open-Meteo/);
});

test('stale data says so instead of a verdict', () => {
  const html = renderHome(view({ live: null, verdict: 'unknown', lastTs: T0 - 7_200_000 }));
  assert.match(html, /Data delayed since 11:00 am/);
  assert.doesNotMatch(html, /Good time to run things/);
});

test('no window fits: says so and to start as early as possible', () => {
  const html = renderHome(view({ windows: [{ appliance, best: null, worst: null }] }));
  assert.match(html, /Doesn’t fit in the allowed hours/);
  assert.doesNotMatch(html, /Any time is about the same/);
});

test('typical windows are labelled', () => {
  const html = renderHome(view({ windows: [{ appliance, best: { start: T0, end: T0 + 7_200_000, costC: 7, gKwh: 200, typical: true }, worst: null }] }));
  assert.match(html, /typical pattern, not forecast/);
});

test('text is escaped', () => {
  const html = renderHome(view({ windows: [{ appliance: { ...appliance, label: '<script>x</script>' }, best: null, worst: null }] }));
  assert.ok(!html.includes('<script>x'));
  assert.match(html, /&lt;script&gt;x/);
});

test('lineChart draws a zero line when values go negative', () => {
  const svg = lineChart([{ label: 'Price', values: [-20, 10, 50], unit: 'c/kWh' }], ['1 pm', '2 pm', '3 pm']);
  assert.match(svg, /<svg/);
  assert.match(svg, /data-zero/);
});

test('rate and feed-in fields stay empty unless the reader set them, so a new network gets its own rates', () => {
  const html = renderHome(view());
  assert.match(html, /name="rate"[^>]*value=""[^>]*placeholder="33"|name="rate"[^>]*placeholder="33"[^>]*value=""/);
  const custom = renderHome(view({ custom: { rate: 28, fit: null } }));
  assert.match(custom, /name="rate"[^>]*value="28"/);
});

test('renders the WattsWeekly header with Grid as the current page', () => {
  const html = renderHome(view());
  assert.match(html, /<header class="site">/);
  assert.match(html, /href="https:\/\/wattsweekly\.com\/blog"/);
  assert.match(html, /aria-current="page"[^>]*>Grid</);
});

test('renders the footer with attribution, open source note and repo link', () => {
  const html = renderHome(view());
  assert.ok(html.includes(ATTRIBUTION));
  assert.match(html, /open source \(MIT\)/i);
  assert.ok(html.includes(REPO_URL));
});

test('home shows the power card with summary, switch and both views', () => {
  const html = renderHome(view());
  assert.match(html, /<section id="power"[^>]*>\s*<h2[^>]*>Where your power comes from/);
  assert.match(html, /<p id="power-summary" class="visually-hidden">Right now coal makes 62% of NSW&#39;s power and solar \(big farms and rooftops\) 31%\./);
  assert.match(html, /<button type="button" aria-pressed="true"[^>]*>How it flows<\/button>/);
  assert.match(html, /<button type="button" aria-pressed="false"[^>]*>Where it’s made<\/button>/);
  assert.match(html, /<svg class="flow"/);
  assert.match(html, /<svg class="map"/);
  assert.match(html, /Bayswater, coal, 1,820 MW now, 69% of its maximum/);
  assert.match(html, /31° in Sydney, demand above normal/);
  assert.match(html, /Big batteries charging 210 MW/);
  assert.match(html, /Buying 620 MW from Queensland/);
  assert.match(html, /Selling 200 MW to Victoria/);
  assert.match(html, /<script src="\/public\/grid\.js\?v=[^"]+" defer><\/script>/);
  assert.doesNotMatch(html, /as of/);
});

test('home no longer shows the old mix bars', () => {
  const html = renderHome(view());
  assert.doesNotMatch(html, /class="mix"/);
  assert.doesNotMatch(html, /Where NSW's power is coming from now/);
});

test('card is omitted gracefully when picture is null', () => {
  const html = renderHome(view({ picture: null }));
  assert.match(html, /<section id="power"/);
  assert.match(html, /Live data is catching up — check back in a few minutes\./);
  assert.doesNotMatch(html, /<svg class="(flow|map)"/);
  assert.doesNotMatch(html, /aria-controls="power-/); // no power switch (the chart switch has its own)
});

test('stale picture shows "as of"', () => {
  const html = renderHome(view({ picture: { ...PIC, ts: localMs('2026-12-02', '14:00'), stale: true } }));
  assert.match(html, /<h2[^>]*>Where your power comes from <span class="as-of">as of 2:05 pm<\/span><\/h2>/);
});

test('"How we get this data" comes after "This year on the grid", before the footer', () => {
  const html = renderHome(view());
  const records = html.indexOf('This year on the grid'), journey = html.indexOf('How we get this data'), foot = html.indexOf('<footer');
  assert.ok(records > 0 && journey > records && foot > journey);
});

test('layout: wide pages get the wide container, others do not', () => {
  assert.match(layout('x', '<main id="main"></main>', { wide: true }), /<div class="page wide">/);
  assert.match(layout('x', '<main id="main"></main>'), /<div class="page">/);
});

test('hero: verdict, answer sentence, closed plan chip holding the form, and the now card', () => {
  const h = renderHome(view());
  assert.match(h, /<div class="page wide">/);
  assert.match(h, /<details class="plan-chip"><summary>Times for /);
  assert.doesNotMatch(h, /<details class="plan-chip" open/);
  assert.ok(h.indexOf('class="plan-chip"') < h.indexOf('<form class="picker"'));
  assert.ok(h.indexOf('<form class="picker"') < h.indexOf('</details>'));
  assert.match(h, /class="now-card"/);
  assert.doesNotMatch(h, /<p class="live">/);
});

test('plan chip says "your rates" when the reader typed rates', () => {
  assert.match(planChip(view({ custom: { rate: 30, fit: null } })), /Times for your rates, /);
  assert.match(planChip(view({ custom: { rate: null, fit: 5 } })), /Times for your rates, /);
  assert.doesNotMatch(planChip(view({ custom: { rate: null, fit: null } })), /your rates/);
});

test('adviceParts keeps the advice wording, split into a big lead and the rest', () => {
  const b = { start: T0 + 3_600_000, end: T0 + 3 * 3_600_000, costC: 7, gKwh: 200, typical: false };
  assert.deepEqual(adviceParts({ appliance, best: b, worst: null }), { lead: fmtTime(b.start), rest: 'Set the delay start' });
  assert.deepEqual(adviceParts({ appliance: { ...appliance, kind: 'charge' }, best: b, worst: null }), { lead: fmtTime(b.start), rest: `Plug in, done by ${fmtTime(b.end)}` });
  assert.equal(adviceParts({ appliance, best: null, worst: null }).rest, 'Doesn’t fit in the allowed hours.');
});
test('shared line when every best window has the same rounded numbers', () => {
  const w = (costC: number | null, gKwh: number) => ({ appliance, best: { start: T0, end: T0 + 1, costC, gKwh, typical: false }, worst: null });
  assert.equal(sharedLine([w(5.02, 0.4), w(4.98, 0)]), 'All at about 5.0c/kWh and 0 g CO₂ per kWh on your plan.');
  assert.equal(sharedLine([w(5, 0), w(6, 0)]), null);
  assert.equal(sharedLine([w(null, 10), w(null, 10)]), 'All at 10 g CO₂ per kWh on your plan.');
});
test('shared line ignores appliances without a window', () => {
  const w = { appliance, best: { start: T0, end: T0 + 1, costC: 5, gKwh: 0, typical: false }, worst: null };
  assert.match(sharedLine([w, w]) ?? '', /^All at about 5\.0c/);
  assert.match(sharedLine([w, w, { appliance, best: null, worst: null }]) ?? '', /^Each that fits is at about 5\.0c/);
});
test('cards: one per appliance; heating extras live on the heat card; no stand-alone heating section', () => {
  const heat = { ...appliance, id: 'heat', label: 'Heating', kind: 'climate' as const };
  const h = renderHome(view({ windows: [view().windows[0], { appliance: heat, best: view().windows[0].best, worst: null }] }));
  assert.equal((h.match(/<li class="card">/g) ?? []).length, 2);
  assert.match(h, /Reverse cycle moves about 3\.5 kWh/);
  assert.ok(h.indexOf('For the same 2 kW of warmth at today') < h.indexOf('Reverse cycle</dt>'));
  assert.doesNotMatch(h, /<section class="heating">/);
});
test('cards carry the avoid line and the detail when numbers differ', () => {
  const b = { start: T0 + 3_600_000, end: T0 + 7_200_000, costC: 7, gKwh: 200, typical: false };
  const w = { start: T0 + 10_800_000, end: T0 + 14_400_000, costC: 30, gKwh: 600, typical: false };
  const h = renderHome(view({ windows: [{ appliance, best: b, worst: w }, { appliance: { ...appliance, id: 'x', label: 'Wash' }, best: { ...b, costC: 9 }, worst: null }] }));
  assert.match(h, /class="avoid">Avoid /);
  assert.match(h, /class="detail">about 7\.0c\/kWh, 200 g CO₂\/kWh/);
  assert.doesNotMatch(h, /class="shared"/);
});

test('detail chart: all three charts in the markup with a three-button switch', () => {
  const h = renderHome(view());
  for (const id of ['chart-price', 'chart-renew', 'chart-co2']) assert.match(h, new RegExp(`id="${id}"`));
  assert.equal((h.match(/aria-controls="chart-/g) ?? []).length, 3);
});
test('detail chart: default tab follows the plan type', () => {
  assert.match(renderHome(view()), /aria-pressed="true" aria-controls="chart-price"/);
  assert.match(renderHome(view({ plan: readerPlan('green', 'evoenergy'), type: 'green' })), /aria-pressed="true" aria-controls="chart-renew"/);
});
test('detail chart: green plan has no price chart, no price button, two buttons', () => {
  const h = detailCharts(view({ plan: readerPlan('green', 'evoenergy'), type: 'green' }));
  assert.doesNotMatch(h, /chart-price/);
  assert.equal((h.match(/aria-controls="chart-/g) ?? []).length, 2);
  assert.match(h, /aria-pressed="true" aria-controls="chart-renew"/);
});
test('detail chart: shades the best window and starts at Now', () => {
  const h = detailCharts(view());
  assert.match(h, /class="best"/);
  assert.match(h, /Best for your plan: /);
  assert.match(h, />Now</);
});
test('lineChart: no shade without the option', () => {
  assert.doesNotMatch(lineChart([{ label: 'x', values: [1, 2], unit: 'u' }], ['a', 'b']), /class="best"/);
});

test('detail chart: shades only the first appliance window, the one the ribbon brackets', () => {
  const later = { appliance, best: { start: T0 + 3_600_000, end: T0 + 2 * 3_600_000, costC: 7, gKwh: 200, typical: false }, worst: null };
  assert.doesNotMatch(detailCharts(view({ windows: [{ appliance, best: null, worst: null }, later] })), /class="best"/);
});
test('lineChart shade: one slot has width, and a shade to the last slot reaches the right edge', () => {
  const s = [{ label: 'x', values: Array.from({ length: 48 }, (_, i) => i), unit: 'u' }];
  const l = Array.from({ length: 48 }, () => 'a');
  const w = (svg: string) => Number(/class="best" x="[\d.]+" y="\d+" width="([\d.]+)"/.exec(svg)?.[1]);
  assert.ok(w(lineChart(s, l, { shade: { from: 5, to: 6, label: 'b' } })) > 0);
  const end = lineChart(s, l, { shade: { from: 40, to: 48, label: 'b' } });
  const m = /class="best" x="([\d.]+)" y="\d+" width="([\d.]+)"/.exec(end)!;
  assert.equal(Math.round(Number(m[1]) + Number(m[2])), 952);
});
test('lineChart shade: a late shade anchors its label at the end', () => {
  const s = [{ label: 'x', values: Array.from({ length: 48 }, (_, i) => i), unit: 'u' }];
  const l = Array.from({ length: 48 }, () => 'a');
  assert.match(lineChart(s, l, { shade: { from: 40, to: 44, label: 'b' } }), /text-anchor="end"/);
  assert.doesNotMatch(lineChart(s, l, { shade: { from: 2, to: 6, label: 'b' } }), /text-anchor/);
});

const meView = (): MeView => ({
  home: view(),
  solarNowKw: 3.2,
  estimatedSolarKw: 2,
  today: { importKwh: 4, exportKwh: 6, costC: -120 },
  savings: { charges: 2, savedC: 300, savedKgCo2: 1.5, inGoodWindow: 2 },
  accuracy: [],
  battery: null,
  kwhToAdd: 20,
});

test('home order: hero, ribbon, cards, details, power, records, journey', () => {
  const h = renderHome(view());
  const at = (s: string) => h.indexOf(s);
  const order = ['class="hero"', 'class="day"', 'class="appliances"', 'id="details"', 'id="power"', 'id="records"', 'id="journey"'].map(at);
  assert.ok(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1])), String(order));
});

test('journey sits beside its limits', () => {
  const h = renderHome(view());
  assert.match(h, /<div class="split split-journey">[\s\S]*<ol class="steps">[\s\S]*<div class="limits-box">\s*<h3>What this can’t tell you<\/h3>\s*<ul class="limits">/);
});

test('me: hero with solar and today lines and the now card, cards, power; no chip, no heating section', () => {
  const h = renderMe(meView());
  assert.match(h, /<div class="page wide">/);
  assert.match(h, /class="hero"[\s\S]*Your panels are making/);
  assert.match(h, /Today so far/);
  assert.match(h, /class="now-card"/);
  assert.match(h, /<li class="card">/);
  assert.match(h, /id="power"/);
  assert.doesNotMatch(h, /plan-chip|<section class="heating">|id="details"|id="journey"/);
  const at = (s: string) => h.indexOf(s);
  const order = ['class="hero"', 'class="day"', 'class="charge"', 'class="appliances"', 'What charging well has saved', 'id="power"'].map(at);
  assert.ok(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1])), String(order));
});

const NO_STYLE = /\sstyle=/;
test('home keeps every piece of information', () => {
  const heat = { ...appliance, id: 'heat', label: 'Heating', kind: 'climate' as const };
  const h = renderHome(view({ windows: [view().windows[0], { appliance: heat, best: view().windows[0].best, worst: null }] }));
  for (const s of [
    'id="main"', ATTRIBUTION, 'updated', 'class="verdict', '% renewable', 'g/kWh', 'c/kWh', // verdict and live numbers
    'class="day"', 'Next 24 hours for your plan', // ribbon and caption
    'Dishwasher', 'Set the delay start', 'An hour of the same 2 kW', // advice
    '<form class="picker"', 'name="plan"', 'name="dist"', 'name="rate"', 'name="fit"', // plan form
    'id="power-summary"', 'id="power-flow"', 'id="power-map"', 'class="chips"', '1 MW (megawatt)', // power
    'Cost for your plan', 'Renewable share', 'Emissions', // the three series
    'id="records"', 'href="/patterns"', 'id="journey"', 'What this can’t tell you', REPO_URL,
  ]) assert.ok(h.includes(s), `missing: ${s}`);
  assert.doesNotMatch(h, NO_STYLE);
});
test('me keeps every piece of information', () => {
  const h = renderMe(meView());
  for (const s of ['id="main"', 'class="verdict', 'action="/me/charge"', 'I charged the BYD now', 'What charging well has saved', 'Was the advice right?', 'What a home battery would save', 'id="power"']) assert.ok(h.includes(s), `missing: ${s}`);
  assert.doesNotMatch(h, NO_STYLE);
});

const TYPICAL = 'Usually cleanest 11 am to 2 pm and dirtiest 10 pm to 5 am on weekdays (last 90 days).';

test('the usual hours sit in the hero after the answer and before the plan chip', () => {
  const h = renderHome(view({ typical: TYPICAL }));
  assert.ok(h.includes(`<p class="typical">${TYPICAL} <a href="/patterns">See the patterns</a></p>`));
  const at = (s: string) => h.indexOf(s);
  assert.ok(at('class="typical"') > at('class="answer"') && at('class="typical"') < at('class="plan-chip"'));
});

test('no usual-hours line when there is none', () => {
  assert.doesNotMatch(renderHome(view({ typical: null })), /class="typical"/);
});

test('/me keeps its hero without the usual-hours line', () => {
  assert.doesNotMatch(renderMe({ ...meView(), home: view({ typical: TYPICAL }) }), /class="typical"/);
});
