// Prints the grid figures quoted in the WattsWeekly guides, with how much data each one rests on.
// Read-only: `npm run guide-facts` (set GRID_DB to point at another database file).
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { hourlyPattern, type Cell } from './patterns.ts';
import { summarise, runText, hourLabel, type Run, type Summary } from './web/pattern-summary.ts';
import { intoNsw, type Flow } from './sources/dispatch.ts';
import { fmtDay, localParts } from './time.ts';
import { ATTRIBUTION } from './web/html.ts';

const DAY = 86_400_000;
const HALF = 1_800_000;
const DAYS = 365;
export const FUELS = ['coal', 'solar', 'wind', 'hydro', 'gas', 'battery', 'bioenergy', 'distillate'] as const;

type Span = { first: number | null; last: number | null; halfHours: number };
export type GuideFacts = {
  asOf: number;
  windowDays: number;
  coverage: Span & { days: number; expected: number }; // days = distinct Sydney dates with data; expected = half-hours between first and last
  summary: Summary | null;
  // What the usual-day summary rests on: days of data and the fewest half-hour samples in any local hour.
  usual: { weekdayDays: number; weekendDays: number; weekdayMinSamples: number; weekendMinSamples: number };
  // Mean share (0 to 1) of each fuel in total supply, by Sydney local hour. Charging batteries are not supply.
  fuelShare: Record<(typeof FUELS)[number], number[]>;
  negative: { count: number; of: number; hours: number[] };
  curtailment: Span & { solarMw: number; windMw: number };
  flows: Span & { intoNsw: Record<string, number> };
};

const grow = (s: Span, ts: number) => { s.first ??= ts; s.last = ts; s.halfHours++; };

export function guideFacts(db: DatabaseSync, now: number): GuideFacts {
  const since = now - DAYS * DAY;
  const cells: Cell[] = hourlyPattern(db, now, DAYS);

  const coverage: GuideFacts['coverage'] = { first: null, last: null, halfHours: 0, days: 0, expected: 0 };
  const dates = new Map<string, number>(); // Sydney date -> weekday
  const shareSum = Object.fromEntries(FUELS.map((k) => [k, new Array<number>(24).fill(0)])) as GuideFacts['fuelShare'];
  const hourN = new Array<number>(24).fill(0);
  const negByHour = new Array<number>(24).fill(0);
  let negCount = 0, priced = 0;
  const curtailment = { first: null, last: null, halfHours: 0, solarMw: 0, windMw: 0 } as GuideFacts['curtailment'];

  const rows = db.prepare(`SELECT ts, price, mix, curtail_solar, curtail_wind FROM grid_5m WHERE ts >= ? AND ts % ${HALF} = 0 ORDER BY ts`).iterate(since) as
    IterableIterator<{ ts: number; price: number | null; mix: string | null; curtail_solar: number | null; curtail_wind: number | null }>;
  for (const r of rows) {
    if (r.curtail_solar !== null && r.curtail_wind !== null) {
      grow(curtailment, r.ts);
      curtailment.solarMw += r.curtail_solar;
      curtailment.windMw += r.curtail_wind;
    }
    const mix = r.mix ? (JSON.parse(r.mix) as Record<string, number>) : {};
    const supply = Object.values(mix).reduce((x, v) => x + Math.max(0, v), 0);
    if (supply <= 0) continue;
    grow(coverage, r.ts);
    const lp = localParts(r.ts);
    dates.set(lp.date, lp.weekday);
    const h = Number(lp.hhmm.slice(0, 2));
    hourN[h]++;
    for (const k of FUELS) shareSum[k][h] += Math.max(0, mix[k] ?? 0) / supply;
    if (r.price !== null) {
      priced++;
      if (r.price < 0) { negCount++; negByHour[h]++; }
    }
  }
  coverage.days = dates.size;
  coverage.expected = coverage.first === null ? 0 : Math.round((coverage.last! - coverage.first) / HALF) + 1;
  const isWeekday = (d: number) => d >= 1 && d <= 5;
  const dayVals = [...dates.values()];
  const minSamples = (keep: (d: number) => boolean) => {
    const per = new Array<number>(24).fill(0);
    for (const c of cells) if (keep(c.weekday)) per[c.hour] += c.n;
    return Math.min(...per);
  };
  const usual = {
    weekdayDays: dayVals.filter(isWeekday).length, weekendDays: dayVals.filter((d) => !isWeekday(d)).length,
    weekdayMinSamples: minSamples(isWeekday), weekendMinSamples: minSamples((d) => !isWeekday(d)),
  };
  const fuelShare = Object.fromEntries(FUELS.map((k) => [k, shareSum[k].map((s, h) => (hourN[h] ? s / hourN[h] : 0))])) as GuideFacts['fuelShare'];
  curtailment.solarMw = curtailment.halfHours ? curtailment.solarMw / curtailment.halfHours : 0;
  curtailment.windMw = curtailment.halfHours ? curtailment.windMw / curtailment.halfHours : 0;

  // Hours with at least half as many negative half-hours as the busiest hour.
  const peak = Math.max(...negByHour);
  const hours = peak ? negByHour.flatMap((n, h) => (n * 2 >= peak ? [h] : [])) : [];

  // Interconnector flows are kept for only 2 days, so this is always a short window.
  const flows: GuideFacts['flows'] = { first: null, last: null, halfHours: 0, intoNsw: {} };
  const sums = new Map<string, { s: number; n: number }>();
  const stamps = new Set<number>();
  const byTs = new Map<number, Flow[]>();
  for (const f of db.prepare(`SELECT ts, id, mw FROM flows_5m WHERE ts % ${HALF} = 0 ORDER BY ts`).iterate() as IterableIterator<Flow>) {
    (byTs.get(f.ts) ?? byTs.set(f.ts, []).get(f.ts)!).push(f);
  }
  for (const [ts, list] of byTs) {
    stamps.add(ts);
    for (const { neighbour, mw } of intoNsw(list)) {
      const a = sums.get(neighbour) ?? sums.set(neighbour, { s: 0, n: 0 }).get(neighbour)!;
      a.s += mw; a.n++;
    }
  }
  for (const ts of stamps) grow(flows, ts);
  for (const [k, a] of sums) flows.intoNsw[k] = a.s / a.n;

  return { asOf: now, windowDays: DAYS, coverage, summary: summarise(cells), usual, fuelShare, negative: { count: negCount, of: priced, hours }, curtailment, flows };
}

