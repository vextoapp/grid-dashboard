import { fmtTime } from '../time.ts';
import { costC } from '../engine/tariffs.ts';
import { rankFor, type HomeView } from './page-home.ts';

// One plain-text sentence on how long the good stretch lasts. '' when there is nothing useful to say.
export function answerSentence(v: HomeView): string {
  if (!v.slots.length || v.verdict === 'unknown') return '';
  const emission = v.plan.type === 'flat' || v.plan.type === 'green';
  // An unpriced slot would be ranked in g/kWh among c/kWh figures.
  if (!emission && v.slots.some((s) => costC(v.plan, s, 2) === null)) return '';
  const rank = rankFor(v.plan);
  const r = v.slots.map(rank);
  const lo = Math.min(...r);
  const hi = Math.max(...r);
  if (hi === lo) return '';
  const cut = lo + (hi - lo) / 3;
  const good = r.map((x) => x <= cut);

  // Runs of consecutive good slots, as [first, last] indexes.
  const runs: Array<[number, number]> = [];
  for (let i = 0; i < good.length; i++) {
    if (!good[i]) continue;
    let j = i;
    while (j + 1 < good.length && good[j + 1]) j++;
    runs.push([i, j]);
    i = j;
  }

  const best = emission ? 'Cleanest' : 'Cheapest';
  const worse = emission ? 'dirtier' : 'dearer';
  const last = v.slots.length - 1;
  const typ = (...idx: number[]) => (idx.some((i) => v.slots[i].typical) ? ' (typical pattern)' : '');

  if (v.verdict === 'good') {
    if (!good[0]) return '';
    const [, end] = runs[0];
    if (end === last) return '';
    let s = `${best} until ${fmtTime(v.slots[end].end)}${typ(end)}.`;
    const next = runs[1];
    if (next) s += ` Then ${worse} until about ${fmtTime(v.slots[next[0]].start)}${typ(next[0])}.`;
    return s;
  }

  const x = v.windows.find((w) => w.best)?.best?.start;
  if (x === undefined) return '';
  const at = v.slots.findIndex((s) => s.start <= x && x < s.end);
  if (at < 0 || !good[at]) return '';
  const run = runs.find(([a, b]) => a <= at && at <= b)!;
  if (run[1] === last) return '';
  return `That stretch runs to ${fmtTime(v.slots[run[1]].end)}${typ(run[1])}, then gets ${worse} again.`;
}
