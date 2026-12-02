// Patterns over the stored history: a weekday × hour heatmap of emissions, the greenest and cheapest hours,
// and the honest answer to "is Canberra 100% renewable?".
import { esc, layout, ATTRIBUTION } from './html.ts';
import { cheapestHour, greenestHour, type Cell } from '../patterns.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;

function heatmap(cells: Cell[]): string {
  if (cells.length === 0) return '<p>Not enough history yet. Patterns appear after the history load has run.</p>';
  const lo = Math.min(...cells.map((c) => c.gKwh)), hi = Math.max(...cells.map((c) => c.gKwh));
  const at = new Map(cells.map((c) => [c.weekday * 24 + c.hour, c]));
  const cw = 34, ch = 26, left = 96, top = 22;
  const rows = ORDER.map((d, r) => {
    const label = `<text x="0" y="${top + r * ch + 17}" class="tick">${DAYS[d]}</text>`;
    const cellsSvg = Array.from({ length: 24 }, (_, h) => {
      const c = at.get(d * 24 + h);
      if (!c) return '';
      const t = hi === lo ? 0 : (c.gKwh - lo) / (hi - lo);
      const rgb = [47 + (110 - 47) * t, 143 + (92 - 143) * t, 107 + (118 - 107) * t].map(Math.round).join(',');
      return `<rect x="${left + h * cw}" y="${top + r * ch}" width="${cw - 2}" height="${ch - 2}" fill="rgb(${rgb})"><title>${esc(`${DAYS[d]} ${hourLabel(h)}: ${Math.round(c.gKwh)} g CO₂/kWh`)}</title></rect>`;
    }).join('');
    return label + cellsSvg;
  }).join('');
  const hours = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text x="${left + h * cw}" y="14" class="tick">${hourLabel(h)}</text>`).join('');
  return `<svg class="heatmap" viewBox="0 0 ${left + 24 * cw} ${top + 7 * ch}" role="img" aria-label="Average grid emissions by weekday and hour">${hours}${rows}</svg>`;
}

export function renderPatterns(cells: Cell[], days: number): string {
  const g = greenestHour(cells), p = cheapestHour(cells);
  const body = `
<header class="top">
  <p class="where"><a href="/">Grid right now</a></p>
  <h1 class="verdict">${g ? esc(`The greenest hour is ${DAYS[g.weekday]} at ${hourLabel(g.hour)}.`) : 'Patterns build up over time.'}</h1>
  ${g ? `<p class="live">${esc(`Averaged over the last ${days} days: ${Math.round(g.gKwh)} g CO₂ per kWh then.${p ? ` The cheapest wholesale hour is ${DAYS[p.weekday]} at ${hourLabel(p.hour)}.` : ''}`)}</p>` : ''}
</header>
<main>
  <figure class="day">
    ${heatmap(cells)}
    <figcaption>Average emissions of NSW grid power by weekday and hour, Canberra time. Green is cleaner, plum is dirtier.</figcaption>
  </figure>
  <section>
    <h2>Is Canberra 100% renewable?</h2>
    <p>On paper, yes. The ACT buys renewable output equal to all the electricity it uses in a year, through long-term contracts with wind and solar farms. The power in your wires, though, is the NSW grid mix shown here, which still leans on coal in the evening and overnight. So timing still matters: what you run at midday really does draw on more solar.</p>
  </section>
</main>
<footer><p>${esc(ATTRIBUTION)}.</p></footer>`;
  return layout('Grid patterns', body, {
    description: 'When the Canberra and NSW grid is greenest and cheapest, by weekday and hour.',
    canonical: 'https://grid.wattsweekly.com/patterns',
  });
}
