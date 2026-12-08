import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { route, type Ctx } from '../src/web/routes.ts';
import { layout } from '../src/web/html.ts';

const ctx = (): Ctx => ({ db: openDb(':memory:'), now: Date.UTC(2026, 11, 2, 2), statics: new Map([['/public/app.css', { type: 'text/css', body: Buffer.from('a{}') }], ['/public/grid.js', { type: 'text/javascript; charset=utf-8', body: Buffer.from('1') }]]), me: null });
const get = (host: string, path: string, c = ctx()) => route({ method: 'GET', host, url: new URL(`https://${host}${path}`), headers: host === 'grid.vexto.app' ? { 'cf-access-jwt-assertion': 'x' } : {} }, c);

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
  assert.match(String(r.body), /Live data is catching up/); // empty database: no picture, page still renders
});

test('public /grid.js is served with a long cache and a version query', () => {
  const js = get('grid.wattsweekly.com', '/public/grid.js');
  assert.equal(js.status, 200);
  assert.equal(js.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal(js.headers['cache-control'], 'public, max-age=86400');
  assert.match(String(get('grid.wattsweekly.com', '/').body), /<script src="\/public\/grid\.js\?v=[^"]+" defer>/);
});

test('embed may be framed by WattsWeekly only', () => {
  const r = get('grid.wattsweekly.com', '/embed');
  assert.equal(r.headers['content-security-policy'], `${CSP_BASE}; frame-ancestors https://wattsweekly.com https://www.wattsweekly.com`);
});

const CSP_BASE = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";

test('every response carries a same-origin CSP; only the embed may be framed', () => {
  for (const [host, path] of [['grid.wattsweekly.com', '/'], ['grid.wattsweekly.com', '/patterns'], ['grid.vexto.app', '/me'], ['grid.wattsweekly.com', '/nope']]) {
    assert.equal(get(host, path).headers['content-security-policy'], `${CSP_BASE}; frame-ancestors 'none'`, path);
  }
});

test('pages have no inline scripts or style attributes (the CSP would block them)', () => {
  for (const [host, path] of [['grid.wattsweekly.com', '/'], ['grid.wattsweekly.com', '/patterns'], ['grid.wattsweekly.com', '/embed'], ['grid.vexto.app', '/me']]) {
    const html = String(get(host, path).body);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)(?![^>]*application\/ld\+json)[^>]*>/, `${path}: inline script`);
    assert.doesNotMatch(html, /\sstyle=|<style/, `${path}: inline style`);
    assert.doesNotMatch(html, /\son[a-z]+=/, `${path}: inline handler`);
  }
});

test('embed has no site header', () => {
  assert.doesNotMatch(String(get('grid.wattsweekly.com', '/embed').body), /class="site"/);
});

