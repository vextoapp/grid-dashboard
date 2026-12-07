// The live "where your power comes from" picture: what NSW is running on right now, where it goes, and one
// plain-English sentence about it. Feeds the flow diagram, the map chips and the summary line.
import type { DatabaseSync } from 'node:sqlite';
import { actual } from './slots.ts';
import { intoNsw, type Flow, type Neighbour } from '../sources/dispatch.ts';
import { fmtTime, slotStart } from '../time.ts';

export type Source = { key: 'coal'|'gas'|'hydro'|'wind'|'solar'|'rooftop'|'bioenergy'|'distillate'|'battery'|'import'|'other'; label: string; mw: number; neighbour?: Neighbour };
export type Sink = { key: 'homes'|'battery'|'export'; label: string; mw: number; neighbour?: Neighbour };
export type Picture = {
  ts: number; stale: boolean;
  sources: Source[];
  sinks: Sink[];
  switchedOff: { solarMw: number; windMw: number } | null;
  temps: { sydney: number | null; canberra: number | null };
  demandNote: 'high' | 'low' | 'normal' | null;
  renewShare: number;
};

// Average NSW household use: 5,662 kWh a year (AER residential energy consumption benchmarks, Frontier Economics
// for the AER, December 2020, NSW average) ÷ 8,760 hours ≈ 0.65 kW. Used for "enough for about N homes".
export const HOME_AVG_KW = 0.65;

const MIN = 60_000;
const HALF = 30 * MIN;
const DAY = 86_400_000;
const NOTABLE_MW = 50; // smaller flows and switched-off figures are left out
const FUEL_LABELS: Record<string, string> = {
  coal: 'Coal', gas: 'Gas', hydro: 'Hydro', wind: 'Wind', bioenergy: 'Bioenergy', distillate: 'Diesel and oil',
  battery: 'Big batteries (discharging)', other: 'Other',
};

export function homesFor(mw: number): string {
  const n = Number(((mw * 1000) / HOME_AVG_KW).toPrecision(2));
  return `about ${n >= 1_000_000 ? `${n / 1_000_000} million` : n.toLocaleString('en-AU')} homes`;
}

type Row = { ts: number; demand: number | null; mix: string; emissions_t: number | null; rooftop_mw: number | null };

export function buildPicture(db: DatabaseSync, now: number): Picture | null {
  const row = db.prepare("SELECT ts, demand, mix, emissions_t, rooftop_mw FROM grid_5m WHERE mix IS NOT NULL AND mix != '{}' ORDER BY ts DESC LIMIT 1").get() as Row | undefined;
  if (!row) return null;
  const a = actual({ ...row, price: null });
  if (!a) return null;
  const mix = JSON.parse(row.mix) as Record<string, number>;

  // Generation by fuel, with rooftops as their own source when a rooftop figure can be found.
  const gen = new Map<Source['key'], number>();
  const add = (k: Source['key'], mw: number) => gen.set(k, (gen.get(k) ?? 0) + mw);
  for (const [k, v] of Object.entries(mix)) {
    if (k === 'battery' || v <= 0) continue;
    add(Object.hasOwn(FUEL_LABELS, k) || k === 'solar' ? (k as Source['key']) : 'other', v);
  }
  const rooftop = rooftopMw(db, row);
  const solarAll = gen.get('solar') ?? 0;
  if (rooftop !== null && row.rooftop_mw === null && isLive(db, row.ts)) {
    // A live row only counts rooftops in solar when its own rooftop figure came with it: add the borrowed one on top.
    if (rooftop > 0) gen.set('rooftop', rooftop);
  } else if (rooftop !== null && solarAll > 0) {
    // Solar already includes rooftops (this row's own figure, or a 30-minute history row): carve them out.
    const roof = Math.min(rooftop, solarAll);
    gen.set('solar', solarAll - roof);
    gen.set('rooftop', roof);
  }
  if ((mix.battery ?? 0) > 0) add('battery', mix.battery);

  const genTotal = [...gen.values()].reduce((x, v) => x + v, 0);
  const sources: Source[] = [];
  let other = 0;
  for (const [key, mw] of gen) {
    if (mw <= 0) continue;
    if (key === 'other' || mw < genTotal * 0.01) other += mw;
    else sources.push({ key, label: sourceLabel(key, rooftop !== null), mw });
  }
  if (other > 0) sources.push({ key: 'other', label: 'Other', mw: other });

  const sinks: Sink[] = [];
  if ((mix.battery ?? 0) < 0) sinks.push({ key: 'battery', label: 'Into big batteries', mw: -mix.battery });
  for (const f of neighbourFlows(db, row.ts)) {
    if (f.mw >= NOTABLE_MW) sources.push({ key: 'import', label: `From ${f.neighbour}`, mw: f.mw, neighbour: f.neighbour });
    else if (f.mw <= -NOTABLE_MW) sinks.push({ key: 'export', label: `To ${f.neighbour}`, mw: -f.mw, neighbour: f.neighbour });
  }
  sources.sort((x, y) => y.mw - x.mw);
  const supplied = sources.reduce((x, s) => x + s.mw, 0) - sinks.reduce((x, s) => x + s.mw, 0);
  sinks.unshift({ key: 'homes', label: 'Homes and businesses', mw: Math.max(0, supplied) });

  return {
    ts: row.ts, stale: now - row.ts > 30 * MIN, sources, sinks,
    switchedOff: switchedOff(db, row.ts), temps: temps(db, now), demandNote: demandNote(db, row), renewShare: a.share,
  };
}

