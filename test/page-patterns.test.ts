import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patternSentences, renderPatterns } from '../src/web/page-patterns.ts';
import { ATTRIBUTION } from '../src/web/html.ts';
import type { Summary } from '../src/web/pattern-summary.ts';

const asOf = Date.UTC(2026, 11, 8, 15); // 2 am on 9 December in Sydney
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
  const h = patternSentences(summary, 90, asOf).replaceAll('\u00A0', ' ');
  assert.match(h, /<h2>When the grid is usually cleanest and cheapest<\/h2>/);
  assert.match(h, /weekdays[^<]*11 am to 2 pm[^<]*212 g CO₂\/kWh[^<]*10 pm to 5 am[^<]*906 g CO₂\/kWh/);
  assert.match(h, /weekends[^<]*10 am to 3 pm[^<]*180 g CO₂\/kWh[^<]*7 pm to 11 pm[^<]*800 g CO₂\/kWh/);
  assert.match(h, /cheapest[^<]*11 am to 3 pm[^<]*about 3 c\/kWh/);
  assert.match(h, /Dishwasher, washing machine, dryer and EV charging: [^<]*usually between 11 am and 2 pm\./);
  assert.match(h, /<a href="\/">/);
  assert.ok(h.includes(`Averaged over the last 90 days, as of 9 December 2026. ${ATTRIBUTION}`));
});

test('patternSentences leaves out sentences for missing runs and never prints null', () => {
  const h = patternSentences({ weekday: { cleanest: null, dirtiest: null, cheapest: null }, weekend: { cleanest: null, dirtiest: summary.weekend.dirtiest, cheapest: null } }, 90, asOf).replaceAll('\u00A0', ' ');
  assert.doesNotMatch(h, /null|undefined|NaN/);
  assert.doesNotMatch(h, /Dishwasher/);
  assert.match(h, /7 pm to 11 pm/);
});

const withCheap = (value: number) => patternSentences({ ...summary, weekday: { ...summary.weekday, cheapest: { from: 11, to: 15, value } }, weekend: { ...summary.weekend, cheapest: null } }, 90, asOf);
test('a negative average price reads as below zero, with no minus sign', () => {
  const h = withCheap(-35);
  assert.match(h, /\(below zero\)/);
  assert.doesNotMatch(h, /\(\(|\)\)|\([^)]*\([^)]*\)/);
  assert.equal(h.split('Wholesale prices often go negative at these times.').length - 1, 1);
  assert.ok(h.indexOf('Wholesale prices often go negative') > h.indexOf('usually cheapest'));
  assert.doesNotMatch(h, /-\d/);
});
test('a near-zero average price reads as close to zero', () => {
  const h = withCheap(3);
  assert.match(h, /close to zero/);
  assert.doesNotMatch(h, /about 0 c\/kWh/);
});
test('numbers stay with their units and clock times', () => {
  const h = patternSentences(summary, 90, asOf);
  assert.ok(h.includes('212\u00A0g\u00A0CO₂/kWh'));
  assert.ok(h.includes('about\u00A03\u00A0c/kWh') || h.includes('3\u00A0c/kWh'));
  assert.ok(h.includes('11\u00A0am to 3\u00A0pm'));
  assert.doesNotMatch(h, /\d (am|pm|g CO₂|c\/kWh)/);
});
test('a slightly negative average that rounds to zero does not claim prices go negative', () => {
  const h = withCheap(-3);
  assert.match(h, /close to zero/);
  assert.doesNotMatch(h, /often go negative/);
});
test('/patterns publishes no Dataset when there is no history', () => {
  assert.doesNotMatch(renderPatterns([], 90, asOf), /application\/ld\+json/);
});
test('/patterns with history publishes a Dataset with the licence and coverage', () => {
  const h = renderPatterns([{ weekday: 1, hour: 12, gKwh: 300, price: 40, n: 5 }], 90, Date.UTC(2026, 11, 2, 2));
  const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);
  assert.equal(ld['@type'], 'Dataset');
  assert.equal(ld.license, 'https://creativecommons.org/licenses/by-nc/4.0/');
  assert.equal(ld.temporalCoverage, '2026-09-03/2026-12-02');
});
