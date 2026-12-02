// Cost of the next kWh an appliance draws in a slot, in c/kWh, for each plan type.
import type { Plan, Slot } from './types.ts';
import { hhmmMinutes, localParts } from '../time.ts';

const within = (m: number, ranges: [string, string][]) => ranges.some(([a, b]) => m >= hhmmMinutes(a) && m < hhmmMinutes(b));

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
      const m = hhmmMinutes(localParts(slot.start).hhmm);
      if (within(m, t.peak)) return t.peakC;
      if (within(m, t.shoulder)) return t.shoulderC;
      return t.offpeakC;
    }
    case 'wholesale':
      // $/MWh ÷ 10 = c/kWh, × 1.1 for GST, plus network and fees.
      return slot.price === null ? null : (slot.price / 10) * 1.1 + plan.networkC;
  }
}