function sourceLabel(key: Source['key'], split: boolean): string {
  if (key === 'solar') return split ? 'Big solar farms' : 'Solar (farms and rooftops)';
  if (key === 'rooftop') return 'Rooftop solar';
  return FUEL_LABELS[key];
}

// Rooftop figures arrive 30–60 minutes late: this row, else the newest in the last hour, else the rooftop forecast.
function rooftopMw(db: DatabaseSync, row: Row): number | null {
  if (row.rooftop_mw !== null) return row.rooftop_mw;
  const recent = db.prepare('SELECT rooftop_mw FROM grid_5m WHERE rooftop_mw IS NOT NULL AND ts BETWEEN ? AND ? ORDER BY ts DESC LIMIT 1')
    .get(row.ts - 60 * MIN, row.ts) as { rooftop_mw: number } | undefined;
  if (recent) return recent.rooftop_mw;
  const forecast = db.prepare('SELECT mw FROM rooftop_30m WHERE slot_end = ?').get(slotStart(row.ts) + HALF) as { mw: number } | undefined;
  return forecast?.mw ?? null;
}

// Live rows come from the 5-minute `fueltech` call, history rows from the 30-minute backfill, which sits on the
// half-hour only and always below the oldest live row. Any off-half-hour row in the hour up to this one means live.
function isLive(db: DatabaseSync, ts: number): boolean {
  return db.prepare('SELECT 1 FROM grid_5m WHERE mix IS NOT NULL AND ts > ? AND ts <= ? AND ts % ? != 0 LIMIT 1').get(ts - 60 * MIN, ts, HALF) !== undefined;
}

// Flows for the grid row's own interval, or the nearest within 15 minutes of it. flows_5m ts is the interval END
// and grid rows are labelled at the START, so the matching flow sits 5 minutes after the row. Positive = into NSW.
function neighbourFlows(db: DatabaseSync, rowTs: number): { neighbour: Neighbour; mw: number }[] {
  const end = rowTs + 5 * MIN;
  const near = db.prepare('SELECT ts FROM flows_5m WHERE ts BETWEEN ? AND ? ORDER BY ABS(ts - ?), ts DESC LIMIT 1')
    .get(end - 15 * MIN, end + 15 * MIN, end) as { ts: number } | undefined;
  if (!near) return [];
  return intoNsw(db.prepare('SELECT ts, id, mw FROM flows_5m WHERE ts = ?').all(near.ts) as Flow[]);
}

// Switched-off figures come from a different file and can sit on a neighbouring row.
function switchedOff(db: DatabaseSync, rowTs: number): Picture['switchedOff'] {
  const r = db.prepare('SELECT curtail_solar, curtail_wind FROM grid_5m WHERE (curtail_solar IS NOT NULL OR curtail_wind IS NOT NULL) AND ts BETWEEN ? AND ? ORDER BY ts DESC LIMIT 1')
    .get(rowTs - 15 * MIN, rowTs + 15 * MIN) as { curtail_solar: number | null; curtail_wind: number | null } | undefined;
  return r ? { solarMw: r.curtail_solar ?? 0, windMw: r.curtail_wind ?? 0 } : null;
}

