// Finds the best and worst run window for an appliance in the next 24 hours, and the verdict for "now".
import type { Appliance, Live, Me, Plan, Slot, Verdict, Window } from './types.ts';
import { costC } from './tariffs.ts';
import { localParts } from '../time.ts';

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const ranksByEmissions = (plan: Plan) => plan.type === 'flat' || plan.type === 'green';

function allowed(slot: Slot, a: Appliance): boolean {
  const m = minutes(localParts(slot.start).hhmm);
  const e = minutes(a.earliest);
  const l = minutes(a.latest);
  return e < l ? m >= e && m + 30 <= l : m >= e || m + 30 <= l;
}

function windows(slots: Slot[], a: Appliance, plan: Plan): (Window & { score: number; tie: number })[] {
  const n = Math.ceil(a.hours * 2);
  const out: (Window & { score: number; tie: number })[] = [];
  for (let i = 0; i + n <= slots.length; i++) {
    const block = slots.slice(i, i + n);
    if (!block.every((s) => allowed(s, a))) continue;
    const costs = block.map((s) => costC(plan, s, a.kw));
    const cost = costs.every((c) => c !== null) ? (costs as number[]).reduce((x, c) => x + c, 0) / n : null;
    const g = block.reduce((x, s) => x + s.gKwh, 0) / n;
    out.push({
      start: block[0].start, end: block[n - 1].end, costC: cost, gKwh: g, typical: block.some((s) => s.typical),
      score: ranksByEmissions(plan) || cost === null ? g : cost, tie: g,
    });
  }
  return out;
}

const strip = ({ score: _s, tie: _t, ...w }: Window & { score: number; tie: number }): Window => w;

export function bestWindow(slots: Slot[], a: Appliance, plan: Plan): Window | null {
  const w = windows(slots, a, plan).sort((x, y) => x.score - y.score || x.tie - y.tie)[0];
  return w ? strip(w) : null;
}

export function worstWindow(slots: Slot[], a: Appliance, plan: Plan): Window | null {
  const w = windows(slots, a, plan).sort((x, y) => y.score - x.score || y.tie - x.tie)[0];
  return w ? strip(w) : null;
}

// Where "now" ranks among the next 24 hours: cheapest third is good, dearest third is poor.
export function verdictNow(slots: Slot[], plan: Plan, loadKw: number, live: Live | null): Verdict {
  if (!live || slots.length === 0) return 'unknown';
  const score = (s: Slot) => (ranksByEmissions(plan) ? s.gKwh : (costC(plan, s, loadKw) ?? s.gKwh));
  const now = score(slots[0]);
  const below = slots.filter((s) => score(s) < now).length / slots.length;
  return below < 1 / 3 ? 'good' : below >= 2 / 3 ? 'poor' : 'okay';
}

// The BYD on a power point: hours from the energy to add. Away days (car at work) can only charge overnight.
export function bydAppliance(me: Pick<Me, 'byd'>, weekday: number): Appliance {
  const away = me.byd.away.includes(weekday);
  return {
    id: 'byd', label: 'BYD charging', kw: me.byd.chargerKw, hours: me.byd.kwhToAdd / me.byd.chargerKw,
    earliest: away ? '18:00' : '00:00', latest: away ? '07:00' : '24:00', kind: 'charge',
  };
}
