// The public dashboard: verdict, the 24-hour ribbon, a row per appliance, plan picker, where the power comes from, detail charts, heating, the year's records and how we get the data.
import { dollars, esc, layout } from './html.ts';
import { dayRibbon, lineChart } from './chart.ts';
import { powerCard } from './power-card.ts';
import { recordsStrip, type Records } from '../records.ts';
import { PLAN_TYPES, type Custom } from './params.ts';
import { DISTRIBUTORS, type Distributor } from '../engine/defaults.ts';
import { costC } from '../engine/tariffs.ts';
import { fmtRange, fmtTime } from '../time.ts';
import type { Appliance, Live, Plan, PlanType, Slot, Verdict, Window } from '../engine/types.ts';
import type { Picture } from '../engine/picture.ts';
import type { Station } from './map.ts';
import { dataJourney, type Fresh } from './journey.ts';

export type ApplianceAdvice = { appliance: Appliance; best: Window | null; worst: Window | null };
export type HomeView = {
  live: Live | null;
  lastTs: number | null; // newest grid row, for "data delayed since"
  verdict: Verdict;
  windows: ApplianceAdvice[];
  slots: Slot[];
  plan: Plan;
  type: PlanType;
  distributor: Distributor;
  generatedAt: number;
  custom?: Custom; // rates the reader typed; empty means the network's typical rates
  picture: Picture | null; // what NSW is running on now; null until the collector has a grid row with a mix
  stations: Station[];
  records: Records;
  fresh: Fresh; // when each public source last fetched successfully
};

const cents = (c: number | null) => (c === null ? '' : `${c.toFixed(1)}c/kWh`);
export const rankFor = (plan: Plan) => (s: Slot) =>
  plan.type === 'flat' || plan.type === 'green' ? s.gKwh : (costC(plan, s, 2) ?? s.gKwh);

export function verdictLine(v: HomeView): string {
  const firstBest = v.windows.find((w) => w.best)?.best ?? null;
  switch (v.verdict) {
    case 'unknown':
      return v.lastTs ? `Data delayed since ${fmtTime(v.lastTs)}.` : 'Waiting for the first grid data.';
    case 'good':
      return 'Good time to run things now.';
    case 'okay':
      return firstBest ? `Okay now. Better from ${fmtTime(firstBest.start)}.` : 'Okay now.';
    case 'poor':
      return firstBest ? `Wait if you can. Best from ${fmtTime(firstBest.start)}.` : 'Wait if you can.';
  }
}

export function adviceText(a: ApplianceAdvice): string {
  const b = a.best;
  if (!b) return 'Doesn’t fit in the allowed hours. Start as early as you can.';
  const typical = b.typical ? ' (typical pattern, not forecast)' : '';
  switch (a.appliance.kind) {
    case 'delay':
      return `Set the delay start for ${fmtTime(b.start)}${typical}`;
    case 'charge':
      return `Plug in at ${fmtTime(b.start)}, done by ${fmtTime(b.end)}${typical}`;
    case 'climate':
      return `Run it ${fmtRange(b.start, b.end)}, then ease off${typical}`;
  }
}

export function applianceRows(v: HomeView): string {
  return v.windows.map((a) => {
    const b = a.best, w = a.worst;
    const detail = b ? [b.costC !== null ? `about ${cents(b.costC)}` : '', `${Math.round(b.gKwh)} g CO₂/kWh`].filter(Boolean).join(', ') : '';
    return `<li class="row">
  <h3>${esc(a.appliance.label)}</h3>
  <p class="when">${esc(adviceText(a))}</p>
  ${detail ? `<p class="detail">${esc(detail)}</p>` : ''}
  ${w && b && w.start !== b.start ? `<p class="avoid">Avoid ${esc(fmtRange(w.start, w.end))}</p>` : ''}
</li>`;
  }).join('');
}

