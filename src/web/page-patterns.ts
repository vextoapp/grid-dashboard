// Patterns over the stored history: a weekday × hour heatmap of emissions, the greenest and cheapest hours,
// and the honest answer to "is Canberra 100% renewable?".
import { ATTRIBUTION, esc, layout } from './html.ts';
import { localParts } from '../time.ts';
import { mixRgb } from './chart.ts';
import { cheapestHour, greenestHour, type Cell } from '../patterns.ts';
import { hourLabel, runText, summarise, type DayShape, type Summary } from './pattern-summary.ts';

export { hourLabel };

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first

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
      return `<rect x="${left + h * cw}" y="${top + r * ch}" width="${cw - 2}" height="${ch - 2}" fill="${mixRgb(t)}"><title>${esc(`${DAYS[d]} ${hourLabel(h)}: ${Math.round(c.gKwh)} g CO₂/kWh`)}</title></rect>`;
    }).join('');
    return label + cellsSvg;
  }).join('');
  const hours = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text x="${left + h * cw}" y="14" class="tick">${hourLabel(h)}</text>`).join('');
  return `<svg class="heatmap" viewBox="0 0 ${left + 24 * cw} ${top + 7 * ch}" role="img" aria-label="Average grid emissions by weekday and hour">${hours}${rows}</svg>`;
}

const asOfDate = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'long', year: 'numeric' });

// Keep a number with its unit, and "10 am" together, so lines never wrap between them. Used only for the HTML sentences.
const nb = (t: string) => t.replace(/(\d) (am|pm|g CO₂\/kWh|c\/kWh)/g, '$1\u00A0$2').replace(/g CO₂/g, 'g\u00A0CO₂');

// Lasting text: averages over `days` with an as-of date, never "right now". A missing run drops its clause.
export function patternSentences(s: Summary, days: number, asOf: number): string {
  const co2 = (v: number) => `${Math.round(v)} g CO₂/kWh`;
  const grid = (d: DayShape, who: string) => {
    const parts = [
      d.cleanest && `cleanest from ${runText(d.cleanest)} (about ${co2(d.cleanest.value)})`,
      d.dirtiest && `dirtiest from ${runText(d.dirtiest)} (about ${co2(d.dirtiest.value)})`,
    ].filter(Boolean);
    return parts.length ? `<p>${esc(nb(`On ${who} the grid is usually ${parts.join(' and ')}.`))}</p>` : '';
  };
  const cents = (v: number) => {
    const n = Math.round(v / 10);
    if (n < 0) return 'below zero';
    if (n === 0) return 'close to zero';
    return `about ${n} c/kWh`;
  };
  const cheap = [
    s.weekday.cheapest && `on weekdays from ${runText(s.weekday.cheapest)} (${cents(s.weekday.cheapest.value)})`,
    s.weekend.cheapest && `on weekends from ${runText(s.weekend.cheapest)} (${cents(s.weekend.cheapest.value)})`,
  ].filter(Boolean);
  // Same rounding as cents(), so "close to zero" is never followed by "often go negative".
  const goesNegative = [s.weekday.cheapest, s.weekend.cheapest].some((r) => r && Math.round(r.value / 10) < 0);
  const cheapP = cheap.length
    ? `<p>${esc(nb(`Wholesale electricity is usually cheapest ${cheap.join(' and ')}, before network charges and retailer margins.${goesNegative ? ' Wholesale prices often go negative at these times.' : ''}`))}</p>`
    : '';
  const appliance = s.weekday.cleanest
    ? `<p>${esc(nb(`Dishwasher, washing machine, dryer and EV charging: on weekdays the cleanest time to run them is usually between ${hourLabel(s.weekday.cleanest.from)} and ${hourLabel(s.weekday.cleanest.to % 24)}. On a time-of-use plan, `))}<a href="/">the live page</a>${esc(' shows your own cheapest hours.')}</p>`
    : '';
  return `<section>
    <h2>When the grid is usually cleanest and cheapest</h2>
    ${grid(s.weekday, 'weekdays')}${grid(s.weekend, 'weekends')}${cheapP}${appliance}
    <p class="note">${esc(`Averaged over the last ${days} days, as of ${asOfDate.format(asOf)}. ${ATTRIBUTION}.`)}</p>
  </section>`;
}

export function renderPatterns(cells: Cell[], days: number, now: number): string {
  const g = greenestHour(cells), p = cheapestHour(cells);
  const sum = summarise(cells);
  const body = `
<main id="main">
<header class="top">
  <p class="where"><a href="/">Grid right now</a></p>
  <h1 class="verdict">${g ? esc(`The greenest hour is ${DAYS[g.weekday]} at ${hourLabel(g.hour)}.`) : 'Patterns build up over time.'}</h1>
  ${g ? `<p class="live">${esc(`Averaged over the last ${days} days: ${Math.round(g.gKwh)} g CO₂ per kWh then.${p ? ` The cheapest wholesale hour is ${DAYS[p.weekday]} at ${hourLabel(p.hour)}.` : ''}`)}</p>` : ''}
</header>
  <figure class="day">
    ${heatmap(cells)}
    <figcaption>Average emissions of NSW grid power by weekday and hour, Canberra time. Green is cleaner, plum is dirtier.</figcaption>
  </figure>
  ${sum ? patternSentences(sum, days, now) : ''}
  <section>
    <h2>Is Canberra 100% renewable?</h2>
    <p>On paper, yes. The ACT buys renewable output equal to all the electricity it uses in a year, through long-term contracts with wind and solar farms. The power in your wires, though, is the NSW grid mix shown here, which still leans on coal in the evening and overnight. So timing still matters: what you run at midday really does draw on more solar.</p>
  </section>
</main>`;
  const title = 'When is NSW and Canberra electricity cheapest and greenest? | Watts Weekly';
  const description = `The greenest and cheapest hours on the NSW and Canberra grid, averaged over the last ${days} days by weekday and hour.`;
  const canonical = 'https://grid.wattsweekly.com/patterns';
  return layout(title, body, {
    description,
    canonical,
    social: true,
    jsonLd: cells.length === 0 ? undefined : {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      name: 'NSW and Canberra grid emissions and wholesale price by weekday and hour',
      description,
      url: canonical,
      license: 'https://creativecommons.org/licenses/by-nc/4.0/',
      creator: { '@type': 'Organization', name: 'Watts Weekly', url: 'https://wattsweekly.com' },
      isBasedOn: ['https://openelectricity.org.au', 'https://aemo.com.au'],
      spatialCoverage: 'New South Wales and the Australian Capital Territory',
      temporalCoverage: `${localParts(now - days * 86_400_000).date}/${localParts(now).date}`,
      inLanguage: 'en-AU',
    },
  });
}
