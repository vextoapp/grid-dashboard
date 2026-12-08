import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patternSentences } from '../src/web/page-patterns.ts';
import { ATTRIBUTION } from '../src/web/html.ts';
import type { Summary } from '../src/web/pattern-summary.ts';

const asOf = Date.UTC(2026, 11, 8, 2);
const summary: Summary = {
  weekday: {
    cleanest: { from: 11, to: 14, value: 212.4 },
    dirtiest: { from: 22, to: 5, value: 905.6 },
    cheapest: { from: 11, to: 15, value: 34.4 },
  },
  weekend: {
    cleanest: { from: 10, to: 15, value: 180 },
    dirtiest: { from: 19, to: 23, value: 800 },
    cheapest: { from: 10, to: 15, value: 20 },
  },
};

test('patternSentences writes the usual hours in plain sentences', () => {
  const h = patternSentences(summary, 90, asOf);
  assert.match(h, /<h2>When the grid is usually cleanest and cheapest<\/h2>/);
  assert.match(h, /weekdays[^<]*11 am to 2 pm[^<]*212 g CO₂\/kWh[^<]*10 pm to 5 am[^<]*906 g CO₂\/kWh/);
  assert.match(h, /weekends[^<]*10 am to 3 pm[^<]*180 g CO₂\/kWh[^<]*7 pm to 11 pm[^<]*800 g CO₂\/kWh/);
  assert.match(h, /cheapest[^<]*11 am to 3 pm[^<]*3 c\/kWh/);
  assert.match(h, /Dishwasher, washing machine, dryer and EV charging: [^<]*11 am to 2 pm/);
  assert.match(h, /<a href="\/">/);
  assert.ok(h.includes(`Averaged over the last 90 days, as of 8 December 2026. ${ATTRIBUTION}`));
});

test('patternSentences leaves out sentences for missing runs and never prints null', () => {
  const h = patternSentences({ weekday: { cleanest: null, dirtiest: null, cheapest: null }, weekend: { cleanest: null, dirtiest: summary.weekend.dirtiest, cheapest: null } }, 90, asOf);
  assert.doesNotMatch(h, /null|undefined|NaN/);
  assert.doesNotMatch(h, /Dishwasher/);
  assert.match(h, /7 pm to 11 pm/);
});
