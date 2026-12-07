// Open Electricity API v4 (CC BY-NC 4.0). Free tier: 500 credits/day, 2 requests/s.
// Timestamps come as ISO with +10:00 (NEM time). Grid values are labelled at the interval start.
import { getJson } from '../http.ts';
import { msToNemIso } from '../time.ts';

export const OE_BASE = process.env.OE_BASE ?? 'https://api.openelectricity.org.au/v4';
const DAY = 86_400_000;
// Storage flows that would double-count the net `battery` group, or aren't generation.
const NOT_GENERATION = new Set(['battery_charging', 'battery_discharging', 'pumps']);

// Rebuilds the same groups the API's own fueltech_group gives (solar includes rooftop), so mix and history stay as they were.
// Battery is net (discharging minus charging, negative while charging); pumps are not generation.
export const FUELTECH_GROUP: Record<string, string> = {
  coal_black: 'coal', coal_brown: 'coal',
  gas_ccgt: 'gas', gas_ocgt: 'gas', gas_recip: 'gas', gas_steam: 'gas', gas_wcmg: 'gas',
  solar_utility: 'solar', solar_rooftop: 'solar', solar_thermal: 'solar',
  wind: 'wind', wind_offshore: 'wind',
  hydro: 'hydro',
  bioenergy_biomass: 'bioenergy', bioenergy_biogas: 'bioenergy',
  distillate: 'distillate',
};
// The API's own net `battery` row would double-count the two flows below.
// Own keys only, so a fueltech like `constructor` from the feed reads as other, not as an Object.prototype member.
const groupOf = (tech: string): string => (Object.hasOwn(FUELTECH_GROUP, tech) ? FUELTECH_GROUP[tech] : 'other');
const SKIP_FUELTECH = new Set(['battery', 'pumps']);
const warnedFueltech = new Set<string>();

export type GridRow = {
  ts: number; price: number | null; demand: number | null; mix: Record<string, number>; emissionsT: number | null;
  rooftopMw: number | null; curtailSolarMw: number | null; curtailWindMw: number | null;
};
type OeData = { mix: Record<string, number>; emissionsT: number | null; rooftopMw: number | null };
type OeMarket = { price: number | null; demand: number | null; curtailSolarMw: number | null; curtailWindMw: number | null };
type Series = { metric: string; results: { columns: Record<string, string>; data: [string, number | null][] }[] };

const seriesOf = (json: unknown): Series[] => (json as { data?: Series[] }).data ?? [];

// Reads either grouping: `fueltech_group` (backfill) or `fueltech` (live, which separates rooftop solar).
export function parseOeData(json: unknown): Map<number, OeData> {
  const out = new Map<number, OeData>();
  const at = (ts: number) => out.get(ts) ?? out.set(ts, { mix: {}, emissionsT: null, rooftopMw: null }).get(ts)!;
  for (const s of seriesOf(json)) {
    for (const r of s.results) {
      const tech = r.columns.fueltech;
      const group = r.columns.fueltech_group;
      for (const [iso, v] of r.data) {
        if (v === null) continue;
        const row = at(Date.parse(iso));
        // Emissions count only the rows power counts as generation, so storage is never counted twice.
        if (s.metric === 'emissions') {
          const generation = tech === undefined ? !NOT_GENERATION.has(group) : tech !== 'battery_charging' && !SKIP_FUELTECH.has(tech);
          if (generation) row.emissionsT = (row.emissionsT ?? 0) + v;
        }
        if (s.metric !== 'power') continue;
        if (tech === undefined) {
          if (!NOT_GENERATION.has(group)) row.mix[group] = v;
        } else if (tech === 'battery_discharging') row.mix.battery = (row.mix.battery ?? 0) + v;
        else if (tech === 'battery_charging') row.mix.battery = (row.mix.battery ?? 0) - v;
        else if (!SKIP_FUELTECH.has(tech)) {
          const g = groupOf(tech);
          if (g === 'other' && !warnedFueltech.has(tech)) {
            warnedFueltech.add(tech);
            console.warn(`Open Electricity: unknown fueltech "${tech}" counted as other`);
          }
          row.mix[g] = (row.mix[g] ?? 0) + v;
          if (tech === 'solar_rooftop') row.rooftopMw = v;
        }
      }
    }
  }
  return out;
}

const MARKET_FIELD: Record<string, keyof OeMarket> = {
  price: 'price', demand: 'demand', curtailment_solar_utility: 'curtailSolarMw', curtailment_wind: 'curtailWindMw',
};

