// "How it flows": NSW's power as a river, drawn on the server. Sources on the left run into one NSW bar; homes and
// businesses, batteries and neighbouring states take it away on the right. Band thickness is power.
// Two layouts of the same picture: a 320-wide one for phones (14-unit labels still render at 11 px or more when a phone
// gives it 252 px; long labels wrap onto extra lines) and a 720-wide one that fills the card on wider screens.
// The page sends both and CSS shows one.
import { esc, f, mwText } from './html.ts';
import type { Picture, Source, Sink } from '../engine/picture.ts';

const FONT = 14;
const LINE = 16;            // label line height
const ASCENT = 13;          // first baseline below the top of a label block
const CHAR_W = FONT * 0.6;    // generous average glyph width, so wrapped lines never run past their space
const TOP = 24;             // room above the bar for "NSW"
const GAP = 8;              // between rows
const NODE = 4;             // solid end caps on each band
const OFF_GAP = 6;          // a switched-off band sits in its own lane, this far under its source

type Layout = {
  w: number;
  bandsPx: number;          // all sources together are this thick
  lTextEnd: number;         // source labels run from NODE + 4 to here
  lCurve: number; barX: number; barW: number; // sources bend into the bar between lCurve and barX
  rStraight: number;        // and leave it between the bar and rStraight
  offEnd: number;           // switched-off bands stop well short of NSW (and short of every bend)
  offBeside: boolean;       // the switched-off label sits beside its band, not under it
};
const NARROW: Layout = { w: 320, bandsPx: 160, lTextEnd: 140, lCurve: 144, barX: 170, barW: 10, rStraight: 204, offEnd: 124, offBeside: false };
const WIDE: Layout = { w: 720, bandsPx: 220, lTextEnd: 300, lCurve: 320, barX: 400, barW: 12, rStraight: 470, offEnd: 96, offBeside: true };
const L_TEXT_X = NODE + 4;

const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '-');
// Colour class for a fuel; bioenergy and distillate have no colour of their own.
export const fuelClass = (key: string): string => (key === 'bioenergy' || key === 'distillate' ? 'f-other' : `f-${key}`);
const colour = (key: Source['key'] | Sink['key'], side: 'in' | 'out'): string =>
  side === 'out' ? (key === 'homes' ? 'f-nsw' : key === 'battery' ? 'f-battery' : 'f-import')
  : fuelClass(key);

// Words fill each line up to `max` wide; the figure ("4,281 MW") never splits.
function wrap(words: string[], max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && next.length * CHAR_W > max) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

type Row = {
  key: string; cls: string; title: string; h: number; lines: string[];
  off: boolean;          // a switched-off band
  attached: boolean;     // switched-off band hanging directly under its own source
  y: number; ty: number; // band top and first label baseline, relative to the column top
};

// Rows top to bottom. A label sits inside its band when the band is thick enough, otherwise just above it.
// A switched-off band gets its own lane: under its source with a gap, its label beside it (wide) or under it (narrow).
function stack(rows: Row[], offBeside: boolean): number {
  let y = 0;
  rows.forEach((r, i) => {
    const textH = r.lines.length * LINE;
    if (r.off) {
      const top = r.attached ? rows[i - 1].y + rows[i - 1].h + OFF_GAP : y;
      if (offBeside) {
        const block = Math.max(r.h, textH);
        r.y = top + (block - r.h) / 2;
        r.ty = top + (block - textH) / 2 + ASCENT;
        y = top + block + GAP;
      } else {
        r.y = top;
        r.ty = r.y + r.h + 2 + ASCENT;
        y = r.ty - ASCENT + textH + GAP;
      }
    } else if (r.h >= textH + 6) {
      r.y = y;
      r.ty = y + (r.h - textH) / 2 + ASCENT;
      y += r.h + GAP;
    } else {
      r.ty = y + ASCENT;
      r.y = y + textH + 2;
      y = r.y + r.h + GAP;
    }
  });
  return Math.max(0, y - GAP);
}

function label(r: Row, x: number, dy: number): string {
  const spans = r.lines.map((l, i) => `<tspan x="${x}" y="${f(r.ty + dy + i * LINE)}">${esc(l)}</tspan>`).join('');
  return `<text class="lbl${r.off ? ' off-lbl' : ''}">${spans}</text>`;
}

// Only the first band is a tab stop; grid.js moves it with the arrow keys.
function band(r: Row, body: string, first: boolean): string {
  return `<g class="band ${r.cls}" data-key="${esc(r.key)}" tabindex="${first ? 0 : -1}" role="img" aria-label="${esc(r.title)}"><title>${esc(r.title)}</title>${body}</g>`;
}

