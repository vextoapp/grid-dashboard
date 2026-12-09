// The public dashboard, in order: hero (verdict, answer sentence, plan chip holding the picker form, the grid-right-now card), the 24-hour ribbon, one card per appliance (heating costs on the heat card), the detail chart with its price/renewable/CO2 switch, where the power comes from (facts beside the card), the year's records, and how we get the data beside its limits.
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
import { answerSentence } from './answer.ts';
import { nowCard } from './now-card.ts';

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
  typical: string | null; // the usual cleanest and dirtiest hours over the last 90 days; null until there is enough history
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

function planPicker(v: HomeView): string {
  const opt = (value: string, label: string, sel: boolean) => `<option value="${esc(value)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
  return `<form class="picker" method="get" action="/">
  <label>Your plan <select name="plan">${Object.entries(PLAN_TYPES).map(([k, l]) => opt(k, l, k === v.type)).join('')}</select></label>
  <label>Your network <select name="dist">${Object.entries(DISTRIBUTORS).map(([k, d]) => opt(k, d.label, k === v.distributor)).join('')}</select></label>
  <label>Flat rate (c/kWh) <input name="rate" type="number" step="0.01" min="0" max="200" inputmode="decimal" autocomplete="off" value="${esc(v.custom?.rate ?? '')}" placeholder="${esc(v.plan.flatC)}"></label>
  <label>Solar feed-in (c/kWh) <input name="fit" type="number" step="0.01" min="0" max="200" inputmode="decimal" autocomplete="off" value="${esc(v.custom?.fit ?? '')}" placeholder="${esc(v.plan.fitC)}"></label>
  <button type="submit">Show my times</button>
  <p class="note">Leave the rates empty to use typical ones for your network, or enter yours from your bill.</p>
</form>`;
}

export function planChip(v: HomeView): string {
  const typed = v.custom?.rate != null || v.custom?.fit != null;
  const plan = typed ? 'your rates' : PLAN_TYPES[v.type];
  return `<details class="plan-chip"><summary>Times for ${esc(plan)}, ${esc(DISTRIBUTORS[v.distributor].label)} <span class="change">Change</span></summary>${planPicker(v)}</details>`;
}

// The numbers behind "what an hour of heating costs", shared by the heat card and the /me section.
export function heatExtras(plan: Plan, slot: Slot | undefined): string {
  if (!slot) return '';
  const rate = costC(plan, slot, 1) ?? plan.flatC;
  const perHour = (kwElec: number) => dollars(kwElec * rate);
  return `<p>An hour of the same 2 kW of warmth at the current rate (${esc(cents(rate))}):</p>
  <dl class="heat">
    <div><dt>Reverse cycle</dt><dd>${perHour(2 / 3.5)}</dd></div>
    <div><dt>Oil heater</dt><dd>${perHour(2)}</dd></div>
  </dl>
  <p class="note">Reverse cycle moves about 3.5 kWh of heat for each kWh it uses. An oil heater, old or new, makes 1 kWh of heat per kWh. A new one won't use less.</p>`;
}

export function adviceParts(a: ApplianceAdvice): { lead: string; rest: string } {
  const b = a.best;
  if (!b) return { lead: 'As early as you can', rest: 'Doesn’t fit in the allowed hours.' };
  const typical = b.typical ? ' (typical pattern, not forecast)' : '';
  switch (a.appliance.kind) {
    case 'delay':
      return { lead: fmtTime(b.start), rest: `Set the delay start${typical}` };
    case 'charge':
      return { lead: fmtTime(b.start), rest: `Plug in, done by ${fmtTime(b.end)}${typical}` };
    case 'climate':
      return { lead: fmtRange(b.start, b.end), rest: `Then ease off${typical}` };
  }
}

// When every appliance's best window has the same cost and emissions, say it once instead of on each card.
export function sharedLine(windows: ApplianceAdvice[]): string | null {
  const bests = windows.flatMap((w) => (w.best ? [w.best] : []));
  if (bests.length < 2) return null;
  const g = Math.round(bests[0].gKwh);
  if (!bests.every((b) => Math.round(b.gKwh) === g)) return null;
  const costs = bests.flatMap((b) => (b.costC === null ? [] : [b.costC.toFixed(1)]));
  if (costs.length && (costs.length !== bests.length || !costs.every((c) => c === costs[0]))) return null;
  return `${bests.length === windows.length ? 'All at' : 'Each that fits is at'} ${costs.length ? `about ${costs[0]}c/kWh and ` : ''}${g} g CO₂ per kWh on your plan.`;
}