test('calendar, JSON and patterns respond with the right types', () => {
  assert.equal(get('grid.wattsweekly.com', '/calendar.ics?appliance=byd').headers['content-type'], 'text/calendar; charset=utf-8');
  assert.equal(get('grid.wattsweekly.com', '/api/now.json').headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(get('grid.wattsweekly.com', '/patterns').status, 200);
});

// The skip link targets #main, so the verdict heading has to be inside it; the site nav stays outside.
const verdictInMain = (html: string) => {
  const main = html.indexOf('<main id="main">');
  assert.ok(main > html.indexOf('</header>'), 'site header closes before main opens');
  assert.ok(html.indexOf('<h1', main) > main && html.indexOf('<h1', main) < html.indexOf('</main>'), 'h1 is inside main');
  assert.equal(html.indexOf('<h1'), html.indexOf('<h1', main), 'no h1 before main');
};

test('the verdict heading is inside <main> on / and /patterns', () => {
  verdictInMain(String(get('grid.wattsweekly.com', '/').body));
  verdictInMain(String(get('grid.wattsweekly.com', '/patterns').body));
});

test('only / marks Grid as the current page', () => {
  assert.match(String(get('grid.wattsweekly.com', '/').body), /<a href="\/" aria-current="page">Grid</);
  const patterns = String(get('grid.wattsweekly.com', '/patterns').body);
  assert.match(patterns, /<a href="\/">Grid</);
  assert.doesNotMatch(patterns, /aria-current/);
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

const me = { plan: { type: 'flat-solar' as const, flatC: 31.5, fitC: 7, networkC: 0, solarKw: 6.6, baseLoadKw: 0.5, home: true }, byd: { kwhToAdd: 8, chargerKw: 2.3, away: [] } };
const post = (host: string, origin: string, c: Ctx) =>
  route({ method: 'POST', host, url: new URL(`https://${host}/me/charge`), headers: { origin }, body: 'kwh=6' }, c);

test('charge logging: private host only, same-origin only', async () => {
  const { privateRoute } = await import('../src/web/routes-private.ts');
  const c = { ...ctx(), me };
  const call = (host: string, origin: string) => route({ method: 'POST', host, url: new URL(`https://${host}/me/charge`), headers: { origin, 'cf-access-jwt-assertion': 'x' }, body: 'kwh=6' }, c, privateRoute);
  assert.equal(call('grid.wattsweekly.com', 'https://grid.wattsweekly.com').status, 404);
  assert.equal(call('grid.vexto.app', 'https://evil.example').status, 403);
  const ok = call('grid.vexto.app', 'https://grid.vexto.app');
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.location, '/me');
  assert.equal((c.db.prepare('SELECT kwh FROM charges').get() as { kwh: number }).kwh, 6);
  void post;
});

test('/me renders on the private host', async () => {
  const { privateRoute } = await import('../src/web/routes-private.ts');
  const r = route({ method: 'GET', host: 'grid.vexto.app', url: new URL('https://grid.vexto.app/me'), headers: { 'cf-access-jwt-assertion': 'x' } }, { ...ctx(), me }, privateRoute);
  assert.equal(r.status, 200);
  assert.match(String(r.body), /I charged the BYD/);
  assert.match(String(r.body), /inverter not connected/);
  assert.match(String(r.body), /<section id="power"/);
  assert.doesNotMatch(String(r.body), /aria-current/);
  verdictInMain(String(r.body));
});

test('private host needs Cloudflare Access; unknown hosts get nothing', async () => {
  const { privateRoute } = await import('../src/web/routes-private.ts');
  const c = { ...ctx(), me };
  const at = (host: string, headers: Record<string, string> = {}) =>
    route({ method: 'GET', host, url: new URL(`https://${host}/me`), headers }, c, privateRoute).status;
  assert.equal(at('grid.vexto.app'), 403);
  assert.equal(at('grid.vexto.app', { 'cf-access-jwt-assertion': 'x.y.z' }), 200);
  assert.equal(at('localhost:3001'), 200);
  assert.equal(at('evil.example'), 404);
  assert.equal(route({ method: 'GET', host: 'evil.example', url: new URL('https://evil.example/'), headers: {} }, c, privateRoute).status, 404);
});

test('home has a search title, link previews and WebApplication JSON-LD', () => {
  const h = String(get('grid.wattsweekly.com', '/').body);
  assert.match(h, /<title>When to run appliances in Canberra and NSW: live grid \| Watts Weekly<\/title>/);
  assert.match(h, /<meta property="og:title" content="When to run appliances/);
  assert.match(h, /<meta property="og:image" content="https:\/\/grid\.wattsweekly\.com\/public\/share\.png">/);
  assert.match(h, /<meta name="twitter:card" content="summary_large_image">/);
  const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);
  assert.equal(ld['@type'], 'WebApplication');
  assert.equal(ld.url, 'https://grid.wattsweekly.com/');
  assert.equal(ld.applicationCategory, 'UtilitiesApplication');
});

test('patterns has its own title and Dataset JSON-LD with the licence', () => {
  const h = String(get('grid.wattsweekly.com', '/patterns').body);
  assert.match(h, /<title>When is NSW and Canberra electricity cheapest and greenest\? \| Watts Weekly<\/title>/);
  const ld = JSON.parse(h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);
  assert.equal(ld['@type'], 'Dataset');
  assert.equal(ld.license, 'https://creativecommons.org/licenses/by-nc/4.0/');
  assert.equal(ld.temporalCoverage, '2026-09-03/2026-12-02');
});

test('embed and private pages get no link previews or JSON-LD', () => {
  for (const [host, path] of [['grid.wattsweekly.com', '/embed'], ['grid.vexto.app', '/me']]) {
    const h = String(get(host, path).body);
    assert.doesNotMatch(h, /og:title|application\/ld\+json/);
  }
});

test('JSON-LD cannot close its script block early', () => {
  const h = layout('t', '', { jsonLd: { d: '</script><b>' } });
  const open = h.indexOf('<script type="application/ld+json">');
  const block = h.slice(open, h.indexOf('</script>', open) + 9);
  assert.equal(block.split('</script>').length - 1, 1); // the escaped payload does not close the block early
  assert.doesNotMatch(block.slice(1, -9), /</);
  assert.match(h, /\\u003c\/script>\\u003cb>/);
});

test('public sitemap lists / and /patterns only', () => {
  const r = get('grid.wattsweekly.com', '/sitemap.xml');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^application\/xml/);
  const locs = [...String(r.body).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, ['https://grid.wattsweekly.com/', 'https://grid.wattsweekly.com/patterns']);
});

test('public robots allows crawling and names the sitemap', () => {
  const b = String(get('grid.wattsweekly.com', '/robots.txt').body);
  assert.match(b, /^User-agent: \*\nAllow: \/\n/m);
  assert.match(b, /Sitemap: https:\/\/grid\.wattsweekly\.com\/sitemap\.xml/);
});

test('non-public hosts disallow everything and have no sitemap', () => {
  for (const host of ['grid.vexto.app', 'localhost']) {
    assert.match(String(get(host, '/robots.txt').body), /User-agent: \*\nDisallow: \//);
    assert.equal(get(host, '/sitemap.xml').status, 404);
  }
});

test('sitemap renders on an empty database', () => {
  assert.equal(get('grid.wattsweekly.com', '/sitemap.xml').status, 200); // ctx() is an empty :memory: db
});

test('/patterns on an empty database has no "usually cleanest" section', () => {
  const r = get('grid.wattsweekly.com', '/patterns');
  assert.equal(r.status, 200);
  assert.doesNotMatch(String(r.body), /usually cleanest/);
});
