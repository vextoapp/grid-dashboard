import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, getMeta, setMeta } from '../src/db.ts';

const TABLES = ['charges', 'emails', 'forecast_30m', 'grid_5m', 'home_5m', 'meta', 'recommendations', 'rooftop_30m', 'weather_1h'];

test('openDb creates every table', () => {
  const db = openDb(':memory:');
  const names = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  assert.deepEqual(names, TABLES);
});

test('meta round-trips and missing keys are null', () => {
  const db = openDb(':memory:');
  assert.equal(getMeta(db, 'x'), null);
  setMeta(db, 'x', '1');
  setMeta(db, 'x', '2');
  assert.equal(getMeta(db, 'x'), '2');
});

test('schema creation is idempotent', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const path = join(mkdtempSync(join(tmpdir(), 'grid-')), 'g.db');
  openDb(path).close();
  const db = openDb(path);
  setMeta(db, 'ok', 'yes');
  assert.equal(getMeta(db, 'ok'), 'yes');
});
