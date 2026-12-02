// One-off history load for the patterns page: 30-minute NSW1 data back to 365 days, 15 days per chunk.
// At most 20 chunks (40 Open Electricity calls) per run; run it twice. The cursor is kept in meta.
import { openDb, getMeta, setMeta } from './db.ts';
import { upsertGrid } from './store.ts';
import { fetchGrid30m } from './sources/openelectricity.ts';

const DAY = 86_400_000;
const db = openDb();
const now = Date.now();
const oldest = now - 365 * DAY;
// Start below the live 5-minute data, so 30-minute averages never overwrite it.
const oldestLive = (db.prepare('SELECT min(ts) AS ts FROM grid_5m').get() as { ts: number | null }).ts;
let cursor = Number(getMeta(db, 'backfill:cursor') ?? Math.min(oldestLive ?? now, now - DAY));

for (let i = 0; i < 20 && cursor > oldest; i++) {
  const from = Math.max(oldest, cursor - 15 * DAY);
  try {
    // grid_5m stores emissions as tonnes per 5 minutes; a 30-minute row holds six of those.
    const rows = (await fetchGrid30m(from, cursor, process.env.OE_KEY ?? '')).map((r) => ({ ...r, emissionsT: r.emissionsT === null ? null : r.emissionsT / 6 }));
    upsertGrid(db, rows);
    console.log(`${new Date(from).toISOString().slice(0, 10)}: ${rows.length} rows`);
  } catch (e) {
    console.log(`Stopped: ${(e as Error).message}. Run it again later to continue.`);
    break;
  }
  cursor = from;
  setMeta(db, 'backfill:cursor', String(cursor));
  await new Promise((r) => setTimeout(r, 1000));
}
console.log(cursor <= oldest ? 'Backfill complete.' : 'Run again to continue.');
db.close();
