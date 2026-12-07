import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, type HomeView } from '../src/web/page-home.ts';
import { ATTRIBUTION, REPO_URL } from '../src/web/html.ts';
import { lineChart } from '../src/web/chart.ts';
import { readerPlan } from '../src/engine/defaults.ts';
import type { Slot } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const T0 = localMs('2026-12-02', '13:00');
const slots: Slot[] = Array.from({ length: 48 }, (_, i) => ({
  start: T0 + i * 1_800_000, end: T0 + (i + 1) * 1_800_000, price: 80, renewShare: 0.4, gKwh: 500, solarKw: 2, typical: false,
}));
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
