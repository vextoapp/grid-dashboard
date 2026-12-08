import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerSentence } from '../src/web/answer.ts';
import type { HomeView } from '../src/web/page-home.ts';
import { readerPlan } from '../src/engine/defaults.ts';
import { localMs, fmtTime } from '../src/time.ts';

const T0 = localMs('2026-12-02', '13:00');
const H = 1_800_000;
const appliance = { id: 'dishwasher', label: 'Dishwasher', kw: 1.8, hours: 2, earliest: '00:00', latest: '24:00', kind: 'delay' as const };
const mk = (g: number[], typical: number[] = []) => g.map((gKwh, i) => ({ start: T0 + i * H, end: T0 + (i + 1) * H, price: 80, renewShare: 0.4, gKwh, solarKw: 0, typical: typical.includes(i) }));
const baseView = {
  live: { ts: T0, price: 80, renewShare: 0.42, gKwh: 480, mix: { coal: 5000, solar: 2500, wind: 600 } },
  lastTs: T0,
  verdict: 'good',
  windows: [{ appliance, best: { start: T0 + 3_600_000, end: T0 + 3 * 3_600_000, costC: 7, gKwh: 200, typical: false }, worst: null }],
  slots: mk([500]),
  distributor: 'evoenergy',
  generatedAt: T0,
  picture: null,
  records: { greenest: { ts: T0, share: 0.87 }, vsLastYear: null, greenestDayThisMonth: { day: 4, share: 0.8 }, negativeHours: 212, greenestHour: 13 },
  stations: [],
  fresh: { grid: T0, dispatch: T0, aemo: T0, weather: T0, facilities: T0 },
};
const v = (over: Partial<HomeView>) => ({ ...baseView, plan: readerPlan('flat', 'evoenergy'), type: 'flat', ...over }) as HomeView;

test('good now: cleanest until the run ends, then dirtier until the next run', () => {
  const s = mk([100, 100, 500, 500, 100, 500]);
  assert.equal(answerSentence(v({ verdict: 'good', slots: s })), `Cleanest until ${fmtTime(s[1].end)}. Then dirtier until about ${fmtTime(s[4].start)}.`);
});
test('good now with no later good run: first sentence only', () => {
  const s = mk([100, 500, 500]);
  assert.equal(answerSentence(v({ verdict: 'good', slots: s })), `Cleanest until ${fmtTime(s[0].end)}.`);
});
test('good run to the end of the slots: no sentence', () => {
  const s = mk([500, 100, 100]);
  const windows = [{ appliance, best: { start: s[1].start, end: s[2].end, costC: 5, gKwh: 100, typical: false }, worst: null }];
  assert.equal(answerSentence(v({ verdict: 'okay', slots: s, windows })), '');
});
test('good verdict but slot 0 is not in the good third: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'good', slots: mk([300, 100, 500]) })), '');
});
test('okay: names the end of the stretch that contains the best start', () => {
  const s = mk([500, 100, 100, 500]);
  const windows = [{ appliance, best: { start: s[1].start, end: s[2].end, costC: 5, gKwh: 100, typical: false }, worst: null }];
  assert.equal(answerSentence(v({ verdict: 'okay', slots: s, windows })), `That stretch runs to ${fmtTime(s[2].end)}, then gets dirtier again.`);
});
test('poor with no best window: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'poor', slots: mk([500, 100, 500]), windows: [{ appliance, best: null, worst: null }] })), '');
});
test('cost-ranked plans say cheapest and dearer', () => {
  const s = mk([300, 300, 300, 300]).map((x, i) => ({ ...x, price: [10, 10, 300, 10][i] }));
  assert.match(answerSentence(v({ verdict: 'good', slots: s, plan: readerPlan('wholesale', 'evoenergy'), type: 'wholesale' })), /^Cheapest until .*Then dearer until about /);
});
test('cost-ranked plan with an unpriced slot: no sentence (c/kWh and g/kWh must not mix)', () => {
  const s = mk([300, 300, 300, 300]).map((x, i) => ({ ...x, price: [10, 10, 300, null][i] }));
  assert.equal(answerSentence(v({ verdict: 'good', slots: s, plan: readerPlan('wholesale', 'evoenergy'), type: 'wholesale' })), '');
});
test('typical times say so', () => {
  const s = mk([100, 100, 500, 100], [1, 3]);
  assert.equal(answerSentence(v({ verdict: 'good', slots: s })), `Cleanest until ${fmtTime(s[1].end)} (typical pattern). Then dirtier until about ${fmtTime(s[3].start)} (typical pattern).`);
});
test('flat range: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'good', slots: mk([200, 200, 200]) })), '');
});
test('no slots or unknown verdict: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'unknown', slots: [] })), '');
});
