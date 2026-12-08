// Inline SVG charts. No client code: everything is drawn on the server.
import { esc } from './html.ts';
import { fmtTime, localParts } from '../time.ts';
import type { Slot, Window } from '../engine/types.ts';

const GOOD = [47, 143, 107]; // eucalyptus
const POOR = [110, 92, 118]; // plum-grey
// t in [0, 1]: 0 is eucalyptus (best), 1 is plum-grey (worst).
export const mixRgb = (t: number): string => `rgb(${GOOD.map((g, i) => Math.round(g + (POOR[i] - g) * t)).join(',')})`;

// The 24-hour ribbon: one cell per half hour, coloured from greenest (eucalyptus) to dirtiest (plum-grey)
// across the day, a wattle line for solar output, and a bracket over the best window.
export function dayRibbon(slots: Slot[], best: Window | null, rank: (s: Slot) => number): string {
  const W = 960, cellW = W / slots.length, H = 136, top = 40, cellH = 64;
  const scores = slots.map(rank);
  const lo = Math.min(...scores), hi = Math.max(...scores);
  const t = (v: number) => (hi === lo ? 0 : (v - lo) / (hi - lo));
  const maxSolar = Math.max(1, ...slots.map((s) => s.solarKw));
  const cells = slots.map((s, i) => {
    const label = `${fmtTime(s.start)}: ${Math.round(s.renewShare * 100)}% renewable${s.typical ? ' (typical)' : ''}`;
    return `<rect x="${(i * cellW).toFixed(1)}" y="${top}" width="${(cellW - 1).toFixed(1)}" height="${cellH}" fill="${mixRgb(t(scores[i]))}"${s.typical ? ' class="typical"' : ''}><title>${esc(label)}</title></rect>`;
  }).join('');
  const solar = slots.map((s, i) => `${((i + 0.5) * cellW).toFixed(1)},${(top + cellH - (s.solarKw / maxSolar) * (cellH - 8)).toFixed(1)}`).join(' ');
  // The first tick says Now; hour ticks too close to it are dropped so the labels do not collide.
  const ticks = slots.flatMap((s, i) => {
    if (i === 0) return [`<text x="0" y="${top + cellH + 30}" class="tick">Now</text>`];
    const hhmm = localParts(s.start).hhmm;
    return i >= 3 && hhmm.endsWith(':00') && Number(hhmm.slice(0, 2)) % 3 === 0
      ? [`<text x="${(i * cellW).toFixed(1)}" y="${top + cellH + 30}" class="tick">${esc(fmtTime(s.start).replace(':00', ''))}</text>`]
      : [];
  }).join('');
  let bracket = '';
  if (best) {
    const i0 = slots.findIndex((s) => s.start === best.start);
    const i1 = slots.findIndex((s) => s.end === best.end);
    if (i0 >= 0 && i1 >= 0) {
      const x0 = i0 * cellW, x1 = (i1 + 1) * cellW - 1;
      bracket = `<path d="M${x0.toFixed(1)} ${top - 4}V${top - 12}H${x1.toFixed(1)}V${top - 4}" class="bracket"/><text x="${x0.toFixed(1)}" y="${top - 16}" class="bracket-label">Best</text>`;
    }
  }
  return `<svg class="ribbon" viewBox="0 0 ${W} ${H}" role="img" aria-label="Next 24 hours, greenest to dirtiest">
${cells}<polyline points="${solar}" class="solar"/>${bracket}${ticks}<rect x="0" y="${top}" width="${cellW - 1}" height="${cellH}" class="now"/>
</svg>`;
}

// A simple line chart for one or more series sharing one axis. The axis includes zero when values go negative.
// opts.shade tints slots from (inclusive) to (exclusive) and labels them.
export function lineChart(series: { label: string; values: (number | null)[]; unit: string }[], xLabels: string[], opts: { shade?: { from: number; to: number; label: string } } = {}): string {
  const W = 960, H = 160, padL = 44, padB = 22, padT = 10;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  if (all.length === 0) return '';
  let lo = Math.min(...all), hi = Math.max(...all);
  if (lo > 0) lo = 0;
  if (hi === lo) hi = lo + 1;
  const n = Math.max(...series.map((s) => s.values.length));
  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * (W - padL - 8);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const lines = series.map((s, k) => {
    const pts = s.values.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
    return `<polyline points="${pts}" class="line line-${k}"><title>${esc(s.label)}</title></polyline>`;
  }).join('');
  const zero = lo < 0 ? `<line x1="${padL}" x2="${W - 8}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="zero" data-zero/>` : '';
  let shade = '';
  if (opts.shade) {
    const x0 = x(opts.shade.from), x1 = Math.min(x(opts.shade.to), W - 8);
    // A shade past the middle of the plot labels at its right end so the text stays inside the chart.
    const late = x0 > padL + (W - padL - 8) / 2;
    const lx = late ? x1 - 4 : x0 + 4;
    shade = `<rect class="best" x="${x0.toFixed(1)}" y="${padT}" width="${Math.max(0, x1 - x0).toFixed(1)}" height="${H - padT - padB}"/><text class="best-label" x="${lx.toFixed(1)}" y="${padT + 12}"${late ? ' text-anchor="end"' : ''}>${esc(opts.shade.label)}</text>`;
  }
  const unit = series[0].unit;
  const labels = xLabels.flatMap((l, i) => (i % 6 === 0 ? [`<text x="${x(i).toFixed(1)}" y="${H - 4}" class="tick">${esc(l)}</text>`] : [])).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.label).join(', '))}">
<text x="0" y="${y(hi) + 4}" class="tick">${esc(fmtNum(hi))}</text><text x="0" y="${y(lo)}" class="tick">${esc(fmtNum(lo))}</text>
<text x="${padL}" y="${padT}" class="unit">${esc(unit)}</text>${shade}${zero}${lines}${labels}
</svg>`;
}

const fmtNum = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toString() : v.toFixed(Math.abs(v) >= 10 ? 0 : 1));
