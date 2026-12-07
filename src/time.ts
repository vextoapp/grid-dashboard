// Time helpers. Storage is epoch ms (UTC). Market data is NEM time (UTC+10, no daylight saving).
// Everything shown to people is Canberra time (Australia/Sydney, with daylight saving).
const TZ = 'Australia/Sydney';
const HOUR = 3_600_000;
const parts = new Intl.DateTimeFormat('en-AU', {
  timeZone: TZ, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const short = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
const day = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, day: 'numeric', month: 'short' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "2026/12/02 18:00:00" or "2026-12-02 18:00:00", read as NEM time.
export function nemToMs(s: string): number {
  const m = /^(\d{4})[/-](\d{2})[/-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) throw new Error(`Bad NEM time: ${s}`);
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) - 10 * HOUR;
}

// The NEM-time "naive" ISO string APIs expect, e.g. "2026-12-02T18:00:00".
export function msToNemIso(ms: number): string {
  return new Date(ms + 10 * HOUR).toISOString().slice(0, 19);
}

export function localParts(ms: number): { date: string; hhmm: string; weekday: number } {
  const p: Record<string, string> = {};
  for (const x of parts.formatToParts(ms)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}`, weekday: WEEKDAYS.indexOf(p.weekday) };
}

// Epoch ms of a Canberra wall-clock time. On the autumn repeat hour it takes the first occurrence;
// a spring-forward time that doesn't exist resolves to an hour later.
export function localMs(date: string, hhmm: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const base = Date.UTC(y, mo - 1, d, h, mi);
  for (const offset of [11, 10]) {
    const ms = base - offset * HOUR;
    const lp = localParts(ms);
    if (lp.date === date && lp.hhmm === hhmm) return ms;
  }
  return base - 10 * HOUR;
}

// Minutes since midnight for "HH:MM" ("24:00" gives 1440).
export function hhmmMinutes(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

export function slotStart(ms: number, minutes = 30): number {
  const size = minutes * 60_000;
  return Math.floor(ms / size) * size;
}

export function fmtTime(ms: number): string {
  return short.format(ms).replace(/\s/g, ' ').toLowerCase();
}

export function fmtRange(a: number, b: number): string {
  return `${fmtTime(a)}–${fmtTime(b)}`;
}

// "14 Oct"
export function fmtDay(ms: number): string {
  return day.format(ms);
}
