// "Where it's made": NSW as a map, drawn on the server. Each power station is a circle at its real location, sized by
// area to what it's making right now; arrows at the state borders show power bought from or sold to neighbours, and
// a soft patch over the east coast stands for rooftop solar, which has no single location.
// Sized for a 320-wide viewBox like the flow, so 14-unit labels stay at 11 px or more down to 252 px wide.
import type { DatabaseSync } from 'node:sqlite';
import { esc, f, mwText } from './html.ts';
import { project, VIEW_W, VIEW_H, NSW_PATH, ACT_PATH, NEIGHBOURS_PATH } from './nsw-outline.ts';
import type { Picture } from '../engine/picture.ts';
import type { Neighbour } from '../sources/dispatch.ts';

export type Station = { name: string; fuel: string; lat: number; lng: number; capacityMw: number; mw: number | null };

const FONT = 14;
const CHAR_W = FONT * 0.6;  // generous average glyph width, so label boxes are never smaller than the text
const R_PER_ROOT_MW = 0.28; // circle radius = √MW × this: about 15 units for a 2,900 MW coal station
const R_MIN = 1.5;          // smallest running station, still visible
const R_OFF = 2.5;          // hollow ring for a station making nothing
const HIT_R = 28;           // 22 px or more down to 252 px wide
const LABELLED = 5;

// Where each link crosses the border, and which way is "out of NSW".
const LINKS: Record<Neighbour, { lat: number; lng: number; out: [number, number] }> = {
  Queensland: { lat: -29.06, lng: 151.5, out: [0, -1] },
  Victoria: { lat: -36.1, lng: 147, out: [0, 1] },
  'South Australia': { lat: -33.2, lng: 141, out: [-1, 0] },
};

const FUEL_WORDS: Record<string, string> = { battery: 'big battery', distillate: 'diesel and oil' };
const fuelClass = (fuel: string) =>
  ['coal', 'gas', 'hydro', 'wind', 'solar', 'battery'].includes(fuel) ? `f-${fuel}` : 'f-other';

// Unit readings arrive every 5 minutes. Older than 15 minutes (two missed runs plus NEMWeb's lag) they no longer
// describe "now", so the station shows "live output unavailable"; the border arrows use the same limit.
const UNIT_MAX_AGE = 15 * 60_000;

