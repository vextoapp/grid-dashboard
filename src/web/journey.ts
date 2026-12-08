// "How we get this data": the five-step trip from the grid to this page, with live dots from the collector's
// `ok:<source>` times. Plain <details>, so it works without JS; step 2 is open by default.
import { esc, REPO_URL } from './html.ts';
import { fmtDay, fmtTime, localParts } from '../time.ts';

export type Fresh = Record<'grid' | 'dispatch' | 'aemo' | 'weather' | 'facilities', number | null>;

const MIN = 60_000;
// How often each source is fetched. A dot stays green up to twice that.
const EVERY: Record<keyof Fresh, number> = { grid: 10 * MIN, dispatch: 5 * MIN, aemo: 30 * MIN, weather: 60 * MIN, facilities: 24 * 60 * MIN };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ago(ms: number): string {
  const m = Math.floor(ms / MIN);
  if (m < 1) return 'just now';
  return m < 60 ? `${plural(m, 'minute')} ago` : `${plural(Math.floor(m / 60), 'hour')} ago`;
}

function at(t: number, now: number): string {
  return localParts(t).date === localParts(now).date ? fmtTime(t) : `${fmtTime(t)}, ${fmtDay(t)}`;
}

// Green "fetched 3 minutes ago", amber "last fetched at 2:05 pm", grey "not yet".
type Status = { state: 'ok' | 'late' | 'none'; text: string };
function status(t: number | null, everyMs: number, now: number, verb = 'fetched', onTime = ''): Status {
  if (t === null) return { state: 'none', text: 'not yet' };
  return now - t <= 2 * everyMs
    ? { state: 'ok', text: `${onTime}${verb} ${ago(now - t)}` }
    : { state: 'late', text: `last ${verb} at ${at(t, now)}` };
}

// `id` marks the full dot inside a step; the short copy on a step's heading has none.
const dot = (s: Status, id?: string) =>
  `<span class="live-dot live-dot-${s.state}"${id ? ` data-source="${esc(id)}"` : ''}>${esc(s.text)}</span>`;

const live = (label: string, html: string) => `<p class="live-line"><span class="live-label">${esc(label)}:</span> ${html}</p>`;

function step(n: number, icon: string, title: string, sub: string, body: string, opts: { open?: boolean; dot?: string } = {}): string {
  return `<li>
  <details name="journey"${opts.open ? ' open' : ''}>
    <summary>
      <span class="step-icon" aria-hidden="true">${icon}</span>
      <span class="step-text">
        <span class="step-title"><span class="visually-hidden">Step ${n}: </span>${esc(title)}</span>
        <span class="step-sub">${esc(sub)}</span>
        ${opts.dot ?? ''}
      </span>
    </summary>
    <div class="step-body">
      <h3>Step ${n}: ${esc(title)}</h3>
      ${body}
    </div>
  </details>
</li>`;
}

