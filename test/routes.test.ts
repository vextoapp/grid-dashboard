import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { route, type Ctx } from '../src/web/routes.ts';

const ctx = (): Ctx => ({ db: openDb(':memory:'), now: Date.UTC(2026, 11, 2, 2), statics: new Map([['/public/app.css', { type: 'text/css', body: Buffer.from('a{}') }]]), me: null });
const get = (host: string, path: string, c = ctx()) => route({ method: 'GET', host, url: new URL(`https://${host}${path}`), headers: {} }, c);

test('public host never serves private paths', () => {
  assert.equal(get('grid.wattsweekly.com', '/me').status, 404);
});

test('private host sends / to /me and is never cached', () => {
  const r = get('grid.vexto.app', '/');
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, '/me');
  assert.equal(r.headers['cache-control'], 'private, no-store');
  assert.equal(r.headers['x-robots-tag'], 'noindex');
});

test('public pages are cacheable at the edge and not frameable', () => {
  const r = get('grid.wattsweekly.com', '/');
  assert.equal(r.status, 200);
  assert.equal(r.headers['cache-control'], 'public, max-age=60');
  assert.match(r.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(String(r.body), /Open Electricity/);
});

test('embed may be framed by WattsWeekly only', () => {
  const r = get('grid.wattsweekly.com', '/embed');
  assert.equal(r.headers['content-security-policy'], 'frame-ancestors https://wattsweekly.com https://www.wattsweekly.com');
});

test('calendar, JSON and patterns respond with the right types', () => {
  assert.equal(get('grid.wattsweekly.com', '/calendar.ics?appliance=byd').headers['content-type'], 'text/calendar; charset=utf-8');
  assert.equal(get('grid.wattsweekly.com', '/api/now.json').headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(get('grid.wattsweekly.com', '/patterns').status, 200);
});

test('static files and unknown paths', () => {
  const css = get('grid.wattsweekly.com', '/public/app.css');
  assert.equal(css.status, 200);
  assert.equal(css.headers['content-type'], 'text/css');
  assert.equal(get('grid.wattsweekly.com', '/nope').status, 404);
  assert.equal(get('grid.wattsweekly.com', '/public/../package.json').status, 404);
});

test('hostile query values are escaped in the page', () => {
  const r = get('grid.wattsweekly.com', '/?plan=%3Cscript%3E&rate=%3Cb%3E');
  assert.ok(!String(r.body).includes('<b>'));
  assert.ok(!String(r.body).includes('<script>alert'));
});

test('public.localhost previews the public site locally', () => {
  assert.equal(get('public.localhost:3001', '/').headers['cache-control'], 'public, max-age=60');
});
