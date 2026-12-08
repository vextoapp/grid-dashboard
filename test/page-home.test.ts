import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, planChip, type HomeView } from '../src/web/page-home.ts';
import { ATTRIBUTION, REPO_URL, layout } from '../src/web/html.ts';
import { lineChart } from '../src/web/chart.ts';
import { readerPlan } from '../src/engine/defaults.ts';
import type { Slot } from '../src/engine/types.ts';
import type { Picture } from '../src/engine/picture.ts';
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

test('renders the verdict, windows and attribution', () => {
  const html = renderHome(view());
  assert.match(html, /Good time to run things/);
  assert.match(html, /Set the delay start for 2:00 pm/);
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
  assert.match(html, /<p id="power-summary">Right now coal makes 62% of NSW&#39;s power and solar \(big farms and rooftops\) 31%\./);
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
  assert.doesNotMatch(html, /aria-pressed/);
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
