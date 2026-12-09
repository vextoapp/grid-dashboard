// Plain-language summary of the usual daily shape: the cleanest, dirtiest and cheapest runs of hours,
// split into weekdays and weekends. Pure: no database, no HTML.
import type { Cell } from '../patterns.ts';

export const hourLabel = (h: number): string => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;

// Local hours. `to` is exclusive and is less than `from` when the run crosses midnight. value: mean over the run.
export type Run = { from: number; to: number; value: number };
export type DayShape = { cleanest: Run | null; dirtiest: Run | null; cheapest: Run | null };
export type Summary = { weekday: DayShape; weekend: DayShape };

const MIN_HOURS = 20;
const MAX_RUN = 12;

export function runAround(byHour: (number | null)[], pick: 'min' | 'max'): Run | null {
  const vals = byHour.filter((v): v is number => v !== null);
  if (byHour.length !== 24 || vals.length < MIN_HOURS) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) return null;
  const extreme = pick === 'min' ? lo : hi;
  const threshold = (hi - lo) * 0.1;
  const start = byHour.findIndex((v) => v === extreme);
  const ok = (v: number | null): v is number => v !== null && Math.abs(v - extreme) <= threshold;
  let from = start, len = 1;
  while (len < MAX_RUN) {
    const l = byHour[(from + 23) % 24], r = byHour[(from + len) % 24];
    const lOk = ok(l), rOk = ok(r);
    if (!lOk && !rOk) break;
    if (lOk && (!rOk || Math.abs(l - extreme) < Math.abs(r - extreme))) from = (from + 23) % 24;
    len++;
  }
  let sum = 0;
  for (let i = 0; i < len; i++) sum += byHour[(from + i) % 24]!;
  return { from, to: (from + len) % 24, value: sum / len };
}

function shape(cells: Cell[]): DayShape {
  const g = Array.from({ length: 24 }, () => ({ s: 0, n: 0 }));
  const p = Array.from({ length: 24 }, () => ({ s: 0, n: 0 }));
  for (const c of cells) {
    g[c.hour].s += c.gKwh; g[c.hour].n++;
    if (c.price !== null) { p[c.hour].s += c.price; p[c.hour].n++; }
  }
  const mean = (a: { s: number; n: number }[]) => a.map((x) => (x.n ? x.s / x.n : null));
  const gm = mean(g);
  return { cleanest: runAround(gm, 'min'), dirtiest: runAround(gm, 'max'), cheapest: runAround(mean(p), 'min') };
}

export function summarise(cells: Cell[]): Summary | null {
  const wk = cells.filter((c) => c.weekday >= 1 && c.weekday <= 5);
  if (new Set(wk.map((c) => c.hour)).size < MIN_HOURS) return null;
  return { weekday: shape(wk), weekend: shape(cells.filter((c) => c.weekday === 0 || c.weekday === 6)) };
}

export const runText = (r: Run): string => `${hourLabel(r.from)} to ${hourLabel(r.to % 24)}`;

export function typicalLine(s: Summary, days: number): string | null {
  const { cleanest, dirtiest } = s.weekday;
  if (!cleanest || !dirtiest) return null;
  return `Usually cleanest ${runText(cleanest)} and dirtiest ${runText(dirtiest)} on weekdays (last ${days} days).`;
}
