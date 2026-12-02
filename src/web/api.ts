// /api/now.json: the same view the page shows, for the WattsWeekly card or anyone else (non-commercial).
import { ATTRIBUTION } from './html.ts';
import type { HomeView } from './page-home.ts';

export function nowJson(v: HomeView): object {
  return {
    generatedAt: new Date(v.generatedAt).toISOString(),
    attribution: ATTRIBUTION,
    licence: 'CC BY-NC 4.0 (non-commercial use only)',
    plan: v.type,
    distributor: v.distributor,
    live: v.live,
    verdict: v.verdict,
    windows: v.windows.map((w) => ({ appliance: w.appliance.id, label: w.appliance.label, best: w.best, worst: w.worst })),
    slots: v.slots,
  };
}