export function parseOeMarket(json: unknown): Map<number, OeMarket> {
  const out = new Map<number, OeMarket>();
  for (const s of seriesOf(json)) {
    const field = MARKET_FIELD[s.metric];
    if (!field) continue;
    for (const r of s.results) {
      for (const [iso, v] of r.data) {
        const ts = Date.parse(iso);
        const row = out.get(ts) ?? out.set(ts, { price: null, demand: null, curtailSolarMw: null, curtailWindMw: null }).get(ts)!;
        row[field] = v;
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
async function fetchDataAndMarket(common: string, key: string, grouping: string): Promise<{ data: ReturnType<typeof parseOeData>; market: ReturnType<typeof parseOeMarket> }> {
  const data = parseOeData(await getJson(`${OE_BASE}/data/network/NEM?metrics=power&metrics=emissions&secondary_grouping=${grouping}&${common}`, auth(key)));
  const market = parseOeMarket(await getJson(`${OE_BASE}/market/network/NEM?metrics=price&metrics=demand&${common}`, auth(key)));
  return { data, market };
}

// Two calls: generation + emissions by fuel group, then price + demand. 5-minute data is limited to 8 days per call.
export async function fetchGrid(sinceMs: number, key: string, now = Date.now()): Promise<GridRow[]> {
  const start = msToNemIso(Math.max(sinceMs, now - 7 * DAY));
  const common = `interval=5m&network_region=NSW1&primary_grouping=network_region&date_start=${start}`;
  const { data, market } = await fetchDataAndMarket(common, key, 'fueltech');
  const stamps = [...new Set([...data.keys(), ...market.keys()])].sort((a, b) => a - b);
  return stamps.map((ts) => ({
    ts,
    price: market.get(ts)?.price ?? null,
    demand: market.get(ts)?.demand ?? null,
    mix: data.get(ts)?.mix ?? {},
    emissionsT: data.get(ts)?.emissionsT ?? null,
    rooftopMw: data.get(ts)?.rooftopMw ?? null,
    // Not requested from the market call yet (credit cost unconfirmed); null here never overwrites a stored value.
    curtailSolarMw: market.get(ts)?.curtailSolarMw ?? null,
    curtailWindMw: market.get(ts)?.curtailWindMw ?? null,
  }));
}

export async function fetchRooftopForecast(key: string, now = Date.now()): Promise<{ slotEnd: number; mw: number }[]> {
  const q = `metrics=solar_rooftop_forecast&interval=30m&network_region=NSW1&primary_grouping=network_region&date_start=${msToNemIso(now - 3_600_000)}&date_end=${msToNemIso(now + 2 * DAY)}`;
  return parseOeRooftop(await getJson(`${OE_BASE}/market/network/NEM?${q}`, auth(key)));
}

// Backfill: 30-minute history in chunks (Community limit is 16 days per 30m call).
export async function fetchGrid30m(fromMs: number, toMs: number, key: string): Promise<GridRow[]> {
  const common = `interval=30m&network_region=NSW1&primary_grouping=network_region&date_start=${msToNemIso(fromMs)}&date_end=${msToNemIso(toMs)}`;
  const { data, market } = await fetchDataAndMarket(common, key, 'fueltech_group');
  return [...data.keys()].sort((a, b) => a - b).map((ts) => ({
    ts, price: market.get(ts)?.price ?? null, demand: market.get(ts)?.demand ?? null, mix: data.get(ts)!.mix, emissionsT: data.get(ts)!.emissionsT,
    rooftopMw: null, curtailSolarMw: null, curtailWindMw: null,
  }));
}

export type Facility = { code: string; name: string; fuel: string; lat: number; lng: number; capacityMw: number; duids: string[] };
type OeUnit = { code: string; fueltech_id: string | null; status_id?: string | null; dispatch_type?: string | null; capacity_registered: number | null; capacity_maximum?: number | null };
type OeFacility = { code: string; name: string; location: { lat: number; lng: number } | null; units?: OeUnit[] };

// Map groups: batteries (either direction) are `battery`, pumped hydro is `hydro`, rooftop never appears as a facility.
const facilityGroup = (tech: string | null): string =>
  !tech ? 'other' : tech.startsWith('battery') ? 'battery' : tech === 'pumps' ? 'hydro' : groupOf(tech);

// Only operating units that generate count: retired units are gone, and pumps and battery charging are loads
// (their consumption must not add to a station's output or capacity).
const generates = (u: OeUnit): boolean =>
  (u.status_id ?? 'operating') === 'operating' && u.dispatch_type !== 'LOAD' && u.fueltech_id !== 'pumps' && u.fueltech_id !== 'battery_charging';

// The most a unit can send to the grid: its registered size, capped by its maximum (solar farms and batteries register more than they can export).
const gridMw = (u: OeUnit): number => Math.min(u.capacity_registered ?? 0, u.capacity_maximum ?? Infinity);

// One entry per power station that has a numeric location; its fuel is that of its largest generating unit.
// A code seen before is skipped (the first one wins), since the table is keyed on it.
export function parseOeFacilities(json: unknown): Facility[] {
  const out: Facility[] = [];
  const seen = new Set<string>();
  for (const f of (json as { data?: OeFacility[] }).data ?? []) {
    const all = f.units ?? [];
    // A battery is listed as one bidirectional unit plus its discharging and charging halves; count it once.
    const hasBattery = all.some((u) => u.fueltech_id === 'battery');
    const units = all.filter((u) => generates(u) && !(hasBattery && u.fueltech_id === 'battery_discharging'));
    if (!Number.isFinite(f.location?.lat) || !Number.isFinite(f.location?.lng) || !units.length || seen.has(f.code)) continue;
    seen.add(f.code);
    const largest = units.reduce((a, b) => ((b.capacity_registered ?? 0) > (a.capacity_registered ?? 0) ? b : a));
    out.push({
      code: f.code, name: f.name, fuel: facilityGroup(largest.fueltech_id), lat: f.location!.lat, lng: f.location!.lng,
      capacityMw: units.reduce((n, x) => n + gridMw(x), 0), duids: units.map((x) => x.code),
    });
  }
  return out;
}

export async function fetchFacilities(key: string): Promise<Facility[]> {
  return parseOeFacilities(await getJson(`${OE_BASE}/facilities/?network_region=NSW1&status_id=operating`, auth(key)));
}
