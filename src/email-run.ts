// The 18:00 job: store tomorrow's recommendations, email them, and on Sundays also email the week's summary.
// Each email is sent at most once (emails table + Resend idempotency key).
import type { DatabaseSync } from 'node:sqlite';
import type { Me } from './engine/types.ts';
import { buildSlots } from './engine/slots.ts';
import { bestWindow, bydAppliance, worstWindow } from './engine/advise.ts';
import { myAppliances } from './engine/config.ts';
import { storeRecommendations, chargeSavings, accuracy } from './proof.ts';
import { hourlyPattern, greenestHour, cheapestHour } from './patterns.ts';
import { renderDaily, renderWeekly, type Email } from './render-email.ts';
import { localParts } from './time.ts';

const DAY = 86_400_000;
export type Send = (body: unknown, idempotencyKey: string) => Promise<void>;

export async function runEmail(db: DatabaseSync, now: number, me: Me, env: Record<string, string | undefined>, send: Send): Promise<string> {
  storeRecommendations(db, me, now);
  const today = localParts(now);
  const tomorrow = localParts(now + DAY);
  const slots = buildSlots(db, now, me.plan);
  const appliances = myAppliances(me).map((a) => (a.id === 'byd' ? bydAppliance(me, tomorrow.weekday) : a));
  const windows = appliances.map((appliance) => ({ appliance, best: bestWindow(slots, appliance, me.plan), worst: worstWindow(slots, appliance, me.plan) }));

  const emails: { key: string; email: Email }[] = [{ key: `grid-daily-${today.date}`, email: renderDaily(windows, tomorrow.date) }];
  if (today.weekday === 0) {
    const cells = hourlyPattern(db, now, 7);
    emails.push({
      key: `grid-weekly-${today.date}`,
      email: renderWeekly({
        weekEnding: today.date, greenest: greenestHour(cells), cheapest: cheapestHour(cells),
        savings: chargeSavings(db, me, now - 7 * DAY, now), accuracy: accuracy(db, me, now, 7),
      }),
    });
  }

  if (!env.RESEND_API_KEY || !env.GRID_EMAIL_TO) return `${emails.map((e) => e.key).join(', ')}: not emailed (no RESEND_API_KEY/GRID_EMAIL_TO)`;
  const lines: string[] = [];
  for (const { key, email } of emails) {
    if (db.prepare('SELECT 1 FROM emails WHERE key = ?').get(key)) {
      lines.push(`${key}: already sent`);
      continue;
    }
    try {
      await send({ from: env.GRID_EMAIL_FROM || 'Grid Dashboard <grid@vexto.app>', to: [env.GRID_EMAIL_TO], ...email }, key);
      db.prepare('INSERT INTO emails (key, sent_at) VALUES (?, ?)').run(key, now);
      lines.push(`${key}: sent`);
    } catch (e) {
      lines.push(`${key}: not sent (${(e as Error).message})`);
    }
  }
  return lines.join('\n');
}
