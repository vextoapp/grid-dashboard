// Builds the next 24 hours as 48 half-hour slots: forecast where AEMO has one, otherwise the "typical"
// value for that weekday and half-hour over the last 4 weeks of actuals.
import type { DatabaseSync } from 'node:sqlite';
import type { Live, Plan, Slot } from './types.ts';
import { hhmmMinutes, localParts, slotStart } from '../time.ts';

const HALF = 1_800_000;
const DAY = 86_400_000;
const RENEWABLE = ['solar', 'wind', 'hydro', 'bioenergy', 'biomass'];
const PERFORMANCE = 0.8; // panel output ÷ (size × irradiance/1000): heat, inverter and wiring losses

export type Actual = { ts: number; price: number | null; share: number; g: number | null; hydro: number };

export function actual(r: { ts: number; price: number | null; mix: string | null; emissions_t: number | null }): Actual | null {
  const mix = JSON.parse(r.mix ?? '{}') as Record<string, number>;
  const total = Object.values(mix).reduce((x, v) => x + Math.max(0, v), 0);
  if (total <= 0) return null;
  const renew = RENEWABLE.reduce((x, k) => x + Math.max(0, mix[k] ?? 0), 0);
  // emissions_t is tonnes per 5 minutes; MWh in 5 minutes is MW/12. t/MWh × 1000 = g/kWh.
  const g = r.emissions_t === null ? null : (r.emissions_t / (total / 12)) * 1000;
  return { ts: r.ts, price: r.price, share: renew / total, g, hydro: Math.max(0, mix.hydro ?? 0) };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);

function keyOf(ms: number): number {
  const p = localParts(ms);
  return p.weekday * 48 + Math.floor(hhmmMinutes(p.hhmm) / 30);
}

export function liveNow(db: DatabaseSync, now: number): Live | null {
  // Price can arrive before generation; a row with an empty mix isn't "now" yet.
  const r = db.prepare("SELECT ts, price, mix, emissions_t FROM grid_5m WHERE mix IS NOT NULL AND mix != '{}' ORDER BY ts DESC LIMIT 1").get() as
    { ts: number; price: number | null; mix: string; emissions_t: number | null } | undefined;
  if (!r || now - r.ts > 30 * 60_000) return null;
  const a = actual(r);
  if (!a) return null;
  // Emissions can land a little after power; use the last known intensity until they do.
  let g = a.g;
  if (g === null) {
    const prev = db.prepare('SELECT ts, price, mix, emissions_t FROM grid_5m WHERE emissions_t IS NOT NULL AND ts >= ? ORDER BY ts DESC LIMIT 1').get(now - 3_600_000) as
      { ts: number; price: number | null; mix: string; emissions_t: number } | undefined;
    g = prev ? (actual(prev)?.g ?? null) : null;
  }
  if (g === null) return null;
  return { ts: r.ts, price: r.price, renewShare: a.share, gKwh: g, mix: JSON.parse(r.mix) };
}

type History = { k: number; byKey: Map<number, Actual[]>; hydroByHalf: Map<number, number[]>; overall: { price: number | null; share: number; g: number } };

// The 4-week history is the slow part (thousands of rows), so it's computed once per half-hour per database.
const historyCache = new WeakMap<DatabaseSync, { s0: number; h: History }>();

