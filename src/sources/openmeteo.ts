// Open-Meteo forecast (free, non-commercial). global_tilted_irradiance is the W/m² mean over the hour ending at `time`.
// Azimuth: 0 = south, 180 = north (north-facing panels in Australia).
import { getJson } from '../http.ts';

export const CANBERRA = { lat: -35.28, lon: 149.13 };

export const SYDNEY = { lat: -33.87, lon: 151.21 };

type Hourly = { time: number[]; global_tilted_irradiance?: (number | null)[]; temperature_2m?: (number | null)[] };
const hourlyOf = (json: unknown) => (json as { hourly?: Hourly } | null)?.hourly;

export function parseOpenMeteo(json: unknown): { ts: number; gti: number; temp: number | null }[] {
  const h = hourlyOf(json);
  if (!h?.global_tilted_irradiance) return [];
  const g = h.global_tilted_irradiance;
  return h.time.flatMap((t, i) => (g[i] === null ? [] : [{ ts: t * 1000, gti: g[i]!, temp: h.temperature_2m?.[i] ?? null }]));
}

// Canberra rows (irradiance + temperature) joined with Sydney temperature by hour. Sydney missing or failed: tempSyd null.
export function mergeWeather(cbr: { ts: number; gti: number; temp: number | null }[], sydJson: unknown) {
  const h = hourlyOf(sydJson);
  const syd = new Map<number, number | null>(h ? h.time.map((t, i) => [t * 1000, h.temperature_2m?.[i] ?? null]) : []);
  return cbr.map((r) => ({ ts: r.ts, gti: r.gti, tempCbr: r.temp, tempSyd: syd.get(r.ts) ?? null }));
}

export async function fetchWeather(tilt = 20, azimuth = 180): Promise<{ ts: number; gti: number; tempCbr: number | null; tempSyd: number | null }[]> {
  const range = 'timeformat=unixtime&past_days=1&forecast_days=2';
  const cbr = parseOpenMeteo(await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${CANBERRA.lat}&longitude=${CANBERRA.lon}&hourly=global_tilted_irradiance,temperature_2m&tilt=${tilt}&azimuth=${azimuth}&${range}`));
  let syd: unknown = null;
  try {
    syd = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${SYDNEY.lat}&longitude=${SYDNEY.lon}&hourly=temperature_2m&${range}`);
  } catch { /* Sydney is optional: keep Canberra rows with tempSyd null */ }
  return mergeWeather(cbr, syd);
}