function planPicker(v: HomeView): string {
  const opt = (value: string, label: string, sel: boolean) => `<option value="${esc(value)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
  return `<form class="picker" method="get" action="/">
  <label>Your plan <select name="plan">${Object.entries(PLAN_TYPES).map(([k, l]) => opt(k, l, k === v.type)).join('')}</select></label>
  <label>Your network <select name="dist">${Object.entries(DISTRIBUTORS).map(([k, d]) => opt(k, d.label, k === v.distributor)).join('')}</select></label>
  <label>Flat rate (c/kWh) <input name="rate" type="number" step="0.01" min="0" max="200" inputmode="decimal" autocomplete="off" value="${esc(v.custom?.rate ?? '')}" placeholder="${esc(v.plan.flatC)}"></label>
  <label>Solar feed-in (c/kWh) <input name="fit" type="number" step="0.01" min="0" max="200" inputmode="decimal" autocomplete="off" value="${esc(v.custom?.fit ?? '')}" placeholder="${esc(v.plan.fitC)}"></label>
  <button type="submit">Show my times</button>
  <p class="note">Leave the rates empty to use typical ones for your network, or enter yours from your bill.</p>
</form>
<script>
try {
  var f = document.querySelector('.picker');
  if (!location.search && localStorage.getItem('grid-plan')) location.replace('/?' + localStorage.getItem('grid-plan'));
  f.addEventListener('submit', function () { localStorage.setItem('grid-plan', new URLSearchParams(new FormData(f)).toString()); });
} catch (e) {}
</script>`;
}

export function heatingCard(plan: Plan, slot: Slot | undefined): string {
  if (!slot) return '';
  const rate = costC(plan, slot, 1) ?? plan.flatC;
  const perHour = (kwElec: number) => dollars(kwElec * rate);
  return `<section class="heating">
  <h2>Heating: what an hour costs</h2>
  <p>For the same 2 kW of warmth at today's rate (${esc(cents(rate))}):</p>
  <dl>
    <div><dt>Reverse cycle</dt><dd>${perHour(2 / 3.5)}</dd></div>
    <div><dt>Oil heater</dt><dd>${perHour(2)}</dd></div>
  </dl>
  <p class="note">Reverse cycle moves about 3.5 kWh of heat for each kWh it uses. An oil heater, old or new, makes 1 kWh of heat per kWh. A new one won't use less.</p>
</section>`;
}

export function renderHome(v: HomeView): string {
  const live = v.live;
  const liveLine = live
    ? `Right now the grid is ${Math.round(live.renewShare * 100)}% renewable at ${Math.round(live.gKwh)} g CO₂ per kWh${live.price !== null ? `, wholesale ${(live.price / 10).toFixed(1)}c/kWh` : ''}.`
    : '';
  const best = v.windows[0]?.best ?? null;
  const labels = v.slots.map((s) => fmtTime(s.start));
  const typicalCount = v.slots.filter((s) => s.typical).length;
  const body = `
<main id="main">
<header class="top">
  <p class="where">Canberra and NSW grid, updated ${esc(fmtTime(v.generatedAt))}</p>
  <h1 class="verdict verdict-${v.verdict}">${esc(verdictLine(v))}</h1>
  ${liveLine ? `<p class="live">${esc(liveLine)}</p>` : ''}
</header>
  <figure class="day">
    ${dayRibbon(v.slots, best, rankFor(v.plan))}
    <figcaption>Next 24 hours for your plan. Green is better, plum is worse; the yellow line is solar output.${typicalCount ? ` Faded cells use the typical pattern, not a forecast.` : ''}</figcaption>
  </figure>
  <section>
    <h2>When to run what</h2>
    <ul class="rows">${applianceRows(v)}</ul>
  </section>
  ${planPicker(v)}
  ${powerCard(v)}
  <section class="details">
    <h2>The next 24 hours in detail</h2>
    ${lineChart([{ label: 'Cost for your plan', values: v.slots.map((s) => costC(v.plan, s, 2)), unit: 'c/kWh' }], labels)}
    ${lineChart([{ label: 'Renewable share', values: v.slots.map((s) => Math.round(s.renewShare * 100)), unit: '% renewable' }], labels)}
    ${lineChart([{ label: 'Emissions', values: v.slots.map((s) => Math.round(s.gKwh)), unit: 'g CO₂/kWh' }], labels)}
  </section>
  ${heatingCard(v.plan, v.slots[0])}
  ${recordsStrip(v.records)}
  ${dataJourney(v.fresh, v.generatedAt)}
</main>`;
  return layout('Grid right now', body, {
    description: 'When to charge the car or run the dishwasher, washing machine or aircon on the Canberra and NSW grid.',
    canonical: 'https://grid.wattsweekly.com/',
    gridCurrent: true,
  });
}
