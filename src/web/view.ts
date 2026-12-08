// Builds what the public pages show for one plan, cached for a minute per plan choice.
import type { DatabaseSync } from 'node:sqlite';
import { buildSlots, liveNow } from '../engine/slots.ts';
import { bestWindow, verdictNow, worstWindow } from '../engine/advise.ts';
import { APPLIANCES, type Distributor } from '../engine/defaults.ts';
import { lastOk, newestGridTs } from '../store.ts';
import { buildPicture } from '../engine/picture.ts';
import { stationsFor } from './map.ts';
import { yearRecords, type Records } from '../records.ts';
import type { Fresh } from './journey.ts';
import type { Appliance, Plan, PlanType } from '../engine/types.ts';
import type { HomeView } from './page-home.ts';
import type { Custom } from './params.ts';
import { hourlyPattern, type Cell } from '../patterns.ts';
import { summarise, typicalLine } from './pattern-summary.ts';

// The year's records change slowly and cost a pass over a year of rows, so one entry is kept for an hour (not per plan).
let recordsCache: { db: DatabaseSync; at: number; v: Records } | null = null;
export function cachedRecords(db: DatabaseSync, now: number): Records {
  if (recordsCache && recordsCache.db === db && now - recordsCache.at < 3_600_000 && now >= recordsCache.at) return recordsCache.v;
  const v = yearRecords(db, now);
  recordsCache = { db, at: now, v };
  return v;
}

// The 90-day hour-by-hour pattern costs a pass over 90 days of rows, so one entry is kept for an hour; / and /patterns share it.
let patternsCache: { db: DatabaseSync; at: number; v: Cell[] } | null = null;
export function cachedPatterns(db: DatabaseSync, now: number): Cell[] {
  if (patternsCache && patternsCache.db === db && now - patternsCache.at < 3_600_000 && now >= patternsCache.at) return patternsCache.v;
  const v = hourlyPattern(db, now, 90);
  patternsCache = { db, at: now, v };
  return v;
}

// When each public source last fetched successfully, for the live dots in "How we get this data".
export function freshness(db: DatabaseSync): Fresh {
  return { grid: lastOk(db, 'grid'), dispatch: lastOk(db, 'dispatch'), aemo: lastOk(db, 'aemo'), weather: lastOk(db, 'weather'), facilities: lastOk(db, 'facilities') };
}

export function buildView(db: DatabaseSync, now: number, plan: Plan, type: PlanType, distributor: Distributor, appliances: Appliance[] = APPLIANCES, custom?: Custom): HomeView {
  const slots = buildSlots(db, now, plan);
  const live = liveNow(db, now);
  const summary = summarise(cachedPatterns(db, now));
  return {
    live,
    lastTs: live?.ts ?? newestGridTs(db),
    verdict: verdictNow(slots, plan, 2, live),
    windows: appliances.map((appliance) => ({ appliance, best: bestWindow(slots, appliance, plan), worst: worstWindow(slots, appliance, plan) })),
    slots,
    plan,
    type,
    distributor,
    generatedAt: now,
    custom,
    picture: buildPicture(db, now),
    stations: stationsFor(db, now),
    records: cachedRecords(db, now),
    fresh: freshness(db),
    typical: summary ? typicalLine(summary, 90) : null,
  };
}

// A tiny LRU: at most `size` views, each valid for 60 s. Keeps memory flat whatever query strings arrive.
export class ViewCache<T> {
  private map = new Map<string, { at: number; v: T }>();
  private size: number;
  constructor(size = 50) {
    this.size = size;
  }
  get(key: string, now: number, make: () => T): T {
    const hit = this.map.get(key);
    if (hit && now - hit.at < 60_000) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit.v;
    }
    const v = make();
    this.map.delete(key);
    this.map.set(key, { at: now, v });
    if (this.map.size > this.size) this.map.delete(this.map.keys().next().value!);
    return v;
  }
}
