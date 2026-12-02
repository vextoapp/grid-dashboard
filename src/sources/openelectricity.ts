// Open Electricity API v4 (CC BY-NC 4.0). Free tier: 500 credits/day, 2 requests/s.
// Timestamps come as ISO with +10:00 (NEM time). Grid values are labelled at the interval start.
import { getJson } from '../http.ts';
import { msToNemIso } from '../time.ts';

export const OE_BASE = process.env.OE_BASE ?? 'https://api.openelectricity.org.au/v4';
const DAY = 86_400_000;
// Storage flows that would double-count the net `battery` group, or aren't generation.
const NOT_GENERATION = new Set(['battery_charging', 'battery_discharging', 'pumps']);

export type GridRow = { ts: number; price: number | null; demand: number | null; mix: Record<string, number>; emissionsT: number | null };
type Series = { metric: string; results: { columns: Record<string, string>; data: [string, number | null][] }[] };

const seriesOf = (json: unknown): Series[] => (json as { data?: Series[] }).data ?? [];

export function parseOeData(json: unknown): Map<number, { mix: Record<string, number>; emissionsT: number | null }> {
  const out = new Map<number, { mix: Record<string, number>; emissionsT: number | null }>();
  const at = (ts: number) => out.get(ts) ?? out.set(ts, { mix: {}, emissionsT: null }).get(ts)!;
  for (const s of seriesOf(json)) {
    for (const r of s.results) {
      const group = r.columns.fueltech_group;
      for (const [iso, v] of r.data) {
        if (v === null) continue;
        const row = at(Date.parse(iso));
        if (s.metric === 'power' && !NOT_GENERATION.has(group)) row.mix[group] = v;
        if (s.metric === 'emissions') row.emissionsT = (row.emissionsT ?? 0) + v;
      }
    }
  }
  return out;
}

export function parseOeMarket(json: unknown): Map<number, { price: number | null; demand: number | null }> {
  const out = new Map<number, { price: number | null; demand: number | null }>();
  for (const s of seriesOf(json)) {
    if (s.metric !== 'price' && s.metric !== 'demand') continue;
    for (const r of s.results) {
      for (const [iso, v] of r.data) {
        const ts = Date.parse(iso);
        const row = out.get(ts) ?? out.set(ts, { price: null, demand: null }).get(ts)!;
        row[s.metric] = v;
      }
    }
  }
  return out;
}

// 30-minute rooftop solar forecast. Labels are period starts; we store period ends.
export function parseOeRooftop(json: unknown): { slotEnd: number; mw: number }[] {
  const out: { slotEnd: number; mw: number }[] = [];
  for (const s of seriesOf(json)) {
    if (s.metric !== 'solar_rooftop_forecast') continue;
    for (const r of s.results) for (const [iso, v] of r.data) if (v !== null) out.push({ slotEnd: Date.parse(iso) + 1_800_000, mw: v });
  }
  return out.sort((a, b) => a.slotEnd - b.slotEnd);
}

const auth = (key: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {});

// Generation + emissions by fuel group, then price + demand, for the same query window.
async function fetchDataAndMarket(common: string, key: string): Promise<{ data: ReturnType<typeof parseOeData>; market: ReturnType<typeof parseOeMarket> }> {
  const data = parseOeData(await getJson(`${OE_BASE}/data/network/NEM?metrics=power&metrics=emissions&secondary_grouping=fueltech_group&${common}`, auth(key)));
  const market = parseOeMarket(await getJson(`${OE_BASE}/market/network/NEM?metrics=price&metrics=demand&${common}`, auth(key)));
  return { data, market };
}

// Two calls: generation + emissions by fuel group, then price + demand. 5-minute data is limited to 8 days per call.
export async function fetchGrid(sinceMs: number, key: string, now = Date.now()): Promise<GridRow[]> {
  const start = msToNemIso(Math.max(sinceMs, now - 7 * DAY));
  const common = `interval=5m&network_region=NSW1&primary_grouping=network_region&date_start=${start}`;
  const { data, market } = await fetchDataAndMarket(common, key);
  const stamps = [...new Set([...data.keys(), ...market.keys()])].sort((a, b) => a - b);
  return stamps.map((ts) => ({
    ts,
    price: market.get(ts)?.price ?? null,
    demand: market.get(ts)?.demand ?? null,
    mix: data.get(ts)?.mix ?? {},
    emissionsT: data.get(ts)?.emissionsT ?? null,
  }));
}

export async function fetchRooftopForecast(key: string, now = Date.now()): Promise<{ slotEnd: number; mw: number }[]> {
  const q = `metrics=solar_rooftop_forecast&interval=30m&network_region=NSW1&primary_grouping=network_region&date_start=${msToNemIso(now - 3_600_000)}&date_end=${msToNemIso(now + 2 * DAY)}`;
  return parseOeRooftop(await getJson(`${OE_BASE}/market/network/NEM?${q}`, auth(key)));
}

// Backfill: 30-minute history in chunks (Community limit is 16 days per 30m call).
export async function fetchGrid30m(fromMs: number, toMs: number, key: string): Promise<GridRow[]> {
  const common = `interval=30m&network_region=NSW1&primary_grouping=network_region&date_start=${msToNemIso(fromMs)}&date_end=${msToNemIso(toMs)}`;
  const { data, market } = await fetchDataAndMarket(common, key);
  return [...data.keys()].sort((a, b) => a - b).map((ts) => ({
    ts, price: market.get(ts)?.price ?? null, demand: market.get(ts)?.demand ?? null, mix: data.get(ts)!.mix, emissionsT: data.get(ts)!.emissionsT,
  }));
}
