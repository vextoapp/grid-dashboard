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
  if (!(me.byd.chargerKw > 0) || !(me.byd.kwhToAdd > 0)) throw new Error(`${path}: byd.chargerKw and byd.kwhToAdd must be above 0`);
  for (const [id, a] of Object.entries(me.appliances ?? {})) {
    if (a.kw !== undefined && !(a.kw > 0)) throw new Error(`${path}: appliances.${id}.kw must be above 0`);
    if (a.hours !== undefined && !(a.hours > 0)) throw new Error(`${path}: appliances.${id}.hours must be above 0`);
  }
  return { ...me, plan: { ...me.plan, home: true } };
}

// For the web server: a broken private file is logged and ignored, so the public site keeps running.
export function loadMeSafe(path?: string, log: (m: string) => void = console.error): Me | null {
  try {
    return loadMe(path);
  } catch (e) {
    log(`me.json ignored: ${(e as Error).message}`);
    return null;
  }
}

// The default appliances with Mohammad's overrides applied (e.g. his dishwasher's real power draw).
export function myAppliances(me: Me): Appliance[] {
  return APPLIANCES.map((a) => ({ ...a, ...(me.appliances?.[a.id] ?? {}) }));
}
