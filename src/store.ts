// Writes collected rows and tracks when each source last ran (meta key `last:<source>`, set before each try)
// and last succeeded (`ok:<source>`, shown as the freshness dots in "How we get this data").
import type { DatabaseSync } from 'node:sqlite';
import { getMeta, setMeta } from './db.ts';
import type { GridRow, Facility } from './sources/openelectricity.ts';
import type { ForecastRow } from './sources/aemo.ts';
import type { Flow, UnitOutput } from './sources/dispatch.ts';
import type { HomeRow } from './sources/solax.ts';

// The timer fires every 5 minutes, a few seconds late at times; the slack keeps a 10-minute source on its slot.
const SLACK = 30_000;

export function due(db: DatabaseSync, source: string, everyMs: number, now: number): boolean {
  const last = Number(getMeta(db, `last:${source}`) ?? 0);
  return now - last >= everyMs - SLACK;
}

export function markRun(db: DatabaseSync, source: string, now: number): void {
  setMeta(db, `last:${source}`, String(now));
}

export function markOk(db: DatabaseSync, source: string, now: number): void {
  setMeta(db, `ok:${source}`, String(now));
}

export function lastOk(db: DatabaseSync, source: string): number | null {
  const v = getMeta(db, `ok:${source}`);
  return v === null ? null : Number(v);
}

export function newestGridTs(db: DatabaseSync): number | null {
  return (db.prepare('SELECT max(ts) AS ts FROM grid_5m WHERE mix IS NOT NULL').get() as { ts: number | null }).ts;
}

function inTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Rooftop and switched-off figures come from different sources at different times, so a null never overwrites a stored value.
export function upsertGrid(db: DatabaseSync, rows: GridRow[]): void {
  const st = db.prepare(`INSERT INTO grid_5m (ts, price, demand, mix, emissions_t, rooftop_mw, curtail_solar, curtail_wind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ts) DO UPDATE SET price = excluded.price, demand = excluded.demand, mix = excluded.mix, emissions_t = excluded.emissions_t,
      rooftop_mw = COALESCE(excluded.rooftop_mw, grid_5m.rooftop_mw),
      curtail_solar = COALESCE(excluded.curtail_solar, grid_5m.curtail_solar),
      curtail_wind = COALESCE(excluded.curtail_wind, grid_5m.curtail_wind)`);
  inTransaction(db, () => rows.forEach((r) => st.run(r.ts, r.price, r.demand, JSON.stringify(r.mix), r.emissionsT, r.rooftopMw, r.curtailSolarMw, r.curtailWindMw)));
}

// Only the switched-off columns: the row may not have its Open Electricity mix yet (its mix stays null until it arrives).
export function upsertCurtailment(db: DatabaseSync, c: { ts: number; solarMw: number; windMw: number }): void {
  db.prepare(`INSERT INTO grid_5m (ts, curtail_solar, curtail_wind) VALUES (?, ?, ?)
    ON CONFLICT(ts) DO UPDATE SET curtail_solar = excluded.curtail_solar, curtail_wind = excluded.curtail_wind`).run(c.ts, c.solarMw, c.windMw);
}

const FLOW_KEEP_MS = 2 * 24 * 60 * 60_000;

export function insertFlows(db: DatabaseSync, rows: Flow[], now: number): void {
  const st = db.prepare('INSERT INTO flows_5m (ts, id, mw) VALUES (?, ?, ?) ON CONFLICT(ts, id) DO UPDATE SET mw = excluded.mw');
  inTransaction(db, () => {
    rows.forEach((r) => st.run(r.ts, r.id, r.mw));
    db.prepare('DELETE FROM flows_5m WHERE ts < ?').run(now - FLOW_KEEP_MS);
  });
}

// An empty report leaves the previous reading in place rather than blanking the map.
export function replaceUnits(db: DatabaseSync, rows: UnitOutput[]): void {
  if (!rows.length) return;
  const st = db.prepare('INSERT INTO unit_now (duid, ts, mw) VALUES (?, ?, ?)');
  inTransaction(db, () => {
    db.exec('DELETE FROM unit_now');
    rows.forEach((r) => st.run(r.duid, r.ts, r.mw));
  });
}

// A row without a location or capacity, or with a code already seen, is skipped rather than failing the whole
// replace (which would leave the map empty for a day). A list with no usable rows keeps yesterday's stations.
// Returns how many stations were written and the codes skipped, for the collector's log.
export function replaceFacilities(db: DatabaseSync, rows: Facility[]): { written: number; skipped: string[] } {
  const seen = new Set<string>();
  const good: Facility[] = [];
  const skipped: string[] = [];
  for (const r of rows) {
    const ok = typeof r.code === 'string' && r.code !== '' && typeof r.name === 'string' && typeof r.fuel === 'string'
      && [r.lat, r.lng, r.capacityMw].every(Number.isFinite) && Array.isArray(r.duids) && !seen.has(r.code);
    if (ok) { seen.add(r.code); good.push(r); } else skipped.push(String(r.code));
  }
  if (good.length) {
    const st = db.prepare('INSERT INTO facilities (code, name, fuel, lat, lng, capacity_mw, duids) VALUES (?, ?, ?, ?, ?, ?, ?)');
    inTransaction(db, () => {
      db.exec('DELETE FROM facilities');
      good.forEach((r) => st.run(r.code, r.name, r.fuel, r.lat, r.lng, r.capacityMw, JSON.stringify(r.duids)));
    });
  }
  return { written: good.length, skipped };
}

export function upsertForecast(db: DatabaseSync, rows: ForecastRow[], run: number): void {
  const st = db.prepare(`INSERT INTO forecast_30m (slot_end, price, demand, solar_mw, wind_mw, run) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(slot_end) DO UPDATE SET price = excluded.price, demand = excluded.demand, solar_mw = excluded.solar_mw, wind_mw = excluded.wind_mw, run = excluded.run`);
  inTransaction(db, () => rows.forEach((r) => st.run(r.slotEnd, r.price, r.demand, r.solarMw, r.windMw, run)));
}

export function upsertRooftop(db: DatabaseSync, rows: { slotEnd: number; mw: number }[]): void {
  const st = db.prepare('INSERT INTO rooftop_30m (slot_end, mw) VALUES (?, ?) ON CONFLICT(slot_end) DO UPDATE SET mw = excluded.mw');
  inTransaction(db, () => rows.forEach((r) => st.run(r.slotEnd, r.mw)));
}

export function upsertWeather(db: DatabaseSync, rows: { ts: number; gti: number; tempCbr: number | null; tempSyd: number | null }[]): void {
  const st = db.prepare(`INSERT INTO weather_1h (ts, gti, temp_cbr, temp_syd) VALUES (?, ?, ?, ?)
    ON CONFLICT(ts) DO UPDATE SET gti = excluded.gti, temp_cbr = COALESCE(excluded.temp_cbr, weather_1h.temp_cbr), temp_syd = COALESCE(excluded.temp_syd, weather_1h.temp_syd)`);
  inTransaction(db, () => rows.forEach((r) => st.run(r.ts, r.gti, r.tempCbr, r.tempSyd)));
}

export function insertHome(db: DatabaseSync, r: HomeRow): void {
  db.prepare(`INSERT INTO home_5m (ts, pv_w, feedin_w, yield_today, feedin_total, consume_total) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(ts) DO NOTHING`).run(r.ts, r.pvW, r.feedinW, r.yieldToday, r.feedinTotal, r.consumeTotal);
}
