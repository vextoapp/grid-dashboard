import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// All timestamps are Unix epoch ms. *_end / slot_end columns are period-ending times.
export function openDb(path = process.env.GRID_DB ?? 'data/grid.db'): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    -- NSW1 actuals. mix is JSON {fueltech_group: MW}; emissions_t is tonnes over the interval.
    -- rooftop_mw is included in mix.solar; curtail_* is solar/wind switched off (MW).
    CREATE TABLE IF NOT EXISTS grid_5m (
      ts          INTEGER PRIMARY KEY,
      price       REAL,
      demand      REAL,
      mix         TEXT,
      emissions_t REAL,
      rooftop_mw    REAL,
      curtail_solar REAL,
      curtail_wind  REAL
    ) STRICT;

    -- Latest AEMO pre-dispatch forecast per half-hour (period ending).
    CREATE TABLE IF NOT EXISTS forecast_30m (
      slot_end INTEGER PRIMARY KEY,
      price    REAL,
      demand   REAL,
      solar_mw REAL,
      wind_mw  REAL,
      run      INTEGER
    ) STRICT;

    CREATE TABLE IF NOT EXISTS rooftop_30m (
      slot_end INTEGER PRIMARY KEY,
      mw       REAL
    ) STRICT;

    -- Open-Meteo global tilted irradiance, W/m² mean over the hour ending at ts.
    CREATE TABLE IF NOT EXISTS weather_1h (
      ts  INTEGER PRIMARY KEY,
      gti REAL,
      temp_cbr REAL,
      temp_syd REAL
    ) STRICT;

    -- SolaX readings: power in W, energy in kWh (totals are lifetime counters).
    CREATE TABLE IF NOT EXISTS home_5m (
      ts            INTEGER PRIMARY KEY,
      pv_w          REAL,
      feedin_w      REAL,
      yield_today   REAL,
      feedin_total  REAL,
      consume_total REAL
    ) STRICT;

    -- AEMO metered flow on each interconnector, per 5 minutes (ts = interval end). Positive runs from the first region in the id to the second.
    CREATE TABLE IF NOT EXISTS flows_5m (
      ts INTEGER NOT NULL,
      id TEXT NOT NULL,
      mw REAL NOT NULL,
      PRIMARY KEY (ts, id)
    ) STRICT;

    -- Latest output of every power station unit (DUID), replaced on each run. ts = interval end.
    CREATE TABLE IF NOT EXISTS unit_now (
      duid TEXT PRIMARY KEY,
      ts   INTEGER NOT NULL,
      mw   REAL NOT NULL
    ) STRICT;

    -- NSW power stations from Open Electricity, replaced once a day. duids is a JSON array of unit codes.
    CREATE TABLE IF NOT EXISTS facilities (
      code        TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      fuel        TEXT NOT NULL,
      lat         REAL NOT NULL,
      lng         REAL NOT NULL,
      capacity_mw REAL NOT NULL,
      duids       TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS recommendations (
      day       TEXT NOT NULL,
      appliance TEXT NOT NULL,
      plan      TEXT NOT NULL,
      start     INTEGER NOT NULL,
      end       INTEGER NOT NULL,
      cost_c    REAL,
      g_kwh     REAL,
      PRIMARY KEY (day, appliance, plan)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS charges (
      ts  INTEGER PRIMARY KEY,
      kwh REAL NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS emails (
      key     TEXT PRIMARY KEY,
      sent_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;
  `);
  // Columns added after the first release: older databases get them here.
  const addColumns = (table: string, cols: string[]) => {
    const have = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    for (const col of cols) if (!have.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} REAL`);
  };
  addColumns('grid_5m', ['rooftop_mw', 'curtail_solar', 'curtail_wind']);
  addColumns('weather_1h', ['temp_cbr', 'temp_syd']);
  return db;
}

export function getMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