// Each NSW station with the sum of its units' latest output. unit_now holds every NEM unit, so only the DUIDs listed
// against a NSW station count. Idle units can read slightly negative: a station never shows below zero.
export function stationsFor(db: DatabaseSync, now: number): Station[] {
  const rows = db.prepare(`SELECT f.name, f.fuel, f.lat, f.lng, f.capacity_mw AS capacityMw,
      (SELECT SUM(u.mw) FROM json_each(f.duids) j JOIN unit_now u ON u.duid = j.value AND u.ts >= ?) AS mw
    FROM facilities f ORDER BY f.name`).all(now - UNIT_MAX_AGE) as Station[];
  return rows.map((r) => ({ ...r, mw: r.mw === null ? null : Math.max(0, r.mw) }));
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const inView = (b: Box) => b.x0 >= 2 && b.x1 <= VIEW_W - 2 && b.y0 >= 2 && b.y1 <= VIEW_H - 2;

// A one-line label beside a point: right, left, above, below, then the four corners, whichever first stays in view
// and clear of everything already placed. Crowded stations get a second, wider ring with a short leader line; if
// nothing is clear the label goes where it covers least.
function placeLabel(s: string, x: number, y: number, r: number, taken: Box[]): string {
  const w = s.length * CHAR_W, h = FONT;
  const at = (tx: number, ty: number, anchor: string, d: number) => {
    const x0 = anchor === 'start' ? tx : anchor === 'end' ? tx - w : tx - w / 2;
    return { tx, ty, anchor, d, box: { x0, y0: ty - h * 0.8, x1: x0 + w, y1: ty + h * 0.25 } };
  };
  const ring = (d: number) => [
    at(x + d, y + h / 3, 'start', d), at(x - d, y + h / 3, 'end', d), at(x, y - d - 3, 'middle', d), at(x, y + d + h - 2, 'middle', d),
    at(x + d, y - d, 'start', d), at(x - d, y - d, 'end', d), at(x + d, y + d + h / 2, 'start', d), at(x - d, y + d + h / 2, 'end', d),
  ];
  const tries = [...ring(r + 3), ...ring(r + 18)].filter((t) => inView(t.box));
  const crowding = (t: (typeof tries)[number]) => taken.reduce((n, b) => n + overlap(b, t.box), 0);
  const pick = tries.find((t) => crowding(t) === 0)
    ?? tries.reduce<(typeof tries)[number] | undefined>((a, t) => (!a || crowding(t) < crowding(a) ? t : a), undefined)
    ?? at(x + r + 3, y + h / 3, 'start', r + 3);
  taken.push(pick.box);
  let leader = '';
  if (pick.d > r + 3) {
    // From the circle's edge to the nearest point of the label.
    const lx = Math.min(Math.max(x, pick.box.x0), pick.box.x1), ly = Math.min(Math.max(y, pick.box.y0), pick.box.y1);
    const len = Math.hypot(lx - x, ly - y) || 1;
    leader = `<path class="leader" d="M${f(x + ((lx - x) / len) * (r + 1))} ${f(y + ((ly - y) / len) * (r + 1))}L${f(lx)} ${f(ly)}"/>`;
  }
  return leader + text(pick.tx, pick.ty, s, pick.anchor).replace('<text', '<text class="name"');
}

const text = (x: number, y: number, s: string, anchor = 'start') =>
  `<text x="${f(x)}" y="${f(y)}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}>${esc(s)}</text>`;

// Lines of text with the first baseline at y, each line below the last, clamped so the widest stays inside the view.
function placeLines(lines: string[], x: number, y: number, anchor: 'start' | 'end', taken: Box[]): string {
  const w = Math.max(...lines.map((l) => l.length * CHAR_W));
  const cx = anchor === 'start' ? Math.min(x, VIEW_W - 2 - w) : Math.max(x, 2 + w);
  const step = FONT + 1;
  taken.push({ x0: anchor === 'start' ? cx : cx - w, y0: y - FONT * 0.8, x1: anchor === 'start' ? cx + w : cx, y1: y + (lines.length - 1) * step + FONT * 0.25 });
  return lines.map((l, i) => text(cx, y + i * step, l, anchor)).join('');
}

type Drawn = { shape: string; label: string };

// An arrow across the border, thickness by flow: pointing into NSW when buying, out when selling.
function arrow(neighbour: Neighbour, mw: number, buying: boolean, taken: Box[]): Drawn {
  const { lat, lng, out } = LINKS[neighbour];
  const [bx, by] = project(lat, lng);
  const w = Math.min(10, 2.5 + mw / 200);
  const outside: [number, number] = [bx + out[0] * 30, by + out[1] * 30];
  const inside: [number, number] = [bx - out[0] * 12, by - out[1] * 12];
  const [from, to] = buying ? [outside, inside] : [inside, outside];
  const dx = (to[0] - from[0]) / 42, dy = (to[1] - from[1]) / 42; // unit vector along the arrow
  const nx = -dy, ny = dx;                                       // and across it
  const head = w + 6, half = w / 2, wing = w / 2 + 4;
  const neck: [number, number] = [to[0] - dx * head, to[1] - dy * head];
  const pts = [
    [from[0] + nx * half, from[1] + ny * half], [neck[0] + nx * half, neck[1] + ny * half], [neck[0] + nx * wing, neck[1] + ny * wing],
    to, [neck[0] - nx * wing, neck[1] - ny * wing], [neck[0] - nx * half, neck[1] - ny * half], [from[0] - nx * half, from[1] - ny * half],
  ];
  taken.push({ x0: Math.min(from[0], to[0]) - wing, y0: Math.min(from[1], to[1]) - wing, x1: Math.max(from[0], to[0]) + wing, y1: Math.max(from[1], to[1]) + wing });
  const words = buying ? `+${mwText(mw)} from ${neighbour}` : `${mwText(mw)} to ${neighbour}`;
  // The label sits left of the outside end of the arrow, on one line when it fits there, else as figure over name
  // (South Australia's always on two lines, above its arrow at the left edge).
  const [ox, oy] = outside;
  const two = [words.slice(0, -neighbour.length - 1), neighbour];
  const left = ox - wing - 3;
  const lines = neighbour === 'South Australia' || left - words.length * CHAR_W < 2 ? two : [words];
  const step = FONT + 1;
  const label = neighbour === 'Queensland' ? placeLines(lines, left, oy + FONT * 0.8, 'end', taken)
    : neighbour === 'Victoria' ? placeLines(lines, left, oy - 2 - (lines.length - 1) * step, 'end', taken)
    : placeLines(lines, 3, by - wing - 4 - step, 'start', taken);
  return {
    shape: `<g class="arrow f-import" data-neighbour="${esc(neighbour)}" data-w="${f(w)}" tabindex="-1" role="img" aria-label="${esc(words)}">`
      + `<title>${esc(words)}</title><polygon points="${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' ')}"/></g>`,
    label,
  };
}

// A soft patch over Newcastle, Sydney and Wollongong, where most rooftop panels are, labelled out to sea.
function rooftop(mw: number, taken: Box[]): Drawn {
  const [cx, cy] = project(-33.75, 150.95);
  const words = `Rooftop solar on about 1 million homes: ${mwText(mw)}`;
  const lines = ['Rooftop solar on', 'about 1 million', `homes: ${mwText(mw)}`];
  const x = VIEW_W - 3, [, y] = project(-35.3, 150);
  const x0 = x - Math.max(...lines.map((l) => l.length)) * CHAR_W;
  taken.push({ x0, y0: y - FONT, x1: x, y1: y + (lines.length - 1) * (FONT + 1) + 3 });
  const [lx, ly] = project(-34.35, 151.2); // the leader runs from the patch's southern end to the label
  return {
    shape: `<g class="roof" tabindex="-1" role="img" aria-label="${esc(words)}"><title>${esc(words)}</title>`
      + `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="20" ry="46" transform="rotate(28 ${f(cx)} ${f(cy)})" fill="url(#map-roof)"/>`
      + `<path class="leader" d="M${f(lx)} ${f(ly)}L${f(x - 40)} ${f(y - FONT - 2)}"/></g>`,
    label: `<text text-anchor="end">${lines.map((l, i) => `<tspan x="${x}" y="${f(y + i * (FONT + 1))}">${esc(l)}</tspan>`).join('')}</text>`,
  };
}

const running = (s: Station) => s.mw !== null && Math.round(s.mw) > 0;
const radius = (mw: number) => Math.max(R_MIN, Math.sqrt(mw) * R_PER_ROOT_MW);

function station(s: Station): string {
  const [x, y] = project(s.lat, s.lng);
  const on = running(s);
  const fuel = FUEL_WORDS[s.fuel] ?? s.fuel;
  const now = s.mw === null ? 'live output unavailable' : !on ? 'not running now'
    : `${mwText(s.mw!)} now${s.capacityMw > 0 ? `, ${Math.round((s.mw! / s.capacityMw) * 100)}% of its maximum` : ''}`;
  const name = `${s.name}, ${fuel}, ${now}`;
  const r = on ? radius(s.mw!) : R_OFF;
  return `<g class="stn ${fuelClass(s.fuel)}" tabindex="-1" role="img" aria-label="${esc(name)}"><title>${esc(name)}</title>`
    + `<circle class="hit" cx="${f(x)}" cy="${f(y)}" r="${HIT_R}"/>`
    + `<circle class="dot${on ? '' : ' off'}" cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/></g>`;
}

export function mapSvg(p: Picture, stations: Station[]): string {
  const taken: Box[] = [];
  const drawn: Drawn[] = [];

  const roof = p.sources.find((s) => s.key === 'rooftop');
  if (roof) drawn.push(rooftop(roof.mw, taken));
  for (const s of p.sources) if (s.key === 'import' && s.neighbour) drawn.push(arrow(s.neighbour, s.mw, true, taken));
  for (const s of p.sinks) if (s.key === 'export' && s.neighbour) drawn.push(arrow(s.neighbour, s.mw, false, taken));

  // Biggest first, so smaller stations sit on top and stay tappable.
  const byOutput = [...stations].sort((a, b) => (b.mw ?? -1) - (a.mw ?? -1));
  const top = byOutput.filter(running).slice(0, LABELLED).map((s) => {
    const [x, y] = project(s.lat, s.lng);
    const r = radius(s.mw!);
    taken.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
    return { s, x, y, r };
  });
  const names = top.map(({ s, x, y, r }) => placeLabel(s.name, x, y, r, taken));

  // One tab stop: the first focusable item in DOM order (rooftop, arrow or station); grid.js moves it with the arrow keys.
  const shapes = (drawn.map((d) => d.shape).join('') + byOutput.map(station).join('')).replace('tabindex="-1"', 'tabindex="0"');
  return `<svg class="map" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="group" aria-labelledby="power-summary">`
    + `<defs><radialGradient id="map-roof"><stop offset="0" class="roof-stop" stop-opacity="0.55"/><stop offset="1" class="roof-stop" stop-opacity="0"/></radialGradient></defs>`
    + `<path class="near" d="${NEIGHBOURS_PATH}"/><path class="land" d="${NSW_PATH}"/><path class="act" d="${ACT_PATH}"/>`
    + shapes
    // Words go on top of everything; the shapes above already carry them for screen readers.
    + `<g class="labels" aria-hidden="true">${drawn.map((d) => d.label).join('')}${names.join('')}</g></svg>`;
}
