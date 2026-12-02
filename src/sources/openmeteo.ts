// Open-Meteo forecast (free, non-commercial). global_tilted_irradiance is the W/m² mean over the hour ending at `time`.
// Azimuth: 0 = south, 180 = north (north-facing panels in Australia).
import { getJson } from '../http.ts';

export const CANBERRA = { lat: -35.28, lon: 149.13 };

export function parseOpenMeteo(json: unknown): { ts: number; gti: number }[] {
  const h = (json as { hourly?: { time: number[]; global_tilted_irradiance: (number | null)[] } }).hourly;
  if (!h) return [];
  return h.time.flatMap((t, i) => (h.global_tilted_irradiance[i] === null ? [] : [{ ts: t * 1000, gti: h.global_tilted_irradiance[i]! }]));
}

export async function fetchIrradiance(tilt = 20, azimuth = 180): Promise<{ ts: number; gti: number }[]> {
  const q = `latitude=${CANBERRA.lat}&longitude=${CANBERRA.lon}&hourly=global_tilted_irradiance&tilt=${tilt}&azimuth=${azimuth}&timeformat=unixtime&past_days=1&forecast_days=2`;
  return parseOpenMeteo(await getJson(`https://api.open-meteo.com/v1/forecast?${q}`));
}
