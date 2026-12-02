// The small card WattsWeekly embeds in an iframe: verdict, the next EV window, a link to the full page.
import { esc, layout, ATTRIBUTION } from './html.ts';
import { adviceText, verdictLine, type HomeView } from './page-home.ts';

export function renderEmbed(v: HomeView): string {
  const ev = v.windows.find((w) => w.appliance.id === 'byd') ?? v.windows[0];
  const href = `https://grid.wattsweekly.com/?plan=${encodeURIComponent(v.type)}&dist=${encodeURIComponent(v.distributor)}`;
  const body = `<div class="card">
  <p class="where">Canberra and NSW grid</p>
  <p class="verdict verdict-${v.verdict}">${esc(verdictLine(v))}</p>
  ${ev ? `<p class="when">${esc(ev.appliance.label)}: ${esc(adviceText(ev))}</p>` : ''}
  <p class="foot"><a href="${esc(href)}" target="_top">Full forecast</a> <span>${esc(ATTRIBUTION)}</span></p>
</div>`;
  return layout('Grid right now', body, { bodyClass: 'embed', noindex: true });
}