export function flowSvg(p: Picture, size: 'narrow' | 'wide' = 'narrow'): string {
  const L = size === 'wide' ? WIDE : NARROW;
  const W = L.w, BAR_X = L.barX, BAR_W = L.barW, L_CURVE = L.lCurve, R_CURVE = BAR_X + BAR_W, R_STRAIGHT = L.rStraight;
  const R_TEXT_X = R_STRAIGHT + 4;
  const total = p.sources.reduce((x, s) => x + s.mw, 0);
  if (total <= 0) return '';
  const thick = (mw: number) => Math.max(2, (mw / total) * L.bandsPx);
  const row = (key: string, cls: string, name: string, mw: number, width: number): Row => ({
    key, cls, title: `${name}, ${mwText(mw)}`, h: thick(mw), lines: wrap([...name.split(' '), mwText(mw)], width),
    off: false, attached: false, y: 0, ty: 0,
  });

  const left: Row[] = [];
  const offs: { key: 'solar' | 'wind'; mw: number }[] = [
    { key: 'solar', mw: p.switchedOff?.solarMw ?? 0 }, { key: 'wind', mw: p.switchedOff?.windMw ?? 0 },
  ].filter((o): o is { key: 'solar' | 'wind'; mw: number } => Math.round(o.mw) > 0);
  const offRow = (o: (typeof offs)[number], attached: boolean): Row => ({
    ...row(`${o.key}-off`, `f-${o.key}`, 'switched off:', o.mw, L.offBeside ? L_CURVE - 8 - (L.offEnd + 8) : L.lTextEnd - L_TEXT_X), off: true, attached,
    title: `${o.key === 'solar' ? 'Solar farms' : 'Wind farms'} switched off, ${mwText(o.mw)}`,
  });
  for (const s of p.sources) {
    const key = s.neighbour ? `${s.key}-${slug(s.neighbour)}` : s.key;
    left.push(row(key, colour(s.key, 'in'), s.label, s.mw, L.lTextEnd - L_TEXT_X));
    const o = offs.find((x) => x.key === s.key);
    if (o) left.push(offRow(o, true));
  }
  // Switched-off solar or wind whose source isn't running gets a row of its own at the bottom.
  for (const o of offs) if (!p.sources.some((s) => s.key === o.key)) left.push(offRow(o, false));

  const right = p.sinks.map((s) =>
    row(s.neighbour ? `${s.key}-${slug(s.neighbour)}` : s.key, colour(s.key, 'out'), s.label, s.mw, W - R_TEXT_X));

  const leftH = stack(left, L.offBeside), rightH = stack(right, L.offBeside);
  const inH = left.filter((r) => !r.off).reduce((x, r) => x + r.h, 0);
  const outH = right.reduce((x, r) => x + r.h, 0);
  const barH = Math.max(inH, outH);
  const mid = TOP + Math.max(leftH, rightH, barH) / 2;
  const barTop = mid - barH / 2, leftTop = mid - leftH / 2, rightTop = mid - rightH / 2;
  const height = Math.ceil(Math.max(leftTop + leftH, rightTop + rightH, barTop + barH) + 4);

  const parts: string[] = [];
  let b = barTop + (barH - inH) / 2;
  for (const r of left) {
    const y = leftTop + r.y, h = r.h;
    if (r.off) {
      // Dashed outline, faded fill and no solid end cap: power that could have been made, not power that was.
      parts.push(band(r, `<rect class="off-band" x="0.5" y="${f(y)}" width="${L.offEnd}" height="${f(h)}"/>`
        + label(r, L.offBeside ? L.offEnd + 8 : L_TEXT_X, leftTop), parts.length === 0));
      continue;
    }
    const m = (L_CURVE + BAR_X) / 2;
    const d = `M0 ${f(y)}H${L_CURVE}C${m} ${f(y)} ${m} ${f(b)} ${BAR_X} ${f(b)}V${f(b + h)}C${m} ${f(b + h)} ${m} ${f(y + h)} ${L_CURVE} ${f(y + h)}H0Z`;
    parts.push(band(r, `<path class="stream" d="${d}"/><rect class="node" x="0" y="${f(y)}" width="${NODE}" height="${f(h)}"/>${label(r, L_TEXT_X, leftTop)}`, parts.length === 0));
    b += h;
  }
  b = barTop + (barH - outH) / 2;
  for (const r of right) {
    const y = rightTop + r.y, h = r.h;
    const m = (R_CURVE + R_STRAIGHT) / 2;
    const d = `M${R_CURVE} ${f(b)}C${m} ${f(b)} ${m} ${f(y)} ${R_STRAIGHT} ${f(y)}H${W}V${f(y + h)}H${R_STRAIGHT}C${m} ${f(y + h)} ${m} ${f(b + h)} ${R_CURVE} ${f(b + h)}Z`;
    parts.push(band(r, `<path class="stream" d="${d}"/><rect class="node" x="${W - NODE}" y="${f(y)}" width="${NODE}" height="${f(h)}"/>${label(r, R_TEXT_X, rightTop)}`, false));
    b += h;
  }

  return `<svg class="flow${size === 'wide' ? ' flow-wide' : ''}" viewBox="0 0 ${W} ${height}" role="group" aria-labelledby="power-summary">`
    + `<rect class="bar" x="${BAR_X}" y="${f(barTop)}" width="${BAR_W}" height="${f(barH)}"/>`
    + `<text class="nsw-lbl" x="${BAR_X + BAR_W / 2}" y="${f(barTop - 8)}" text-anchor="middle">NSW</text>`
    + `${parts.join('')}</svg>`;
}

// The same numbers as a table for screen readers.
export function flowTable(p: Picture): string {
  const group = (name: string, rows: { label: string; mw: number }[]) => rows.length === 0 ? ''
    : `<tbody><tr><th scope="rowgroup" colspan="2">${esc(name)}</th></tr>${rows.map((r) =>
      `<tr><th scope="row">${esc(r.label)}</th><td>${esc(mwText(r.mw))}</td></tr>`).join('')}</tbody>`;
  const off = [
    { label: 'Solar farms', mw: p.switchedOff?.solarMw ?? 0 }, { label: 'Wind farms', mw: p.switchedOff?.windMw ?? 0 },
  ].filter((o) => Math.round(o.mw) > 0);
  return `<table class="visually-hidden"><caption>Where NSW's power comes from and where it goes right now, in megawatts (MW)</caption>`
    + `<thead><tr><th scope="col">Where</th><th scope="col">Power</th></tr></thead>`
    + group('Comes from', p.sources) + group('Goes to', p.sinks)
    + group('Switched off because there is more than the grid needs', off) + `</table>`;
}
