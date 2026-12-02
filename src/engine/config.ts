// Mohammad's private settings (/etc/grid-dashboard/me.json). The public site works without it.
import { readFileSync } from 'node:fs';
import type { Appliance, Me } from './types.ts';
import { APPLIANCES } from './defaults.ts';

export function loadMe(path = process.env.GRID_ME ?? '/etc/grid-dashboard/me.json'): Me | null {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  const me = JSON.parse(raw) as Me;
  if (!me.plan || !me.byd) throw new Error(`${path}: needs "plan" and "byd"`);
  return { ...me, plan: { ...me.plan, home: true } };
}

// The default appliances with Mohammad's overrides applied (e.g. his dishwasher's real power draw).
export function myAppliances(me: Me): Appliance[] {
  return APPLIANCES.map((a) => ({ ...a, ...(me.appliances?.[a.id] ?? {}) }));
}