export function applianceCards(v: HomeView): string {
  const shared = sharedLine(v.windows);
  const items = v.windows.map((a) => {
    const b = a.best, w = a.worst;
    const { lead, rest } = adviceParts(a);
    const detail = b ? [b.costC !== null ? `about ${cents(b.costC)}` : '', `${Math.round(b.gKwh)} g CO₂/kWh`].filter(Boolean).join(', ') : '';
    return `<li class="card">
  <h3>${esc(a.appliance.label)}</h3>
  <p class="lead">${esc(lead)}</p>
  <p class="rest">${esc(rest)}</p>
  ${detail && !shared ? `<p class="detail">${esc(detail)}</p>` : ''}
  ${w && b && w.start !== b.start ? `<p class="avoid">Avoid ${esc(fmtRange(w.start, w.end))}</p>` : ''}
  ${a.appliance.id === 'heat' ? heatExtras(v.plan, v.slots[0]) : ''}
</li>`;
  }).join('');
  return `<section class="appliances">
  <h2>When to run what</h2>
  ${shared ? `<p class="shared">${esc(shared)}</p>` : ''}
  <ul class="cards">${items}</ul>
</section>`;
}

// One chart at a time (price, renewable share or CO2) with a switch; without JS all three stack.
export function detailCharts(v: HomeView): string {
  const labels = v.slots.map((s, i) => (i === 0 ? 'Now' : fmtTime(s.start)));
  const best = v.windows[0]?.best ?? null;
  const from = best ? v.slots.findIndex((s) => s.start === best.start) : -1;
  const last = best ? v.slots.findIndex((s) => s.end === best.end) : -1;
  const opts = best && from >= 0 && last >= from ? { shade: { from, to: last + 1, label: `Best for your plan: ${fmtRange(best.start, best.end)}` } } : {};
  const first = v.plan.type === 'flat' || v.plan.type === 'green' ? 'chart-renew' : 'chart-price';
  const price = lineChart([{ label: 'Cost for your plan', values: v.slots.map((s) => costC(v.plan, s, 2)), unit: 'c/kWh' }], labels, opts);
  const tabs = [...(price ? [['chart-price', 'Your price']] : []), ['chart-renew', 'Renewable share'], ['chart-co2', 'CO₂']];
  const buttons = tabs.map(([id, name]) => `<button type="button" aria-pressed="${id === first}" aria-controls="${id}">${name}</button>`).join('');
  const renew = lineChart([{ label: 'Renewable share', values: v.slots.map((s) => Math.round(s.renewShare * 100)), unit: '% renewable' }], labels, opts);
  const co2 = lineChart([{ label: 'Emissions', values: v.slots.map((s) => Math.round(s.gKwh)), unit: 'g CO₂/kWh' }], labels, opts);
  return `<section class="details" id="details">
  <h2>The next 24 hours in detail</h2>
  <div class="switch" role="group" aria-label="Choose a chart">${buttons}</div>
  ${price ? `<div class="view" id="chart-price"><h3 class="view-title">Your price</h3>${price}</div>` : ''}
  <div class="view" id="chart-renew"><h3 class="view-title">Renewable share</h3>${renew}</div>
  <div class="view" id="chart-co2"><h3 class="view-title">CO₂</h3>${co2}</div>
</section>`;
}

export function renderHome(v: HomeView): string {
  const answer = answerSentence(v);
  const best = v.windows[0]?.best ?? null;
  const typicalCount = v.slots.filter((s) => s.typical).length;
  const body = `
<main id="main">
<div class="hero">
  <header class="top">
    <p class="where">Canberra and NSW grid, updated ${esc(fmtTime(v.generatedAt))}</p>
    <h1 class="verdict verdict-${v.verdict}">${esc(verdictLine(v))}</h1>
    ${answer ? `<p class="answer">${esc(answer)}</p>` : ''}
    ${v.typical ? `<p class="typical">${esc(v.typical)} <a href="/patterns">See the patterns</a></p>` : ''}
    ${planChip(v)}
  </header>
  ${nowCard(v.live, v.picture)}
</div>
  <figure class="day">
    ${dayRibbon(v.slots, best, rankFor(v.plan))}
    <figcaption>Next 24 hours for your plan. Green is better, plum is worse; the yellow line is solar output.${typicalCount ? ` Faded cells use the typical pattern, not a forecast.` : ''}</figcaption>
  </figure>
  ${applianceCards(v)}
  ${detailCharts(v)}
  ${powerCard(v)}
  ${recordsStrip(v.records)}
  ${dataJourney(v.fresh, v.generatedAt)}
</main>`;
  const title = 'When to run appliances in Canberra and NSW: live grid | Watts Weekly';
  const description = 'The cheapest and greenest times to charge your EV, run the dishwasher, washing machine or aircon in Canberra and NSW. Updated every 5 minutes.';
  const canonical = 'https://grid.wattsweekly.com/';
  return layout(title, body, {
    description,
    canonical,
    gridCurrent: true,
    wide: true,
    social: true,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Watts Weekly grid',
      description,
      url: canonical,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any',
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'AUD' },
      areaServed: [{ '@type': 'State', name: 'New South Wales' }, { '@type': 'State', name: 'Australian Capital Territory' }],
      publisher: { '@type': 'Organization', name: 'Watts Weekly', url: 'https://wattsweekly.com' },
      inLanguage: 'en-AU',
    },
  });
}
