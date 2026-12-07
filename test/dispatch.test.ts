import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scanMms } from '../src/mms.ts';
import { INTERCONNECTORS, WANT_DISPATCHIS, WANT_SCADA, parseInterconnectors, parseCurtailment, intoNsw, unknownNswLinks, parseScada, isKnownLink } from '../src/sources/dispatch.ts';

const dispatchIs = readFileSync(new URL('./fixtures/dispatchis-sample.csv', import.meta.url));
const scada = readFileSync(new URL('./fixtures/scada-sample.csv', import.meta.url));
const END = Date.UTC(2026, 11, 7, 3, 40); // 13:40 NEM time (UTC+10) is the interval end

test('parseInterconnectors reads metered flow, keeping only links that touch NSW', () => {
  const rows = parseInterconnectors(scanMms(dispatchIs, WANT_DISPATCHIS));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(byId).sort(), ['N-Q-MNSP1', 'NSW1-QLD1', 'NSW1-SA1', 'VIC1-NSW1']);
  assert.equal(byId['NSW1-QLD1'].ts, END);
  assert.equal(byId['NSW1-QLD1'].mw, -765.19531);
  assert.equal(byId['VIC1-NSW1'].mw, 102.64491);
});

test('the real NSW to South Australia link is known', () => {
  assert.deepEqual(INTERCONNECTORS['NSW1-SA1'], { neighbour: 'South Australia', nswIsFrom: true });
});

test('intoNsw flips NSW1-QLD1 so exports are negative', () => {
  const ts = END;
  const out = intoNsw([
    { ts, id: 'NSW1-QLD1', mw: 500 },
    { ts, id: 'N-Q-MNSP1', mw: 20 },
    { ts, id: 'VIC1-NSW1', mw: 300 },
    { ts, id: 'NSW1-SA1', mw: 100 },
  ]);
  const by = Object.fromEntries(out.map((o) => [o.neighbour, o.mw]));
  assert.equal(by['Queensland'], -520);
  assert.equal(by['Victoria'], 300);
  assert.equal(by['South Australia'], -100);
});

test('unknown interconnector with NSW in its id is kept out and reported', () => {
  const rows = [{ ts: END, id: 'NSW1-WA1', mw: 50 }, { ts: END, id: 'VIC1-NSW1', mw: 10 }];
  assert.deepEqual(intoNsw(rows), [{ neighbour: 'Victoria', mw: 10 }]);
  assert.deepEqual(unknownNswLinks(rows), ['NSW1-WA1']);
  assert.deepEqual(unknownNswLinks([{ ts: END, id: 'VIC1-NSW1', mw: 10 }]), []);
});

test('parseCurtailment is switched-off solar and wind, keyed at the interval start', () => {
  const c = parseCurtailment(scanMms(dispatchIs, WANT_DISPATCHIS));
  assert.ok(c);
  assert.equal(c.ts, END - 300_000);
  assert.ok(Math.abs(c.solarMw - (3435.41246 - 2325.28039)) < 1e-6);
  assert.equal(c.windMw, 0); // wind fully dispatched: never negative
});

test('parseCurtailment is undefined when AEMO leaves the fields empty', () => {
  const csv = dispatchIs.toString('latin1').replace(/3435\.41246/g, '');
  assert.equal(parseCurtailment(scanMms(Buffer.from(csv, 'latin1'), WANT_DISPATCHIS)), undefined);
});

test('parseScada reads unit output', () => {
  const rows = parseScada(scanMms(scada, WANT_SCADA));
  assert.equal(rows.length, 13);
  assert.deepEqual(rows.find((r) => r.duid === 'BW02'), { ts: END, duid: 'BW02', mw: 684.88593 });
});

test('interconnector ids that match Object.prototype keys are not known links', () => {
  const rows = [{ ts: END, id: 'constructor', mw: 50 }, { ts: END, id: 'VIC1-NSW1', mw: 10 }];
  assert.deepEqual(intoNsw(rows), [{ neighbour: 'Victoria', mw: 10 }]);
  assert.deepEqual(unknownNswLinks(rows), ['constructor']);
  assert.equal(WANT_DISPATCHIS['DISPATCH,INTERCONNECTORRES']({ INTERVENTION: '0', INTERCONNECTORID: 'constructor' }), false);
  assert.equal(isKnownLink('constructor'), false);
  assert.equal(isKnownLink('NSW1-QLD1'), true);
});
