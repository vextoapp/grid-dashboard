// Average emissions and price by weekday and Canberra local hour, over stored history.
import type { DatabaseSync } from 'node:sqlite';
import { actual } from './engine/slots.ts';
import { localParts } from './time.ts';

export type Cell = { weekday: number; hour: number; gKwh: number; price: number | null; n: number };

export function hourlyPattern(db: DatabaseSync, now: number, days = 90): Cell[] {
  const rows = db.prepare('SELECT ts, price, mix, emissions_t FROM grid_5m WHERE ts >= ? AND ts % 1800000 = 0').all(now - days * 86_400_000) as
    { ts: number; price: number | null; mix: string; emissions_t: number | null }[];
  const acc = new Map<number, { g: number; gn: number; p: number; pn: number; n: number }>();
  for (const r of rows) {
    const a = actual(r);
    if (!a) continue;
    const lp = localParts(r.ts);
    const key = lp.weekday * 24 + Number(lp.hhmm.slice(0, 2));
    const c = acc.get(key) ?? acc.set(key, { g: 0, gn: 0, p: 0, pn: 0, n: 0 }).get(key)!;
    c.n++;
    if (a.g !== null) { c.g += a.g; c.gn++; }
    if (a.price !== null) { c.p += a.price; c.pn++; }
  }
  return [...acc.entries()].filter(([, c]) => c.gn > 0).map(([key, c]) => ({
    weekday: Math.floor(key / 24), hour: key % 24, gKwh: c.g / c.gn, price: c.pn ? c.p / c.pn : null, n: c.n,
  }));
}

export const greenestHour = (cells: Cell[]): Cell | null => cells.reduce<Cell | null>((b, c) => (!b || c.gKwh < b.gKwh ? c : b), null);
export const cheapestHour = (cells: Cell[]): Cell | null =>
  cells.filter((c) => c.price !== null).reduce<Cell | null>((b, c) => (!b || c.price! < b.price! ? c : b), null);