function history(db: DatabaseSync, now: number, s0: number): History {
  const hit = historyCache.get(db);
  if (hit && hit.s0 === s0) return hit.h;
  const rows = db.prepare('SELECT ts, price, mix, emissions_t FROM grid_5m WHERE ts >= ? ORDER BY ts').all(now - 28 * DAY) as
    { ts: number; price: number | null; mix: string; emissions_t: number | null }[];
  const actuals = rows.map(actual).filter((a): a is Actual => a !== null);

  // Emissions model for forecast slots: g/kWh ≈ k × (1 − renewable share), k fitted on the last 4 weeks.
  const k = median(actuals.filter((a) => a.g !== null && a.share < 0.95).map((a) => a.g! / (1 - a.share))) ?? 850;

  // Typical values by weekday + half-hour (28 days), and typical hydro by half-hour of day (14 days).
  const byKey = new Map<number, Actual[]>();
  const hydroByHalf = new Map<number, number[]>();
  for (const a of actuals) {
    const key = keyOf(a.ts);
    (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(a);
    if (a.ts >= now - 14 * DAY) (hydroByHalf.get(key % 48) ?? hydroByHalf.set(key % 48, []).get(key % 48)!).push(a.hydro);
  }
  const overall = {
    price: mean(actuals.flatMap((a) => (a.price === null ? [] : [a.price]))),
    share: mean(actuals.map((a) => a.share)) ?? 0,
    g: mean(actuals.flatMap((a) => (a.g === null ? [] : [a.g]))) ?? k,
  };
  const h = { k, byKey, hydroByHalf, overall };
  historyCache.set(db, { s0, h });
  return h;
}

export function buildSlots(db: DatabaseSync, now: number, plan: Plan): Slot[] {
  const s0 = slotStart(now);
  const { k, byKey, hydroByHalf, overall } = history(db, now, s0);

  const forecast = new Map((db.prepare('SELECT slot_end, price, demand, solar_mw, wind_mw FROM forecast_30m WHERE slot_end > ?').all(s0) as
    { slot_end: number; price: number; demand: number; solar_mw: number; wind_mw: number }[]).map((r) => [r.slot_end, r]));
  const rooftop = new Map((db.prepare('SELECT slot_end, mw FROM rooftop_30m WHERE slot_end > ?').all(s0) as { slot_end: number; mw: number }[])
    .map((r) => [r.slot_end, r.mw]));
  const weather = db.prepare('SELECT ts, gti FROM weather_1h WHERE ts BETWEEN ? AND ? ORDER BY ts').all(s0 - 2 * 3_600_000, s0 + DAY + 2 * 3_600_000) as
    { ts: number; gti: number }[];
  const home = plan.home
    ? (db.prepare('SELECT ts, pv_w FROM home_5m ORDER BY ts DESC LIMIT 1').get() as { ts: number; pv_w: number } | undefined)
    : undefined;

  const slots: Slot[] = [];
  for (let i = 0; i < 48; i++) {
    const start = s0 + i * HALF;
    const end = start + HALF;
    const f = forecast.get(end);
    let price: number | null, share: number, g: number;
    if (f) {
      const roof = rooftop.get(end) ?? 0;
      const hydro = mean(hydroByHalf.get(keyOf(start) % 48) ?? []) ?? 0;
      share = clamp01((f.solar_mw + f.wind_mw + roof + hydro) / (f.demand + roof));
      price = f.price;
      g = k * (1 - share);
    } else {
      const t = byKey.get(keyOf(start)) ?? [];
      price = mean(t.flatMap((a) => (a.price === null ? [] : [a.price]))) ?? overall.price;
      share = mean(t.map((a) => a.share)) ?? overall.share;
      g = mean(t.flatMap((a) => (a.g === null ? [] : [a.g]))) ?? overall.g;
    }
    const liveSolar = i === 0 && home && now - home.ts <= 15 * 60_000 ? home.pv_w / 1000 : null;
    slots.push({
      start, end, price, renewShare: share, gKwh: g, typical: !f,
      solarKw: liveSolar ?? plan.solarKw * (irradiance(weather, start + HALF / 2) / 1000) * PERFORMANCE,
    });
  }
  return slots;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// weather_1h values are means over the hour ending at ts, so each sits at ts − 30 min. Linear in between.
export function irradiance(rows: { ts: number; gti: number }[], at: number): number {
  const pts = rows.map((r) => ({ t: r.ts - HALF, v: r.gti }));
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (at >= a.t && at <= b.t) return a.v + ((b.v - a.v) * (at - a.t)) / (b.t - a.t);
  }
  const near = pts.find((p) => Math.abs(p.t - at) <= HALF);
  return near?.v ?? 0;
}
