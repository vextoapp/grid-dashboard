// AEMO NEMWeb pre-dispatch: half-hourly regional forecasts to the end of the next trading day (04:00 NEM time).
// A new zip every 30 minutes; one 12 MB CSV inside. DATETIME is the period end, in NEM time.
import { getBuffer, getText } from '../http.ts';
import { nemToMs } from '../time.ts';
import { scanMms, scanMmsZipStream } from '../mms.ts';

const DIR = 'https://nemweb.com.au/Reports/Current/PredispatchIS_Reports/';
export type ForecastRow = { slotEnd: number; price: number; demand: number; solarMw: number; windMw: number };

// Zip links on an index page, resolved against the index's own address. Only https links on nemweb.com.au are kept:
// the page is third-party HTML, so a link elsewhere (or over plain http) is never followed.
export function parseNemwebIndex(html: string, dir: string): string[] {
  const links: string[] = [];
  for (const m of html.matchAll(/href="([^"]+\.zip)"/gi)) {
    const u = URL.parse(m[1], dir);
    if (u?.protocol === 'https:' && u.host === 'nemweb.com.au') links.push(u.href);
  }
  return [...new Set(links)].sort();
}

const nsw = (r: Record<string, string>) => r.REGIONID === 'NSW1' && r.INTERVENTION === '0';
const WANT = { 'PREDISPATCH,REGION_PRICES': nsw, 'PREDISPATCH,REGION_SOLUTION': nsw };

export const parsePredispatch = (csv: Buffer): ForecastRow[] => toRows(scanMms(csv, WANT));
export const parsePredispatchZip = async (zip: Buffer): Promise<ForecastRow[]> => toRows(await scanMmsZipStream(zip, WANT));

function toRows(t: Record<string, Record<string, string>[]>): ForecastRow[] {
  const solution = new Map(t['PREDISPATCH,REGION_SOLUTION'].map((r) => [r.DATETIME, r]));
  const num = (s: string | undefined) => (s ? Number(s) : 0);
  const rows: ForecastRow[] = [];
  for (const p of t['PREDISPATCH,REGION_PRICES']) {
    const s = solution.get(p.DATETIME);
    if (!s || !p.RRP || !s.TOTALDEMAND) continue; // an empty field would read as a free half-hour
    rows.push({ slotEnd: nemToMs(p.DATETIME), price: num(p.RRP), demand: num(s.TOTALDEMAND), solarMw: num(s.SS_SOLAR_UIGF), windMw: num(s.SS_WIND_UIGF) });
  }
  return rows.sort((a, b) => a.slotEnd - b.slotEnd);
}

export async function fetchPredispatch(): Promise<ForecastRow[]> {
  const latest = parseNemwebIndex(await getText(DIR), DIR).filter((u) => /PUBLIC_PREDISPATCHIS_/.test(u)).at(-1);
  if (!latest) throw new Error('No pre-dispatch file listed');
  return parsePredispatchZip(await getBuffer(latest));
}
