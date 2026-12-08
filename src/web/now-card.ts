// "The grid right now": the renewable share as one big figure, a fuel-mix bar, and three plain stats.
import type { Live } from '../engine/types.ts';
import type { Picture } from '../engine/picture.ts';
import { esc, f, mwText } from './html.ts';
import { fuelClass } from './flow.ts';

export function nowCard(live: Live | null, p: Picture | null): string {
  if (!live && !p) return '';
  const share = live ? live.renewShare : p!.renewShare;

  let bar = '';
  let legend = '';
  if (p) {
    const total = p.sources.reduce((t, s) => t + s.mw, 0) || 1;
    let x = 0;
    const rects = p.sources.map((s) => {
      const w = (s.mw / total) * 100;
      const r = `<rect class="${fuelClass(s.key)}" x="${f(x)}" width="${f(w)}" y="0" height="10"/>`;
      x += w;
      return r;
    }).join('');
    bar = `<svg class="mixbar" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="Fuel mix">${rects}</svg>`;
    const top = [...p.sources].sort((a, b) => b.mw - a.mw).slice(0, 4);
    legend = `<ul class="mix-legend">${top.map((s) =>
      `<li><span class="swatch ${fuelClass(s.key)}" aria-hidden="true"></span>${esc(s.label)} ${Math.round((s.mw / total) * 100)}%</li>`).join('')}</ul>`;
  }

  const stats: string[] = [];
  if (live) {
    stats.push(`<div><dt>CO₂</dt><dd>${Math.round(live.gKwh)} g/kWh</dd></div>`);
    if (live.price !== null) stats.push(`<div><dt>Wholesale</dt><dd>${(live.price / 10).toFixed(1)}c/kWh</dd></div>`);
  }
  const homes = p?.sinks.find((s) => s.key === 'homes');
  if (homes) stats.push(`<div><dt>NSW demand</dt><dd>${mwText(homes.mw)}</dd></div>`);

  return `<aside class="now-card" aria-labelledby="now-h"><h2 id="now-h">The grid right now</h2>
<p class="now-big"><strong>${Math.round(share * 100)}% renewable</strong></p>
${bar}${legend}
${stats.length ? `<dl class="now-stats">${stats.join('')}</dl>` : ''}
${p ? '<p><a href="#power">See where it comes from</a></p>' : ''}
</aside>`;
}
