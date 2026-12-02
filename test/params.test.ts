import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPlanParams } from '../src/web/params.ts';

const read = (q: string) => readPlanParams(new URL(`https://grid.wattsweekly.com/${q}`));

test('defaults: flat + solar on Evoenergy', () => {
  const p = read('');
  assert.equal(p.type, 'flat-solar');
  assert.equal(p.distributor, 'evoenergy');
});

test('unknown values fall back; numbers are clamped to 0..200', () => {
  const p = read('?plan=evil&dist=<script>&rate=1e9&fit=-4');
  assert.equal(p.type, 'flat-solar');
  assert.equal(p.distributor, 'evoenergy');
  assert.equal(p.plan.flatC, 200);
  assert.equal(p.plan.fitC, 0);
});

test('a valid choice is kept and rate overrides the flat rate', () => {
  const p = read('?plan=tou&dist=ausgrid&rate=29.5');
  assert.equal(p.type, 'tou');
  assert.equal(p.distributor, 'ausgrid');
  assert.equal(p.plan.flatC, 29.5);
  assert.equal(p.plan.tou!.peakC, 60);
});

test('custom reports only the values the reader set', () => {
  assert.deepEqual(read('?rate=28').custom, { rate: 28, fit: null });
  assert.deepEqual(read('?rate=&fit=').custom, { rate: null, fit: null });
});
