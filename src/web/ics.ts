// iCalendar feed of the best window per appliance. Times in UTC; calendar apps show them in local time.
import type { Appliance, Window } from '../engine/types.ts';
import { ATTRIBUTION } from './html.ts';

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

export function buildIcs(windows: { appliance: Appliance; best: Window }[], name: string, now = Date.now()): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Grid Dashboard//grid.wattsweekly.com//EN', 'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${text(name)}`, `X-WR-CALDESC:${text(`${ATTRIBUTION}. Non-commercial use.`)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ];
  for (const { appliance, best } of windows) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${appliance.id}-${best.start}@grid.wattsweekly.com`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(best.start)}`,
      `DTEND:${stamp(best.end)}`,
      `SUMMARY:Best time: ${text(appliance.label)}`,
      `DESCRIPTION:${text(`${best.costC !== null ? `About ${best.costC.toFixed(1)}c/kWh, ` : ''}${Math.round(best.gKwh)} g CO2/kWh${best.typical ? ' (typical pattern, not forecast)' : ''}. https://grid.wattsweekly.com. ${ATTRIBUTION}.`)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
