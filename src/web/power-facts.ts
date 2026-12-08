// Up to four big facts shown beside the power card: the biggest source, batteries, the largest trade, and switched-off farms.
import { mwText } from './html.ts';
import { homesFor, type Picture } from '../engine/picture.ts';

const BIG_MW = 100;

function factName(s: Picture['sources'][number]): string {
  switch (s.key) {
    case 'solar':
    case 'rooftop':
      return 'solar';
    case 'battery':
      return 'big batteries';
    default:
      return s.label.toLowerCase();
  }
}

export function powerFacts(p: Picture): { big: string; line: string }[] {
  const out: { big: string; line: string }[] = [];
  const total = p.sources.reduce((a, s) => a + s.mw, 0);

  const cands = new Map<string, number>();
  for (const s of p.sources) {
    if (s.key === 'import' || s.key === 'other') continue;
    const name = factName(s);
    cands.set(name, (cands.get(name) ?? 0) + s.mw);
  }
  let top: [string, number] | null = null;
  for (const c of cands) if (!top || c[1] > top[1]) top = c;
  if (top && total > 0) {
    const together = top[0] === 'solar' && p.sources.some((s) => s.key === 'rooftop');
    out.push({ big: `${Math.round((top[1] / total) * 100)}% ${top[0]}`, line: together ? 'big farms and rooftops together' : 'of NSW\'s power' });
  }

  const charging = p.sinks.find((s) => s.key === 'battery');
  const supplying = p.sources.find((s) => s.key === 'battery');
  if (charging && charging.mw >= BIG_MW) out.push({ big: mwText(charging.mw), line: 'into big batteries' });
  else if (supplying && supplying.mw >= BIG_MW) out.push({ big: mwText(supplying.mw), line: 'from big batteries' });

  const trades = [
    ...p.sources.filter((s) => s.key === 'import').map((s) => ({ mw: s.mw, verb: 'buying from', n: s.neighbour })),
    ...p.sinks.filter((s) => s.key === 'export').map((s) => ({ mw: s.mw, verb: 'selling to', n: s.neighbour })),
  ].sort((a, b) => b.mw - a.mw);
  if (trades[0] && trades[0].mw >= BIG_MW) out.push({ big: mwText(trades[0].mw), line: `${trades[0].verb} ${trades[0].n}, enough for ${homesFor(trades[0].mw)}` });

  const off = p.switchedOff ? p.switchedOff.solarMw + p.switchedOff.windMw : 0;
  if (off >= BIG_MW) out.push({ big: mwText(off), line: 'of solar and wind switched off: more than the grid needs' });
  return out;
}
