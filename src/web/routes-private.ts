// Private routes, only reached on grid.vexto.app (behind Cloudflare Access) or localhost in development.
import type { Ctx, Req, Res } from './routes.ts';
import { renderMe } from './page-me.ts';
import { buildView } from './view.ts';
import { liveSolar, logCharge, todayCost } from '../me-model.ts';
import { accuracy, batterySizing, chargeSavings } from '../proof.ts';
import { myAppliances } from '../engine/config.ts';
import { bydAppliance } from '../engine/advise.ts';
import { localParts } from '../time.ts';

const ALLOWED_ORIGIN = /^(https:\/\/grid\.vexto\.app|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const DAY = 86_400_000;

export function privateRoute(req: Req, ctx: Ctx): Res | null {
  const me = ctx.me;
  const path = req.url.pathname;
  if (path === '/me/charge' && req.method === 'POST') {
    if (!ALLOWED_ORIGIN.test(req.headers.origin ?? '')) return { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Forbidden' };
    const kwh = Number(new URLSearchParams(req.body ?? '').get('kwh'));
    const amount = Number.isFinite(kwh) && kwh > 0 && kwh <= 100 ? kwh : (me?.byd.kwhToAdd ?? 0);
    if (amount <= 0) return { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Enter how many kWh you added.' };
    logCharge(ctx.db, ctx.now, amount);
    return { status: 303, headers: { location: '/me' }, body: '' };
  }
  if (path === '/me' && (req.method === 'GET' || req.method === 'HEAD')) {
    if (!me) return { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Add /etc/grid-dashboard/me.json to see your own plan (see README).' };
    const appliances = myAppliances(me).map((a) => (a.id === 'byd' ? bydAppliance(me, localParts(ctx.now).weekday) : a));
    const home = buildView(ctx.db, ctx.now, me.plan, me.plan.type, 'evoenergy', appliances);
    const html = renderMe({
      home,
      solarNowKw: liveSolar(ctx.db, ctx.now),
      estimatedSolarKw: home.slots[0]?.solarKw ?? 0,
      today: todayCost(ctx.db, me, ctx.now),
      savings: chargeSavings(ctx.db, me, ctx.now - 30 * DAY, ctx.now),
      accuracy: accuracy(ctx.db, me, ctx.now),
      battery: batterySizing(ctx.db, me),
      kwhToAdd: me.byd.kwhToAdd,
    });
    return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: html };
  }
  return null;
}
