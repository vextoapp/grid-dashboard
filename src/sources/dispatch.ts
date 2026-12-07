// AEMO NEMWeb live dispatch, one small zip every 5 minutes:
//  - DispatchIS: metered flow on each interconnector, and NSW1's solar and wind "could make" vs "dispatched" (for switched-off MW)
//  - Dispatch_SCADA: output of every power station unit (DUID)
// SETTLEMENTDATE is the interval END in NEM time (UTC+10). flows_5m and unit_now keep it as-is (period end);
// only the switched-off figure is re-keyed to the interval START, to land on the same grid_5m row as Open Electricity's data.
import { getBuffer, getText } from '../http.ts';
import { nemToMs } from '../time.ts';
import { scanMmsZipStream, type Filter, type Tables } from '../mms.ts';
import { parseNemwebIndex } from './aemo.ts';

const IS_DIR = 'https://nemweb.com.au/Reports/Current/DispatchIS_Reports/';
const SCADA_DIR = 'https://nemweb.com.au/Reports/Current/Dispatch_SCADA/';
const INTERVAL = 5 * 60_000;

export type Neighbour = 'Queensland' | 'Victoria' | 'South Australia';
export type Flow = { ts: number; id: string; mw: number };
export type UnitOutput = { ts: number; duid: string; mw: number };

// Interconnector ids as AEMO reports them. A positive flow runs from the first region named to the second, so
// when NSW is the "from" end, a positive flow leaves NSW. N-Q-MNSP1 is Terranora, a second NSW-Queensland link.
export const INTERCONNECTORS: Record<string, { neighbour: Neighbour; nswIsFrom: boolean }> = {
  'NSW1-QLD1': { neighbour: 'Queensland', nswIsFrom: true },
  'N-Q-MNSP1': { neighbour: 'Queensland', nswIsFrom: true },
  'VIC1-NSW1': { neighbour: 'Victoria', nswIsFrom: false },
  'NSW1-SA1': { neighbour: 'South Australia', nswIsFrom: true },
};

// Own keys only: an id like `constructor` from the feed must not match Object.prototype.
export const isKnownLink = (id: string): boolean => Object.hasOwn(INTERCONNECTORS, id);
const touchesNsw = (id: string) => isKnownLink(id) || id.includes('NSW');
const noIntervention = (r: Record<string, string>) => r.INTERVENTION === '0';

export const WANT_DISPATCHIS: Record<string, Filter> = {
  'DISPATCH,INTERCONNECTORRES': (r) => noIntervention(r) && touchesNsw(r.INTERCONNECTORID),
  'DISPATCH,REGIONSUM': (r) => noIntervention(r) && r.REGIONID === 'NSW1',
};
export const WANT_SCADA: Record<string, Filter> = {
  // The report has no region column, so every unit is kept (a few hundred small rows); the map picks out NSW's by DUID.
  'DISPATCH,UNIT_SCADA': (r) => r.SCADAVALUE !== '',
};

export function parseInterconnectors(t: Tables): Flow[] {
  return t['DISPATCH,INTERCONNECTORRES']
    .filter((r) => r.METEREDMWFLOW !== '')
    .map((r) => ({ ts: nemToMs(r.SETTLEMENTDATE), id: r.INTERCONNECTORID, mw: Number(r.METEREDMWFLOW) }));
}

// Flow into NSW per neighbour, positive = into NSW. Links this code does not know are left out (see unknownNswLinks).
export function intoNsw(rows: Flow[]): { neighbour: Neighbour; mw: number }[] {
  const sums = new Map<Neighbour, number>();
  for (const r of rows) {
    if (!isKnownLink(r.id)) continue;
    const link = INTERCONNECTORS[r.id];
    sums.set(link.neighbour, (sums.get(link.neighbour) ?? 0) + (link.nswIsFrom ? -r.mw : r.mw));
  }
  return [...sums].map(([neighbour, mw]) => ({ neighbour, mw }));
}

export const unknownNswLinks = (rows: Flow[]): string[] => [...new Set(rows.map((r) => r.id))].filter((id) => !isKnownLink(id));

// Solar and wind that could have run but were switched off: what was available minus what dispatch asked for.
// ts is the interval START (SETTLEMENTDATE less 5 minutes), the way grid_5m rows are labelled.
export function parseCurtailment(t: Tables): { ts: number; solarMw: number; windMw: number } | undefined {
  const r = t['DISPATCH,REGIONSUM'][0];
  if (!r || [r.SS_SOLAR_UIGF, r.SS_SOLAR_CLEAREDMW, r.SS_WIND_UIGF, r.SS_WIND_CLEAREDMW].some((v) => v === undefined || v === '')) return undefined;
  const off = (could: string, did: string) => Math.max(0, Number(could) - Number(did));
  return { ts: nemToMs(r.SETTLEMENTDATE) - INTERVAL, solarMw: off(r.SS_SOLAR_UIGF, r.SS_SOLAR_CLEAREDMW), windMw: off(r.SS_WIND_UIGF, r.SS_WIND_CLEAREDMW) };
}

export function parseScada(t: Tables): UnitOutput[] {
  return t['DISPATCH,UNIT_SCADA'].map((r) => ({ ts: nemToMs(r.SETTLEMENTDATE), duid: r.DUID, mw: Number(r.SCADAVALUE) }));
}

async function newestZip(dir: string, prefix: string): Promise<Buffer> {
  const latest = parseNemwebIndex(await getText(dir), dir).filter((u) => u.includes(prefix)).at(-1);
  if (!latest) throw new Error(`No ${prefix} file listed`);
  return getBuffer(latest);
}

export async function fetchDispatch(): Promise<{ flows: Flow[]; units: UnitOutput[]; curtail?: { ts: number; solarMw: number; windMw: number } }> {
  const is = await scanMmsZipStream(await newestZip(IS_DIR, 'PUBLIC_DISPATCHIS_'), WANT_DISPATCHIS);
  const scada = await scanMmsZipStream(await newestZip(SCADA_DIR, 'PUBLIC_DISPATCHSCADA_'), WANT_SCADA);
  return { flows: parseInterconnectors(is), units: parseScada(scada), curtail: parseCurtailment(is) };
}
