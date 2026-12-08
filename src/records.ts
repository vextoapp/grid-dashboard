// "This year on the grid": four records worked out from the stored history (about a year of 30-minute rows,
// then 5-minute rows). A year of 5-minute rows is about 105k, too many to parse in JS once an hour on the Pi, so:
// negative-price hours are summed in SQL over every row, and the renewable-share records read only the rows on the
// half hour (as patterns.ts does), at most 17.5k a year, so the greenest moment is to the nearest half hour.
import type { DatabaseSync } from 'node:sqlite';
import { actual } from './engine/slots.ts';
import { hourlyPattern } from './patterns.ts';
import { esc } from './web/html.ts';
import { fmtDay, fmtTime, localMs, localParts } from './time.ts';

export type Records = {
  greenest: { ts: number; share: number } | null; // past 365 days, on the half hour
  vsLastYear: { month: string; points: number } | null; // null until 13 months of data
  greenestDayThisMonth: { day: number; share: number } | null;
  negativeHours: number; // past 365 days; 30m rows count 0.5 h, 5m rows 1/12 h
  greenestHour: number | null; // 0–23 on a typical day
};

const DAY = 86_400_000;
const HALF = 1_800_000;
const FIVE = 300_000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Mean = { sum: number; n: number };
const add = (m: Mean, share: number) => { m.sum += share; m.n++; };
const mean = (m: Mean) => (m.n > 0 ? m.sum / m.n : null);

// Each row lasts until the next one (up to 30 minutes), which tells 30-minute rows from 5-minute rows. SQLite walks
// the primary key in order, and only numbers go through the window. An empty mix ('{}') is not a reading, as in actual().
function negativeHours(db: DatabaseSync, from: number): number {
  const r = db.prepare(`SELECT SUM(MIN(COALESCE(next, ts + ${FIVE}) - ts, ${HALF})) AS ms FROM (
      SELECT ts, negative, LEAD(ts) OVER (ORDER BY ts) AS next FROM (
        SELECT ts, price < 0 AND mix != '{}' AS negative FROM grid_5m WHERE ts >= ? AND mix IS NOT NULL))
    WHERE negative`).get(from) as { ms: number | null };
  return (r.ms ?? 0) / 3_600_000;
}

export function yearRecords(db: DatabaseSync, now: number): Records {
  const yearAgo = now - 365 * DAY;
  const [y, mo] = localParts(now).date.split('-').map(Number);
  const monthStart = localMs(`${y}-${String(mo).padStart(2, '0')}-01`, '00:00');
  const lastStart = localMs(`${y - 1}-${String(mo).padStart(2, '0')}-01`, '00:00');
  // Compare the month so far with the same stretch of the month a year ago.
  const lastEnd = lastStart + (now - monthStart);

  const first = (db.prepare('SELECT min(ts) AS ts FROM grid_5m WHERE mix IS NOT NULL').get() as { ts: number | null }).ts;
  const haveLastYear = first !== null && first <= lastStart + DAY;

  let greenest: Records['greenest'] = null;
  const thisMonth: Mean = { sum: 0, n: 0 };
  const lastMonth: Mean = { sum: 0, n: 0 };
  const days = new Map<string, Mean>();

  const rows = db.prepare(`SELECT ts, price, mix, emissions_t FROM grid_5m
    WHERE ts >= ? AND ts % ${HALF} = 0 AND mix IS NOT NULL ORDER BY ts`).iterate(Math.min(yearAgo, lastStart)) as
    Iterable<{ ts: number; price: number | null; mix: string; emissions_t: number | null }>;
  for (const r of rows) {
    const a = actual(r);
    if (!a) continue;
    if (r.ts >= yearAgo && (!greenest || a.share > greenest.share)) greenest = { ts: r.ts, share: a.share };
    if (r.ts >= monthStart) {
      add(thisMonth, a.share);
      const date = localParts(r.ts).date;
      add(days.get(date) ?? days.set(date, { sum: 0, n: 0 }).get(date)!, a.share);
    } else if (haveLastYear && r.ts >= lastStart && r.ts < lastEnd) {
      add(lastMonth, a.share);
    }
  }

  let greenestDayThisMonth: Records['greenestDayThisMonth'] = null;
  for (const [date, m] of days) {
    const share = mean(m)!;
    if (!greenestDayThisMonth || share > greenestDayThisMonth.share) greenestDayThisMonth = { day: Number(date.slice(8)), share };
  }
  const cur = mean(thisMonth), prev = mean(lastMonth);
  return {
    greenest,
    vsLastYear: cur !== null && prev !== null ? { month: MONTHS[mo - 1], points: (cur - prev) * 100 } : null,
    greenestDayThisMonth,
    negativeHours: negativeHours(db, yearAgo),
    greenestHour: typicalGreenestHour(db, now),
  };
}

// Average the weekday-by-hour pattern over the week and take the hour with the lowest emissions.
function typicalGreenestHour(db: DatabaseSync, now: number): number | null {
  const byHour = new Map<number, { g: number; n: number }>();
  for (const c of hourlyPattern(db, now)) {
    const h = byHour.get(c.hour) ?? byHour.set(c.hour, { g: 0, n: 0 }).get(c.hour)!;
    h.g += c.gKwh * c.n;
    h.n += c.n;
  }
  let best: { hour: number; g: number } | null = null;
  for (const [hour, h] of byHour) if (!best || h.g / h.n < best.g) best = { hour, g: h.g / h.n };
  return best?.hour ?? null;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const NONE = { big: '—', line: 'Not enough data yet' };

function tile(title: string, big: string, line: string): string {
  return `<li class="record"><h3>${esc(title)}</h3><p class="big">${esc(big)}</p><p class="line">${esc(line)}</p></li>`;
}

export function recordsStrip(r: Records): string {
  const greenest = r.greenest
    ? { big: pct(r.greenest.share), line: `renewable at ${fmtTime(r.greenest.ts)}, ${fmtDay(r.greenest.ts)}` }
    : NONE;
  const compare = r.vsLastYear
    ? (() => {
        const p = Math.round(r.vsLastYear.points * 10) / 10;
        return {
          title: `${r.vsLastYear.month} so far vs last year`,
          big: p === 0 ? 'No change' : `${p > 0 ? '+' : '−'}${Math.abs(p).toFixed(1)} points`,
          line: 'renewable share, compared with the same days a year ago',
        };
      })()
    : r.greenestDayThisMonth
      ? { title: 'Greenest day this month', big: pct(r.greenestDayThisMonth.share), line: `renewable on the ${ordinal(r.greenestDayThisMonth.day)}` }
      : { title: 'This month vs last year', ...NONE };
  const hour = r.greenestHour === null
    ? NONE
    : { big: fmtTime(localMs('2026-01-01', `${String(r.greenestHour).padStart(2, '0')}:00`)), line: 'is usually when the grid is cleanest' };
  const hours = Math.round(r.negativeHours);
  return `<section id="records">
  <h2>This year on the grid</h2>
  <p class="intro">The grid’s year so far. <a href="/patterns">See the full patterns over the year</a></p>
  <ul class="records">
    ${tile('Greenest moment of the year', greenest.big, greenest.line)}
    ${tile(compare.title, compare.big, compare.line)}
    ${tile('Hours with negative prices', `${hours.toLocaleString('en-AU')} ${hours === 1 ? 'hour' : 'hours'}`, 'in the past year, when generators paid to supply power')}
    ${tile('Greenest hour on a typical day', hour.big, hour.line)}
  </ul>
</section>`;
}
