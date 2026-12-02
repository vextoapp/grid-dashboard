// Entry point for grid-collect.timer: one run, then exit.
import { openDb } from './db.ts';
import { runCollect, realDeps } from './collect-run.ts';
import { loadMeSafe } from './engine/config.ts';
import { readerPlan } from './engine/defaults.ts';
import { buildSlots, liveNow } from './engine/slots.ts';
import { verdictNow } from './engine/advise.ts';
import { setLed } from './led.ts';

const db = openDb();
const lines = await runCollect(db, Date.now(), realDeps(process.env));
if (lines.length) console.log(lines.join('\n'));

// The LED follows the verdict for Mohammad's plan (or a typical reader's, without me.json).
try {
  const now = Date.now();
  const plan = loadMeSafe()?.plan ?? readerPlan('flat-solar', 'evoenergy');
  const verdict = verdictNow(buildSlots(db, now, plan), plan, 2.3, liveNow(db, now));
  if (setLed(verdict)) console.log(`led: ${verdict}`);
} catch (e) {
  console.log(`led: failed (${(e as Error).message})`);
}
db.close();
