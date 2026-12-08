// "Where your power comes from": the summary sentence, a switch between the flow and the map, and chips.
// Both views are in the HTML. Without JS they show one under the other; /public/grid.js adds the `js` class to
// <html>, which turns the pair into a two-button switch.
import { esc, mwText } from './html.ts';
import { flowSvg, flowTable } from './flow.ts';
import { mapSvg } from './map.ts';
import { homesFor, summarySentence, type Picture } from '../engine/picture.ts';
import type { HomeView } from './page-home.ts';
import { fmtTime } from '../time.ts';
import { powerFacts } from './power-facts.ts';

const DEMAND: Record<NonNullable<Picture['demandNote']>, string> = { high: 'demand above normal', low: 'demand below normal', normal: 'demand normal' };

function chips(p: Picture): string {
  const out: { cls: string; text: string }[] = [];
  const t = p.temps.sydney ?? p.temps.canberra;
  const temp = t === null ? null : `${Math.round(t)}° in ${p.temps.sydney !== null ? 'Sydney' : 'Canberra'}`;
  const demand = p.demandNote ? DEMAND[p.demandNote] : null;
  if (temp || demand) {
    const text = [temp, demand].filter(Boolean).join(', ');
    out.push({ cls: '', text: text[0].toUpperCase() + text.slice(1) });
  }
  const charging = p.sinks.find((s) => s.key === 'battery');
  const supplying = p.sources.find((s) => s.key === 'battery');
  if (charging) out.push({ cls: 'f-battery', text: `Big batteries charging ${mwText(charging.mw)}` });
  if (supplying) out.push({ cls: 'f-battery', text: `Big batteries supplying ${mwText(supplying.mw)}` });
  for (const s of p.sources) if (s.key === 'import') out.push({ cls: 'f-import', text: `Buying ${mwText(s.mw)} from ${s.neighbour}` });
  for (const s of p.sinks) if (s.key === 'export') out.push({ cls: 'f-import', text: `Selling ${mwText(s.mw)} to ${s.neighbour}` });
  if (!out.length) return '';
  return `<ul class="chips">${out.map((c) =>
    `<li class="chip">${c.cls ? `<span class="swatch ${c.cls}" aria-hidden="true"></span>` : ''}${esc(c.text)}</li>`).join('')}</ul>`;
}

export function powerCard(v: HomeView): string {
  const p = v.picture;
  const title = 'Where your power comes from';
  if (!p) return `<section id="power"><h2>${title}</h2><p>Live data is catching up — check back in a few minutes.</p></section>`;
  const asOf = p.stale ? ` <span class="as-of">as of ${esc(fmtTime(p.ts + 5 * 60_000))}</span>` : '';
  const facts = powerFacts(p);
  const factList = facts.map((x) => `<li><strong>${esc(x.big)}</strong> <span>${esc(x.line)}</span></li>`).join('');
  const open = facts.length ? `<div class="split split-facts">\n  <ul class="facts">${factList}</ul>\n  ` : '';
  const close = facts.length ? '\n  </div>' : '';
  return `<section id="power">
  <h2>${title}${asOf}</h2>
  <p id="power-summary" class="visually-hidden">${esc(summarySentence(p))}</p>
  ${open}<div class="power-card">
    <div class="switch" role="group" aria-label="Choose a view">
      <button type="button" aria-pressed="true" aria-controls="power-flow">How it flows</button>
      <button type="button" aria-pressed="false" aria-controls="power-map">Where it’s made</button>
    </div>
    <div class="view" id="power-flow">
      <h3 class="view-title">How it flows</h3>
      ${flowSvg(p)}${flowSvg(p, 'wide')}${flowTable(p)}
    </div>
    <div class="view" id="power-map">
      <h3 class="view-title">Where it’s made</h3>
      ${mapSvg(p, v.stations)}
      <p class="stn-info" aria-live="polite" hidden></p>
    </div>
    ${chips(p)}
    <p class="note">1 MW (megawatt) is enough for ${homesFor(1)}.</p>
  </div>${close}
</section>`;
}
