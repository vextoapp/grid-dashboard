// Reads a reader's plan choice from the URL. Anything unknown falls back to a default; numbers are clamped.
import { DISTRIBUTORS, readerPlan, type Distributor } from '../engine/defaults.ts';
import type { Plan, PlanType } from '../engine/types.ts';

export const PLAN_TYPES: Record<PlanType, string> = {
  'flat-solar': 'Flat rate, with solar',
  flat: 'Flat rate, no solar',
  tou: 'Time of use',
  wholesale: 'Wholesale-linked (e.g. Amber)',
  green: 'Greenest only',
};

const clamp = (v: string | null, fallback: number) => {
  const n = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(200, Math.max(0, n)) : fallback;
};

export function readPlanParams(url: URL): { plan: Plan; type: PlanType; distributor: Distributor } {
  const q = url.searchParams;
  const typeParam = q.get('plan') ?? '';
  const distParam = q.get('dist') ?? '';
  const type = (Object.hasOwn(PLAN_TYPES, typeParam) ? typeParam : 'flat-solar') as PlanType;
  const distributor = (Object.hasOwn(DISTRIBUTORS, distParam) ? distParam : 'evoenergy') as Distributor;
  const base = readerPlan(type, distributor);
  const plan = { ...base, flatC: clamp(q.get('rate'), base.flatC), fitC: clamp(q.get('fit'), base.fitC) };
  return { plan, type, distributor };
}
