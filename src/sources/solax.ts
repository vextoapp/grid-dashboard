// SolaX Cloud API V2 realtime data. Power in W, energy in kWh (from the V2 doc's examples).
// uploadTime has no zone; read as Canberra local time (check against the first live reading).
import { postJson } from '../http.ts';
import { localMs } from '../time.ts';

export type HomeRow = { ts: number; pvW: number; feedinW: number; yieldToday: number; feedinTotal: number; consumeTotal: number };

export function parseSolax(json: unknown): HomeRow | null {
  const j = json as { success?: boolean; code?: number; result?: Record<string, unknown> };
  const r = j.result;
  if (!j.success || j.code !== 0 || !r || typeof r.uploadTime !== 'string') return null;
  const [date, time] = r.uploadTime.split(' ');
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  return {
    ts: localMs(date, time.slice(0, 5)),
    pvW: n(r.acpower),
    feedinW: n(r.feedinpower),
    yieldToday: n(r.yieldtoday),
    feedinTotal: n(r.feedinenergy),
    consumeTotal: n(r.consumeenergy),
  };
}

export async function fetchSolax(base: string, token: string, wifiSn: string): Promise<HomeRow | null> {
  return parseSolax(await postJson(`${base}/api/v2/dataAccess/realtimeInfo/get`, { wifiSn }, { tokenId: token }));
}