const dayYear = (ms: number) => `${fmtDay(ms)} ${localParts(ms).date.slice(0, 4)}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const run = (r: Run | null, unit: string) => (r ? `${runText(r)} (${Math.round(r.value)} ${unit})` : 'no clear run');

function shapeLines(label: string, s: Summary['weekday']): string[] {
  return [`${label}: cleanest ${run(s.cleanest, 'g/kWh')}; dirtiest ${run(s.dirtiest, 'g/kWh')}; cheapest ${run(s.cheapest, '$/MWh')}`];
}

function hourRuns(hours: number[]): string {
  if (!hours.length) return 'none';
  const out: string[] = [];
  let from = hours[0], prev = hours[0];
  for (const h of [...hours.slice(1), -1]) {
    if (h === prev + 1) { prev = h; continue; }
    out.push(from === prev ? hourLabel(from) : `${hourLabel(from)} to ${hourLabel((prev + 1) % 24)}`);
    from = h; prev = h;
  }
  return out.join(', ');
}

export function formatFacts(f: GuideFacts): string {
  const c = f.coverage;
  const L: string[] = [];
  L.push(`As of ${dayYear(f.asOf)}, over ${c.days} days of NSW1 data (window ${f.windowDays} days). Times are Australia/Sydney.`);
  L.push(c.first === null ? 'Coverage: no data' : `Coverage: ${c.halfHours} half-hours (${pct(c.halfHours / c.expected)} of the expected ${c.expected}), ${dayYear(c.first)} to ${dayYear(c.last!)}, on ${c.days} days.`);
  L.push('');
  L.push('Usual day (emissions in g CO2 per kWh, price in $/MWh)');
  if (f.summary) {
    const u = f.usual;
    L.push(...shapeLines('Weekdays', f.summary.weekday), ...shapeLines('Weekends', f.summary.weekend));
    L.push(`Based on ${u.weekdayDays} weekdays and ${u.weekendDays} weekend days; fewest samples in any hour: ${u.weekdayMinSamples} (weekdays), ${u.weekendMinSamples} (weekends).`);
  }
  else L.push('Not enough data for a usual-day summary.');
  L.push('');
  L.push('Share of supply by local hour, whole percent (hour: ' + FUELS.join(' ') + '). Solar includes rooftop; batteries count only when discharging.');
  for (let h = 0; h < 24; h++) L.push(`${String(h).padStart(2, '0')}:00  ${FUELS.map((k) => pct(f.fuelShare[k][h]).padStart(4)).join(' ')}`);
  L.push('');
  const n = f.negative;
  L.push(n.of ? `Negative prices: ${n.count} of ${n.of} half-hours (${(100 * n.count / n.of).toFixed(1)}%). Mostly at: ${hourRuns(n.hours)}.` : 'Negative prices: no priced half-hours');
  const cu = f.curtailment;
  L.push(cu.first === null ? 'Curtailment: no data' : `Curtailment: ${cu.halfHours} half-hours since ${dayYear(cu.first)}; mean switched off ${Math.round(cu.solarMw)} MW solar, ${Math.round(cu.windMw)} MW wind.`);
  const fl = f.flows;
  if (fl.first === null) L.push('Interconnector flows: no data (flows are kept for only 2 days).');
  else {
    const net = Object.entries(fl.intoNsw).map(([k, v]) => `${k} ${Math.round(v)} MW`).join(', ');
    L.push(`Interconnector flows: ${fl.halfHours} half-hours since ${dayYear(fl.first)} (kept for only 2 days, so a short window). Mean into NSW (negative = out): ${net}.`);
  }
  L.push('', ATTRIBUTION);
  return L.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new DatabaseSync(process.env.GRID_DB ?? 'data/grid.db', { readOnly: true });
  process.stdout.write(formatFacts(guideFacts(db, Date.now())));
}