const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`;
const AER_URL = 'https://www.aer.gov.au/industry/registers/resources/guidelines/electricity-and-gas-consumption-benchmarks-residential-customers-2020';
const NSW_SOLAR_URL = 'https://www.energy.nsw.gov.au/news/regional-nsw-dominates-top-10-electorates-rooftop-solar';

export function dataJourney(fresh: Fresh, now: number): string {
  const st = (k: keyof Fresh) => status(fresh[k], EVERY[k], now);
  const d = (k: keyof Fresh) => dot(st(k), k);
  const times = Object.values(fresh).filter((t): t is number => t !== null);
  const pi = status(times.length ? Math.max(...times) : null, 5 * MIN, now, 'collected', 'online, last ');

  const grid = step(1, '⚡', 'The grid', 'Every big power station reports what it makes, every 5 minutes', `
      <p>NSW’s power comes from coal and gas power stations, wind and solar farms, hydro dams, big batteries and solar panels on more than a million roofs. They all feed one shared network of poles and wires, the grid, which runs from Queensland down to South Australia and Tasmania.</p>
      <p>The Australian Energy Market Operator (AEMO) runs it. Every 5 minutes it tells each big power station how much to make, sets the wholesale price for those 5 minutes, and records what every station actually produced.</p>
      <p>NSW also buys and sells power with its neighbours, Queensland, Victoria and South Australia, along a few very large power lines between the states (the industry calls them interconnectors). When NSW is short, it buys; when it has spare, it sells.</p>
      <p>Power is counted in megawatts (MW). One megawatt is about enough to run 1,500 typical homes at once.</p>`);

  const data = step(2, '⇄', 'Open data', 'Three free public sources', `
      <p>We don’t measure anything ourselves. Every number comes from three public sources, all free to use.</p>
      <div class="sources">
        <div class="source">
          <h4>${link('https://openelectricity.org.au', 'Open Electricity')}</h4>
          <p>A free website that tidies up AEMO’s figures. Every 10 minutes: how much power each kind of source is making (coal, gas, wind, solar farms, rooftop solar, hydro, batteries), the wholesale price, how much NSW is using, and the carbon emissions. Every hour: a forecast of rooftop solar. Once a day: the list of power stations and where they are.</p>
          <p class="licence">Free for non-commercial use (CC BY-NC 4.0).</p>
          ${live('Power and prices', d('grid'))}
          ${live('Power station list', d('facilities'))}
        </div>
        <div class="source">
          <h4>${link('https://nemweb.com.au', 'AEMO’s public reports')}</h4>
          <p>Every 5 minutes: the power flowing to and from Queensland, Victoria and South Australia, what each power station is making right now, and how much solar and wind is being switched off because there’s more than the grid can take (the industry calls this curtailment). Every 30 minutes: AEMO’s own forecast of price, demand, solar and wind for the next day and a half or so (its pre-dispatch forecast).</p>
          <p class="licence">Published openly on AEMO’s website.</p>
          ${live('Live 5-minute files', d('dispatch'))}
          ${live('Forecast', d('aemo'))}
        </div>
        <div class="source">
          <h4>${link('https://open-meteo.com', 'Open-Meteo')}</h4>
          <p>Weather forecasts, hour by hour: how much sunshine reaches a solar panel in Canberra, and the temperature in Sydney and Canberra. Hot days mean more air conditioning, so more demand.</p>
          <p class="licence">Free for non-commercial use (CC BY 4.0).</p>
          ${live('Sunshine and temperature', d('weather'))}
        </div>
      </div>
      <p class="note">The NSW outline on the map is from ${link('https://www.naturalearthdata.com', 'Natural Earth')} (public domain). The map’s “about 1 million homes” with rooftop solar is the ${link(NSW_SOLAR_URL, 'NSW Government’s count')} of more than 1 million homes and businesses (February 2026).</p>`, { open: true, dot: dot(st('grid')) });

  const piStep = step(3, '▣', 'A Raspberry Pi', 'A small computer in a Canberra home', `
      <p>A Raspberry Pi, a computer about the size of a deck of cards, sits in a Canberra home and does all the collecting. Every 5 minutes it checks which sources are due, asks each one for its new numbers, and saves them in a small database on its memory card.</p>
      <p>It keeps a year of history. That’s what “This year on the grid” and the typical-day patterns are built from.</p>
      <p>It’s careful with the free Open Electricity allowance: about 315 requests a day, against a limit of 500. AEMO and Open-Meteo don’t count towards it.</p>
      <p>The same Pi also sends you this page, so the page loading at all is the proof it’s online. If its power or internet drops, the page goes offline too, and any gap in the history stays a gap.</p>
      ${live('The Pi', dot(pi, 'pi'))}`, { dot: dot(pi.state === 'ok' ? { ...pi, text: 'online' } : pi) });

  const maths = step(4, '∑', 'The maths', 'Renewable share, emissions, your cost, the forecast', `
      <ul>
        <li><strong>Renewable share</strong> is the power made in NSW by wind, solar (farms and rooftops), hydro and bioenergy, divided by all the power made in NSW.</li>
        <li><strong>Emissions per kWh</strong>: Open Electricity reports the carbon dioxide from each kind of power station. We divide the total by the power made, giving grams of CO₂ for each kilowatt-hour (kWh, the unit on your bill). For hours still to come, we estimate it from the forecast renewable share, using how the two have matched over the past four weeks.</li>
        <li><strong>The cost for your plan</strong> uses your plan’s rate for each half hour (peak, off-peak or flat). With solar, the part your panels cover costs the feed-in credit you give up instead of the full rate.</li>
        <li><strong>The next 24 hours</strong> use AEMO’s forecast first. Past the end of it, we use the typical pattern for that weekday and time from the past four weeks, and show it faded.</li>
        <li><strong>“Enough for about N homes”</strong> assumes an average NSW home uses about 5,600 to 5,700 kWh a year (roughly 0.65 kW on average), in line with the ${link(AER_URL, 'Australian Energy Regulator’s 2020 household benchmarks')}.</li>
      </ul>`);

  const page = step(5, '☰', 'This page', 'Plus the calendar feed, the WattsWeekly card and an evening email', `
      <p>A small web server on the same Pi builds this page from the database. Each copy is at most a minute old, and the numbers move every 5 minutes as new data lands.</p>
      <p>The same numbers feed the ${link('/calendar.ics', 'calendar feed')} of the best times, the grid card on ${link('https://wattsweekly.com', 'Watts Weekly')} and an evening email.</p>
      <p>The code is open source (MIT licence): ${link(REPO_URL, 'see it on GitHub')}.</p>`);

  return `<section id="journey" class="journey">
  <div class="split split-journey">
    <div>
      <h2>How we get this data</h2>
      <p class="lede">Every number on this page makes the same five-step trip, from the power stations to your screen. Open a step to see what happens there.</p>
      <ol class="steps">
        ${grid}
        ${data}
        ${piStep}
        ${maths}
        ${page}
      </ol>
    </div>
    <div class="limits-box">
      <h3>What this can’t tell you</h3>
      <ul class="limits">
        <li>Forecasts are estimates. Prices and solar can change fast, especially in a heatwave.</li>
        <li>Data runs about 5 to 10 minutes behind real time, and rooftop solar figures can lag by up to an hour.</li>
        <li>Household numbers use typical rates for your network unless you enter your own.</li>
        <li>The map shows big power stations, not rooftops. Rooftop solar is an estimate, not a meter reading.</li>
        <li>“Enough for N homes” uses an average. Real homes vary a lot.</li>
      </ul>
    </div>
  </div>
</section>`;
}
