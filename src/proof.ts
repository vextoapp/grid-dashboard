// The case-study numbers: was the advice right, what did charging well save, and what battery would the data justify.
import type { DatabaseSync } from 'node:sqlite';
import type { Appliance, Me, Plan, Slot } from './engine/types.ts';
import { actual, buildSlots, irradiance } from './engine/slots.ts';
import { bestWindow, bydAppliance } from './engine/advise.ts';
import { costC } from './engine/tariffs.ts';
import { myAppliances } from './engine/config.ts';
import { localMs, localParts, slotStart } from './time.ts';

const HALF = 1_800_000;
const DAY = 86_400_000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// My appliances, with the BYD's charge sized for that weekday.
export function appliancesFor(me: Me, weekday: number): Appliance[] {
  return myAppliances(me).map((a) => (a.id === 'byd' ? bydAppliance(me, weekday) : a));
}

// Half-hour slots built from what actually happened: grid actuals, and home PV when SolaX data exists.
export function actualSlots(db: DatabaseSync, from: number, to: number, plan: Plan): Slot[] {
  const grid = db.prepare('SELECT ts, price, mix, emissions_t FROM grid_5m WHERE ts >= ? AND ts < ? ORDER BY ts').all(slotStart(from), to) as
    { ts: number; price: number | null; mix: string; emissions_t: number | null }[];
  const home = db.prepare('SELECT ts, pv_w FROM home_5m WHERE ts >= ? AND ts < ?').all(slotStart(from), to) as { ts: number; pv_w: number }[];
  const weather = db.prepare('SELECT ts, gti FROM weather_1h WHERE ts BETWEEN ? AND ? ORDER BY ts').all(from - 2 * 3_600_000, to + 2 * 3_600_000) as { ts: number; gti: number }[];
  const slots: Slot[] = [];
  let prev = null as Slot | null;
  for (let start = slotStart(from); start < to; start += HALF) {
    const rows = grid.filter((r) => r.ts >= start && r.ts < start + HALF).map(actual).filter((a) => a !== null);
    const pv = mean(home.filter((h) => h.ts >= start && h.ts < start + HALF).map((h) => h.pv_w / 1000));
    const solarKw = pv ?? plan.solarKw * (irradiance(weather, start + HALF / 2) / 1000) * 0.8;
    let s: Slot | null = null;
    if (rows.length) {
      s = {
        start, end: start + HALF, typical: false, solarKw,
        price: mean(rows.flatMap((a) => (a.price === null ? [] : [a.price]))),
        renewShare: mean(rows.map((a) => a.share))!,
        gKwh: mean(rows.flatMap((a) => (a.g === null ? [] : [a.g]))) ?? prev?.gKwh ?? 0,
      };
    } else if (prev) {
      s = { ...prev, start, end: start + HALF, solarKw }; // a gap in the data: carry the last half-hour forward
    }
    if (s) {
      slots.push(s);
      prev = s;
    }
  }
  return slots;
}

const windowAverages = (slots: Slot[], start: number, end: number, plan: Plan, kw: number) => {
  const inside = slots.filter((s) => s.start >= start && s.start < end);
  const costs = inside.map((s) => costC(plan, s, kw));
  return {
    costC: costs.length && costs.every((c) => c !== null) ? mean(costs as number[]) : null,
    gKwh: mean(inside.map((s) => s.gKwh)),
  };
};

// At 18:00, keep tomorrow's best window per appliance so it can be checked against what happened.
export function storeRecommendations(db: DatabaseSync, me: Me, now: number): void {
  const slots = buildSlots(db, now, me.plan);
  const tomorrow = localParts(now + DAY);
  const st = db.prepare('INSERT OR REPLACE INTO recommendations (day, appliance, plan, start, end, cost_c, g_kwh) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const a of appliancesFor(me, tomorrow.weekday)) {
    const w = bestWindow(slots, a, me.plan);
    if (w) st.run(tomorrow.date, a.id, 'me', w.start, w.end, w.costC, w.gKwh);
  }
}

