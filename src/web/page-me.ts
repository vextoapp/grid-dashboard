// The private page (grid.vexto.app): Mohammad's plan, solar, today's cost, the charge log and the proof numbers.
import { dollars, esc, layout } from './html.ts';
import { dayRibbon } from './chart.ts';
import { powerCard } from './power-card.ts';
import { applianceCards, rankFor, verdictLine, type HomeView } from './page-home.ts';
import { answerSentence } from './answer.ts';
import { nowCard } from './now-card.ts';
import { fmtTime } from '../time.ts';

export type MeView = {
  home: HomeView;
  solarNowKw: number | null; // live SolaX, null when the inverter isn't reporting
  estimatedSolarKw: number;
  today: { importKwh: number; exportKwh: number; costC: number } | null;
  savings: { charges: number; savedC: number; savedKgCo2: number; inGoodWindow: number };
  accuracy: { appliance: string; avgGapC: number; avgGapG: number; n: number }[];
  battery: { sizeKwh: number; yearlySavingC: number; daysUsed: number }[] | null;
  kwhToAdd: number;
};

export function renderMe(v: MeView): string {
  const h = v.home;
  const best = h.windows[0]?.best ?? null;
  const answer = answerSentence(h);
  const solar = v.solarNowKw !== null
    ? `Your panels are making ${v.solarNowKw.toFixed(1)} kW right now.`
    : `Estimated solar right now: ${v.estimatedSolarKw.toFixed(1)} kW (inverter not connected, so this is from the weather forecast).`;
  const today = v.today
    ? `Today so far: ${v.today.importKwh.toFixed(1)} kWh from the grid, ${v.today.exportKwh.toFixed(1)} kWh exported, net ${dollars(v.today.costC)}.`
    : 'Today’s cost appears once the inverter is reporting.';
  const s = v.savings;
  const accuracy = v.accuracy.length
    ? `<ul class="plain">${v.accuracy.map((a) => `<li>${esc(a.appliance)}: on average ${a.avgGapC.toFixed(1)}c/kWh and ${Math.round(a.avgGapG)} g/kWh from the best window in hindsight (${a.n} days)</li>`).join('')}</ul>`
    : '<p>Accuracy appears after the first evening email has been checked against a full day of actuals.</p>';
  const battery = v.battery
    ? `<ul class="plain">${v.battery.map((b) => `<li>${b.sizeKwh} kWh battery: about ${dollars(b.yearlySavingC)} a year</li>`).join('')}</ul><p class="note">From ${v.battery[0].daysUsed} days of your own export and evening import. Assumes 90% usable capacity and the 7c feed-in all day.</p>`
    : '<p>Needs 30 days of inverter data. Connect the SolaX inverter to start the clock.</p>';
  const body = `
<main id="main">
<div class="hero">
  <header class="top">
    <p class="where">Your plan, updated ${esc(fmtTime(h.generatedAt))}</p>
    <h1 class="verdict verdict-${h.verdict}">${esc(verdictLine(h))}</h1>
    <p class="live">${esc(solar)}</p>
    <p class="live">${esc(today)}</p>
    ${answer ? `<p class="answer">${esc(answer)}</p>` : ''}
  </header>
  ${nowCard(h.live, h.picture)}
</div>
  <figure class="day">${dayRibbon(h.slots, best, rankFor(h.plan))}<figcaption>Next 24 hours on your plan and your solar.</figcaption></figure>
  <form class="charge" method="post" action="/me/charge">
    <input type="hidden" name="kwh" value="${esc(v.kwhToAdd)}">
    <button type="submit">I charged the BYD now</button>
    <span class="note">Logs ${esc(v.kwhToAdd)} kWh from now, for the savings below.</span>
  </form>
  ${applianceCards(h)}
  <section>
    <h2>What charging well has saved</h2>
    <p>${s.charges ? `${s.charges} charges logged in the last 30 days, ${s.inGoodWindow} in a good window. Compared with plugging in at 6 pm: ${dollars(s.savedC)} and ${s.savedKgCo2.toFixed(1)} kg CO₂ saved.` : 'No charges logged yet. Tap the button after you plug in.'}</p>
  </section>
  <section><h2>Was the advice right?</h2>${accuracy}</section>
  <section><h2>What a home battery would save</h2>${battery}</section>
  ${powerCard(h)}
</main>`;
  return layout('Your grid', body, { noindex: true, wide: true });
}
