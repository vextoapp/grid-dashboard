import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDaily, renderWeekly } from '../src/render-email.ts';
import { localMs } from '../src/time.ts';

const start = localMs('2026-12-03', '09:30');
const windows = [
  { appliance: { id: 'byd', label: 'BYD charging', kw: 2.3, hours: 3.5, earliest: '00:00', latest: '24:00', kind: 'charge' as const }, best: { start, end: start + 3.5 * 3_600_000, costC: 7, gKwh: 129, typical: false }, worst: null },
  { appliance: { id: 'dishwasher', label: 'Dish<washer>', kw: 1.8, hours: 2, earliest: '00:00', latest: '24:00', kind: 'delay' as const }, best: null, worst: null },
];

test('daily email: subject leads with the BYD window, every appliance listed, HTML escaped', () => {
  const e = renderDaily(windows, '2026-12-03');
  assert.equal(e.subject, 'Tomorrow: charge the BYD 9:30 am–1:00 pm');
  assert.match(e.text, /BYD charging/);
  assert.match(e.text, /Dish<washer>/);
  assert.match(e.html, /Dish&lt;washer&gt;/);
  assert.match(e.html, /grid\.vexto\.app/);
});

test('weekly email summarises savings, accuracy and the greenest hour', () => {
  const e = renderWeekly({
    weekEnding: '2026-12-06',
    greenest: { weekday: 3, hour: 13, gKwh: 120, price: 10, n: 12 },
    cheapest: { weekday: 0, hour: 12, gKwh: 130, price: -5, n: 12 },
    savings: { charges: 4, savedC: 350, savedKgCo2: 6.2, inGoodWindow: 3 },
    accuracy: [{ appliance: 'byd', avgGapC: 0.4, avgGapG: 12, n: 6 }],
  });
  assert.match(e.subject, /week/i);
  assert.match(e.text, /Wednesday at 1 pm/);
  assert.match(e.text, /3 of 4 charges/);
  assert.match(e.text, /\$3\.50/);
});
