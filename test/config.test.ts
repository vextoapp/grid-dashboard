import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadMe } from '../src/engine/config.ts';

const write = (obj: unknown) => {
  const p = join(mkdtempSync(join(tmpdir(), 'me-')), 'me.json');
  writeFileSync(p, JSON.stringify(obj));
  return p;
};
const base = { plan: { type: 'flat-solar', flatC: 31.5, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5 }, byd: { kwhToAdd: 8, chargerKw: 2.3, away: [] } };

test('loadMe: missing file is null; plan is marked home', () => {
  assert.equal(loadMe('/nonexistent/me.json'), null);
  assert.equal(loadMe(write(base))!.plan.home, true);
});

test('loadMe rejects non-positive power or charger values', () => {
  assert.throws(() => loadMe(write({ ...base, appliances: { dishwasher: { kw: 0 } } })), /kw/);
  assert.throws(() => loadMe(write({ ...base, byd: { ...base.byd, chargerKw: 0 } })), /chargerKw/);
});

test('loadMeSafe returns null and logs instead of throwing on a broken file', async () => {
  const { loadMeSafe } = await import('../src/engine/config.ts');
  const logs: string[] = [];
  const p = join(mkdtempSync(join(tmpdir(), 'me-')), 'me.json');
  writeFileSync(p, '{ "plan": ,}');
  assert.equal(loadMeSafe(p, (m) => logs.push(m)), null);
  assert.equal(logs.length, 1);
});
