import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, getMeta, setMeta } from '../src/db.ts';

const TABLES = ['charges', 'emails', 'facilities', 'flows_5m', 'forecast_30m', 'grid_5m', 'home_5m', 'meta', 'recommendations', 'rooftop_30m', 'unit_now', 'weather_1h'];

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

test('openDb adds the new columns to an existing database', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { DatabaseSync } = await import('node:sqlite');
  const path = join(mkdtempSync(join(tmpdir(), 'grid-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec('CREATE TABLE grid_5m (ts INTEGER PRIMARY KEY, price REAL, demand REAL, mix TEXT, emissions_t REAL) STRICT');
  old.exec("INSERT INTO grid_5m VALUES (1, 5, 6, '{}', 7)");
  old.close();
  const db = openDb(path);
  const cols = (db.prepare('PRAGMA table_info(grid_5m)').all() as { name: string }[]).map((c) => c.name);
  for (const c of ['rooftop_mw', 'curtail_solar', 'curtail_wind']) assert.ok(cols.includes(c), c);
  assert.equal((db.prepare('SELECT price, rooftop_mw FROM grid_5m').get() as { price: number; rooftop_mw: null }).rooftop_mw, null);
  openDb(path).close(); // second open must not fail on duplicate columns
});
