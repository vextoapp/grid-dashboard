// Cost of the next kWh an appliance draws in a slot, in c/kWh, for each plan type.
import type { Plan, Slot } from './types.ts';
import { localParts } from '../time.ts';

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const within = (m: number, ranges: [string, string][]) => ranges.some(([a, b]) => m >= minutes(a) && m < minutes(b));

export function costC(plan: Plan, slot: Slot, loadKw: number): number | null {
  switch (plan.type) {
    case 'green':
      return null;
    case 'flat':
      return plan.flatC;
    case 'flat-solar': {
      // Solar covers the house first, then the appliance. Covered kWh cost the feed-in we give up.
      // Simplification: the 7c feed-in applies all day (many plans pay less past a daily export cap).
      const covered = Math.min(loadKw, Math.max(0, slot.solarKw - plan.baseLoadKw));
      return (covered * plan.fitC + (loadKw - covered) * plan.flatC) / loadKw;
    }
    case 'tou': {
      const t = plan.tou!;
      const m = minutes(localParts(slot.start).hhmm);
      return within(m, t.peak) ? t.peakC : within(m, t.shoulder) ? t.shoulderC : t.offpeakC;
    }
    case 'wholesale':
      // $/MWh ÷ 10 = c/kWh, × 1.1 for GST, plus network and fees.
      return slot.price === null ? null : (slot.price / 10) * 1.1 + plan.networkC;
  }
}
