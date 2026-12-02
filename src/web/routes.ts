// Request routing, kept pure (request in, response out) so it's tested without a socket.
// grid.wattsweekly.com is public and cached at Cloudflare's edge. grid.vexto.app is private (Cloudflare Access).
// Any other host (localhost) is treated as private, for development.
import type { DatabaseSync } from 'node:sqlite';
import { readPlanParams } from './params.ts';
import { buildView, ViewCache } from './view.ts';
import { renderHome, type HomeView } from './page-home.ts';
import { renderEmbed } from './page-embed.ts';
import { renderPatterns } from './page-patterns.ts';
import { nowJson } from './api.ts';
import { buildIcs } from './ics.ts';
import { hourlyPattern } from '../patterns.ts';
import type { Me } from '../engine/types.ts';

export const PUBLIC_HOST = 'grid.wattsweekly.com';

export type Ctx = { db: DatabaseSync; now: number; statics: Map<string, { type: string; body: Buffer }>; me: Me | null };
export type Req = { method: string; host: string; url: URL; headers: Record<string, string | undefined>; body?: string };
export type Res = { status: number; headers: Record<string, string>; body: string | Buffer };

const views = new ViewCache<HomeView>(50);
let patternsCache: { at: number; html: string } | null = null;

const html = (body: string): Res => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body });
const notFound = (): Res => ({ status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Not found' });

function publicView(url: URL, ctx: Ctx): HomeView {
  const p = readPlanParams(url);
  const key = `${p.type}|${p.distributor}|${p.custom.rate}|${p.custom.fit}`;
  return views.get(key, ctx.now, () => buildView(ctx.db, ctx.now, p.plan, p.type, p.distributor, undefined, p.custom));
}

function publicRoute(req: Req, ctx: Ctx): Res | null {
  const path = req.url.pathname;
  if (path === '/') return html(renderHome(publicView(req.url, ctx)));
  if (path === '/embed') return html(renderEmbed(publicView(req.url, ctx)));
  if (path === '/patterns') {
    if (!patternsCache || ctx.now - patternsCache.at > 3_600_000) {
      patternsCache = { at: ctx.now, html: renderPatterns(hourlyPattern(ctx.db, ctx.now, 90), 90) };
    }
    return html(patternsCache.html);
  }
  if (path === '/api/now.json') {
    return { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }, body: JSON.stringify(nowJson(publicView(req.url, ctx))) };
  }
  if (path === '/calendar.ics') {
    const v = publicView(req.url, ctx);
    const only = req.url.searchParams.get('appliance');
    const windows = v.windows.filter((w) => w.best && (!only || w.appliance.id === only)).map((w) => ({ appliance: w.appliance, best: w.best! }));
    return { status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8' }, body: buildIcs(windows, 'Grid: best times', ctx.now) };
  }
  const file = ctx.statics.get(path);
  if (file) return { status: 200, headers: { 'content-type': file.type, 'cache-control': 'public, max-age=86400' }, body: file.body };
  return null;
}

export function route(req: Req, ctx: Ctx, privateRoute?: (req: Req, ctx: Ctx) => Res | null): Res {
  const host = req.host.toLowerCase().replace(/:\d+$/, '');
  const isPublic = host === PUBLIC_HOST || host === 'public.localhost'; // public.localhost: local preview of the public site
  let res: Res | null = null;
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'POST') {
    if (!isPublic && req.method !== 'POST' && req.url.pathname === '/') {
      res = { status: 302, headers: { location: '/me' }, body: '' };
    } else if (!isPublic && privateRoute) {
      res = privateRoute(req, ctx);
    }
    if (!res && req.method !== 'POST') res = publicRoute(req, ctx);
  }
  res ??= notFound();
  const h = res.headers;
  if (isPublic) h['cache-control'] ??= 'public, max-age=60';
  else {
    h['cache-control'] = 'private, no-store';
    h['x-robots-tag'] = 'noindex';
  }
  h['content-security-policy'] = req.url.pathname === '/embed'
    ? 'frame-ancestors https://wattsweekly.com https://www.wattsweekly.com'
    : "frame-ancestors 'none'";
  h['x-content-type-options'] = 'nosniff';
  return res;
}
