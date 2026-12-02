// Entry point for grid-collect.timer: one run, then exit.
import { openDb } from './db.ts';
import { runCollect, realDeps } from './collect-run.ts';

const db = openDb();
const lines = await runCollect(db, Date.now(), realDeps(process.env));
if (lines.length) console.log(lines.join('\n'));
db.close();
