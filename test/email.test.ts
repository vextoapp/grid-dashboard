import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { runEmail } from '../src/email-run.ts';
import type { Me } from '../src/engine/types.ts';
import { localMs } from '../src/time.ts';

const me: Me = { plan: { type: 'flat-solar', flatC: 31.5, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5, home: true }, byd: { kwhToAdd: 8, chargerKw: 2.3, away: [] } };
const env = { RESEND_API_KEY: 'k', GRID_EMAIL_TO: 'me@example.com' };

test('the daily email is sent once per day', async () => {
  const db = openDb(':memory:');
  const sent: string[] = [];
  const send = async (_b: unknown, key: string) => { sent.push(key); };
  const wed = localMs('2026-12-02', '18:00');
  await runEmail(db, wed, me, env, send);
  await runEmail(db, wed + 60_000, me, env, send);
  assert.deepEqual(sent, ['grid-daily-2026-12-02']);
});

test('on Sunday the weekly summary goes too', async () => {
  const db = openDb(':memory:');
  const sent: string[] = [];
  await runEmail(db, localMs('2026-12-06', '18:00'), me, env, async (_b, key) => { sent.push(key); });
  assert.deepEqual(sent.sort(), ['grid-daily-2026-12-06', 'grid-weekly-2026-12-06']);
});

test('without a Resend key nothing is sent and it says so', async () => {
  const db = openDb(':memory:');
  let called = false;
  const line = await runEmail(db, localMs('2026-12-02', '18:00'), me, {}, async () => { called = true; });
  assert.equal(called, false);
  assert.match(line, /not emailed/);
});

test('recommendations are stored for the accuracy check', async () => {
  const db = openDb(':memory:');
  await runEmail(db, localMs('2026-12-02', '18:00'), me, {}, async () => {});
  assert.ok((db.prepare("SELECT count(*) AS n FROM recommendations WHERE day = '2026-12-03'").get() as { n: number }).n > 0);
});