// How far each recommendation was from the best window in hindsight (same 24 hours, same rules), averaged.
export function accuracy(db: DatabaseSync, me: Me, now: number, days = 28): { appliance: string; avgGapC: number; avgGapG: number; n: number }[] {
  const today = localParts(now).date;
  const recs = db.prepare("SELECT day, appliance, start, end FROM recommendations WHERE plan = 'me' AND day < ? AND start >= ? ORDER BY day").all(today, now - days * DAY) as
    { day: string; appliance: string; start: number; end: number }[];
  const gaps = new Map<string, { c: number[]; g: number[] }>();
  for (const r of recs) {
    const madeAt = localMs(localParts(localMs(r.day, '12:00') - DAY).date, '18:00');
    const hs = actualSlots(db, madeAt, madeAt + DAY, me.plan);
    const a = appliancesFor(me, localParts(r.start).weekday).find((x) => x.id === r.appliance);
    const best = a && bestWindow(hs, a, me.plan);
    if (!a || !best) continue;
    const got = windowAverages(hs, r.start, r.end, me.plan, a.kw);
    if (got.costC === null || best.costC === null || got.gKwh === null) continue;
    const g = gaps.get(r.appliance) ?? gaps.set(r.appliance, { c: [], g: [] }).get(r.appliance)!;
    g.c.push(got.costC - best.costC);
    g.g.push(got.gKwh - best.gKwh);
  }
  return [...gaps.entries()].map(([appliance, g]) => ({ appliance, avgGapC: mean(g.c)!, avgGapG: mean(g.g)!, n: g.c.length }));
}

// Each logged BYD charge against the same charge started at 18:00 that day.
export function chargeSavings(db: DatabaseSync, me: Me, from: number, to: number): { charges: number; savedC: number; savedKgCo2: number; inGoodWindow: number } {
  const charges = db.prepare('SELECT ts, kwh FROM charges WHERE ts >= ? AND ts < ? ORDER BY ts').all(from, to) as { ts: number; kwh: number }[];
  let savedC = 0, savedKg = 0, good = 0;
  const kw = me.byd.chargerKw;
  for (const c of charges) {
    const day = localParts(c.ts).date;
    const dayStart = localMs(day, '00:00');
    const hs = actualSlots(db, dayStart, dayStart + DAY + 12 * 3_600_000, me.plan);
    const hours = c.kwh / kw;
    const did = windowAverages(hs, slotStart(c.ts), slotStart(c.ts) + Math.ceil(hours * 2) * HALF, me.plan, kw);
    const sixPm = localMs(day, '18:00');
    const alt = windowAverages(hs, sixPm, sixPm + Math.ceil(hours * 2) * HALF, me.plan, kw);
    if (did.costC === null || alt.costC === null || did.gKwh === null || alt.gKwh === null) continue;
    savedC += (alt.costC - did.costC) * c.kwh;
    savedKg += ((alt.gKwh - did.gKwh) * c.kwh) / 1000;
    const dayCosts = hs.filter((s) => s.start < dayStart + DAY).map((s) => costC(me.plan, s, kw)).filter((x): x is number => x !== null);
    if (dayCosts.filter((x) => x < did.costC!).length / Math.max(1, dayCosts.length) < 1 / 3) good++;
  }
  return { charges: charges.length, savedC, savedKgCo2: savedKg, inGoodWindow: good };
}

// From SolaX lifetime counters: each day's export, and evening import (after 16:00). A battery of a given size
// shifts min(90% of size, export, evening import) a day, each kWh saving (rate − feed-in).
export function batterySizing(db: DatabaseSync, me: Me, sizesKwh = [5, 10, 13.5]): { sizeKwh: number; yearlySavingC: number; daysUsed: number }[] | null {
  const rows = db.prepare('SELECT ts, feedin_total, consume_total FROM home_5m ORDER BY ts').all() as { ts: number; feedin_total: number; consume_total: number }[];
  const days = new Map<string, { firstFeed: number; lastFeed: number; eveStart: number | null; lastCons: number }>();
  for (const r of rows) {
    const p = localParts(r.ts);
    const d = days.get(p.date) ?? days.set(p.date, { firstFeed: r.feedin_total, lastFeed: r.feedin_total, eveStart: null, lastCons: r.consume_total }).get(p.date)!;
    d.lastFeed = r.feedin_total;
    d.lastCons = r.consume_total;
    if (d.eveStart === null && p.hhmm >= '16:00') d.eveStart = r.consume_total;
  }
  const usable = [...days.values()].filter((d) => d.eveStart !== null);
  if (usable.length < 30) return null;
  return sizesKwh.map((size) => {
    const perDay = usable.map((d) => Math.max(0, Math.min(size * 0.9, d.lastFeed - d.firstFeed, d.lastCons - d.eveStart!)));
    return { sizeKwh: size, yearlySavingC: mean(perDay)! * (me.plan.flatC - me.plan.fitC) * 365, daysUsed: usable.length };
  });
}
