// Entry point for grid-email.timer (18:00 Canberra time).
import { openDb } from './db.ts';
import { loadMe } from './engine/config.ts';
import { postJson } from './http.ts';
import { runEmail } from './email-run.ts';

const me = loadMe();
if (!me) {
  console.log('No /etc/grid-dashboard/me.json: nothing to email.');
} else {
  const db = openDb();
  const env = process.env;
  console.log(await runEmail(db, Date.now(), me, env, async (body, key) => {
    await postJson(`${env.RESEND_BASE ?? 'https://api.resend.com'}/emails`, body, { authorization: `Bearer ${env.RESEND_API_KEY}`, 'idempotency-key': key }, 30_000);
  }));
  db.close();
}
