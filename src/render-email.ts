// The evening and weekly emails: plain text plus simple HTML.
import { esc } from './web/html.ts';
import { adviceText, type ApplianceAdvice } from './web/page-home.ts';
import { fmtRange } from './time.ts';
import type { Cell } from './patterns.ts';

export type Email = { subject: string; html: string; text: string };
const PRIVATE_URL = 'https://grid.vexto.app/me';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;
const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

function wrap(title: string, paragraphs: string[]): string {
  return `<!doctype html><html><body style="font:16px/1.5 -apple-system,Segoe UI,Inter,sans-serif;color:#1c2b33;max-width:36rem">
<h1 style="font:600 22px Georgia,serif">${esc(title)}</h1>
${paragraphs.map((p) => `<p>${p}</p>`).join('\n')}
<p><a href="${PRIVATE_URL}" style="color:#2f8f6b">Open your grid page</a></p>
</body></html>`;
}

export function renderDaily(windows: ApplianceAdvice[], date: string): Email {
  const byd = windows.find((w) => w.appliance.id === 'byd');
  const subject = byd?.best ? `Tomorrow: charge the BYD ${fmtRange(byd.best.start, byd.best.end)}` : `Tomorrow's best times (${date})`;
  const lines = windows.map((w) => {
    const avoid = w.worst && w.best && w.worst.start !== w.best.start ? ` Avoid ${fmtRange(w.worst.start, w.worst.end)}.` : '';
    return { label: w.appliance.label, advice: `${adviceText(w)}.${avoid}` };
  });
  return {
    subject,
    text: `${lines.map((l) => `${l.label}: ${l.advice}`).join('\n')}\n\n${PRIVATE_URL}`,
    html: wrap(subject, lines.map((l) => `<strong>${esc(l.label)}</strong><br>${esc(l.advice)}`)),
  };
}

export type Weekly = {
  weekEnding: string;
  greenest: Cell | null;
  cheapest: Cell | null;
  savings: { charges: number; savedC: number; savedKgCo2: number; inGoodWindow: number };
  accuracy: { appliance: string; avgGapC: number; avgGapG: number; n: number }[];
};

export function renderWeekly(w: Weekly): Email {
  const subject = `Your grid week to ${w.weekEnding}`;
  const parts = [
    w.greenest ? `The greenest hour this week was ${DAYS[w.greenest.weekday]} at ${hourLabel(w.greenest.hour)} (${Math.round(w.greenest.gKwh)} g CO₂/kWh).` : 'Not enough data for this week’s greenest hour yet.',
    w.cheapest && w.cheapest.price !== null ? `The cheapest wholesale hour was ${DAYS[w.cheapest.weekday]} at ${hourLabel(w.cheapest.hour)}.` : '',
    w.savings.charges
      ? `${w.savings.inGoodWindow} of ${w.savings.charges} charges were in a good window. Compared with plugging in at 6 pm you saved ${aud.format(w.savings.savedC / 100)} and ${w.savings.savedKgCo2.toFixed(1)} kg CO₂.`
      : 'No BYD charges were logged this week.',
    ...w.accuracy.map((a) => `Advice for ${a.appliance} was on average ${a.avgGapC.toFixed(1)}c/kWh from the best window in hindsight (${a.n} days).`),
  ].filter(Boolean);
  return { subject, text: `${parts.join('\n\n')}\n\n${PRIVATE_URL}`, html: wrap(subject, parts.map(esc)) };
}
