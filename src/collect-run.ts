// One collector run (every 5 minutes). Each source has its own schedule and its own try/catch,
// so one failing source never blocks the others. Open Electricity budget: 2 calls per 10 min + 1 per hour + 1 per day = 313/day.
import type { DatabaseSync } from 'node:sqlite';
import { due, markRun, markOk, newestGridTs, upsertGrid, upsertCurtailment, insertFlows, replaceUnits, replaceFacilities, upsertForecast, upsertRooftop, upsertWeather, insertHome } from './store.ts';
import { fetchGrid, fetchRooftopForecast, fetchFacilities, type GridRow, type Facility } from './sources/openelectricity.ts';
import { fetchPredispatch, type ForecastRow } from './sources/aemo.ts';
import { fetchDispatch, unknownNswLinks, INTERCONNECTORS } from './sources/dispatch.ts';
import { fetchWeather } from './sources/openmeteo.ts';
import { fetchSolax, type HomeRow } from './sources/solax.ts';

const MIN = 60_000;

export type Deps = {
  env: Record<string, string | undefined>;
  fetchGrid: (sinceMs: number, key: string, now: number) => Promise<GridRow[]>;
  fetchRooftop: (key: string, now: number) => Promise<{ slotEnd: number; mw: number }[]>;
  fetchFacilities: (key: string) => Promise<Facility[]>;
  fetchPredispatch: () => Promise<ForecastRow[]>;
  fetchDispatch: typeof fetchDispatch;
  fetchWeather: () => Promise<{ ts: number; gti: number; tempCbr: number | null; tempSyd: number | null }[]>;
  fetchSolax: (base: string, token: string, sn: string) => Promise<HomeRow | null>;
};

export const realDeps = (env: Record<string, string | undefined>): Deps => ({
  env,
  fetchGrid,
  fetchRooftop: fetchRooftopForecast,
  fetchFacilities,
  fetchPredispatch,
  fetchDispatch,
  fetchWeather: () => fetchWeather(),
  fetchSolax,
});

export async function runCollect(db: DatabaseSync, now: number, d: Deps): Promise<string[]> {
  const lines: string[] = [];
  const key = d.env.OE_KEY ?? '';

  async function source(name: string, everyMs: number, run: () => Promise<string>): Promise<void> {
    if (!due(db, name, everyMs, now)) return;
    // Marked before the fetch: a failure (e.g. 429) or a killed run waits for the next slot instead of retrying every 5 minutes.
    markRun(db, name, now);
    try {
      lines.push(`${name}: ${await run()}`);
      markOk(db, name, now);
    } catch (e) {
      lines.push(`${name}: failed (${(e as Error).message})`);
    }
  }

  await source('grid', 10 * MIN, async () => {
    // Re-read the last hour: rooftop solar in the mix arrives 30–60 minutes late.
    const rows = await d.fetchGrid((newestGridTs(db) ?? now) - 60 * MIN, key, now);
    upsertGrid(db, rows);
    return `${rows.length} rows`;
  });
  await source('rooftop', 60 * MIN, async () => {
    const rows = await d.fetchRooftop(key, now);
    upsertRooftop(db, rows);
    return `${rows.length} slots`;
  });
  await source('facilities', 24 * 60 * MIN, async () => {
    const { written, skipped } = replaceFacilities(db, await d.fetchFacilities(key));
    const n = skipped.length;
    const bad = n ? `, skipped ${n} bad ${n === 1 ? 'row' : 'rows'} (${skipped.join(', ')})` : '';
    // Nothing written: the stored stations are kept, but the run is a failure so the freshness dot doesn't go green.
    if (written === 0) throw new Error(`no usable stations${bad}`);
    return `${written} stations${bad}`;
  });
  await source('weather', 60 * MIN, async () => {
    const rows = await d.fetchWeather();
    upsertWeather(db, rows);
    return `${rows.length} hours`;
  });
  const { SOLAX_TOKEN, SOLAX_SN, SOLAX_BASE = 'https://global.solaxcloud.com' } = d.env;
  if (SOLAX_TOKEN && SOLAX_SN) {
    await source('solax', 5 * MIN, async () => {
      const row = await d.fetchSolax(SOLAX_BASE, SOLAX_TOKEN, SOLAX_SN);
      if (!row) return 'no data';
      insertHome(db, row);
      return `${row.pvW} W`;
    });
  }
  // Live flows, station output and switched-off solar and wind: two small zips (about 25 KB), so well before the big pre-dispatch file.
  await source('dispatch', 5 * MIN, async () => {
    const { flows, units, curtail } = await d.fetchDispatch();
    insertFlows(db, flows.filter((f) => f.id in INTERCONNECTORS), now);
    replaceUnits(db, units);
    if (curtail) upsertCurtailment(db, curtail);
    const unknown = unknownNswLinks(flows);
    return `${flows.length} flows, ${units.length} units${unknown.length ? `; unknown links: ${unknown.join(', ')}` : ''}`;
  });
  // AEMO last: it's the memory-heavy step, so if it is ever killed, everything else has already run.
  await source('aemo', 30 * MIN, async () => {
    const rows = await d.fetchPredispatch();
    upsertForecast(db, rows, now);
    return `${rows.length} slots`;
  });
  return lines;
}