function temps(db: DatabaseSync, now: number): Picture['temps'] {
  const r = db.prepare('SELECT temp_syd, temp_cbr FROM weather_1h WHERE ts BETWEEN ? AND ? ORDER BY ABS(ts - ?) LIMIT 1')
    .get(now - 2 * 3_600_000, now + 2 * 3_600_000, now) as { temp_syd: number | null; temp_cbr: number | null } | undefined;
  return { sydney: r?.temp_syd ?? null, canberra: r?.temp_cbr ?? null };
}

// Demand against the mean for the same half-hour of the day (NEM time) over the previous 28 days, ±10%.
function demandNote(db: DatabaseSync, row: Row): Picture['demandNote'] {
  if (row.demand === null) return null;
  const nemOffset = 10 * 3_600_000;
  const r = db.prepare('SELECT AVG(demand) AS m FROM grid_5m WHERE demand IS NOT NULL AND ts >= ? AND ts < ? AND CAST(((ts + ?) % ?) / ? AS INTEGER) = ?')
    .get(row.ts - 28 * DAY, row.ts, nemOffset, DAY, HALF, Math.floor(((row.ts + nemOffset) % DAY) / HALF)) as { m: number | null };
  if (!r.m) return null;
  const ratio = row.demand / r.m;
  return ratio > 1.1 ? 'high' : ratio < 0.9 ? 'low' : 'normal';
}

const mwText = (mw: number) => `${(mw >= 100 ? Math.round(mw / 10) * 10 : Math.round(mw)).toLocaleString('en-AU')} MW`;

// At most three sentences: the two biggest fuels, then buying/selling with neighbours, then switched-off solar and wind.
export function summarySentence(p: Picture): string {
  const total = p.sources.reduce((x, s) => x + s.mw, 0);
  const split = p.sources.some((s) => s.key === 'rooftop');
  const named = new Map<string, number>();
  for (const s of p.sources) {
    if (s.key === 'import' || s.key === 'other') continue;
    const name = s.key === 'solar' || s.key === 'rooftop'
      ? (split ? 'solar (big farms and rooftops)' : 'solar (farms and rooftops together)')
      : s.key === 'battery' ? 'big batteries' : s.label.toLowerCase();
    named.set(name, (named.get(name) ?? 0) + s.mw);
  }
  const top = [...named].map(([name, mw]) => ({ name, pct: Math.round((mw / total) * 100) }))
    .filter((t) => t.pct >= 5).sort((x, y) => y.pct - x.pct).slice(0, 2);

  const out: string[] = [];
  const lead = p.stale ? `As of ${fmtTime(p.ts + 5 * MIN)},` : 'Right now';
  if (top.length) {
    const second = top[1] ? ` and ${top[1].name} ${top[1].pct}%` : '';
    out.push(`${lead} ${top[0].name} makes ${top[0].pct}% of NSW's power${second}.`);
  }

  // The first figure gets a homes equivalent, so "MW" always arrives with something people can picture.
  const trade = [
    ...p.sources.filter((s) => s.key === 'import').map((s) => ({ verb: 'buying', dir: 'from', ...s })),
    ...p.sinks.filter((s) => s.key === 'export').map((s) => ({ verb: 'selling', dir: 'to', ...s })),
  ].map((t, i) => `${t.verb} ${mwText(t.mw)} ${t.dir} ${t.neighbour}${i === 0 ? ` (enough for ${homesFor(t.mw)})` : ''}`);
  if (trade.length) out.push(`NSW is ${trade.slice(0, -1).join(', ')}${trade.length > 1 ? ' and ' : ''}${trade.at(-1)}.`);

  const off = p.switchedOff;
  const solar = off && off.solarMw >= NOTABLE_MW ? mwText(off.solarMw) : null;
  const wind = off && off.windMw >= NOTABLE_MW ? mwText(off.windMw) : null;
  const could = solar && wind ? `Solar farms could make another ${solar} and wind farms another ${wind}`
    : solar ? `Solar farms could make another ${solar}` : wind ? `Wind farms could make another ${wind}` : null;
  if (could) out.push(`${could}, but that power is switched off because there's more than the grid needs.`);
  return out.join(' ');
}
