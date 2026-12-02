// Mohammad's own numbers from the SolaX lifetime counters.
import type { DatabaseSync } from 'node:sqlite';
import type { Me } from './engine/types.ts';
import { localMs, localParts } from './time.ts';

export function todayCost(db: DatabaseSync, me: Me, now: number): { importKwh: number; exportKwh: number; costC: number } | null {
  const midnight = localMs(localParts(now).date, '00:00');
  const rows = db.prepare('SELECT feedin_total, consume_total FROM home_5m WHERE ts >= ? AND ts <= ? ORDER BY ts').all(midnight, now) as
    { feedin_total: number; consume_total: number }[];
  if (rows.length < 2) return null;
  const first = rows[0], last = rows[rows.length - 1];
  const importKwh = last.consume_total - first.consume_total;
  const exportKwh = last.feedin_total - first.feedin_total;
  return { importKwh, exportKwh, costC: importKwh * me.plan.flatC - exportKwh * me.plan.fitC };
}

export function liveSolar(db: DatabaseSync, now: number): number | null {
  const r = db.prepare('SELECT ts, pv_w FROM home_5m ORDER BY ts DESC LIMIT 1').get() as { ts: number; pv_w: number } | undefined;
  return r && now - r.ts <= 15 * 60_000 ? r.pv_w / 1000 : null;
}

export function logCharge(db: DatabaseSync, ts: number, kwh: number): void {
  db.prepare('INSERT OR REPLACE INTO charges (ts, kwh) VALUES (?, ?)').run(ts, kwh);
}
