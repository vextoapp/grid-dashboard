// HTML helpers: escaping and the page shell.
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c]);

const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
// Whole megawatts, "4,281 MW", and SVG coordinates to one decimal place without a trailing ".0".
export const mwText = (mw: number): string => `${Math.round(mw).toLocaleString('en-AU')} MW`;
export const f = (n: number): string => n.toFixed(1).replace(/\.0$/, '');

export const dollars = (cents: number): string => aud.format(cents / 100);

// Set at startup from a hash of app.css and grid.js, so a deploy never serves a day-old stylesheet or script from caches.
let assetVersion = '1';
export const setAssetVersion = (v: string) => (assetVersion = v);

export const REPO_URL = 'https://github.com/vextoapp/grid-dashboard';
const WW = 'https://wattsweekly.com';

export const SHARE_IMAGE = 'https://grid.wattsweekly.com/public/share.png';

export const ATTRIBUTION = 'Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo';

const siteHeader = (gridCurrent: boolean) => `<header class="site">
  <div class="bar">
    <a class="wordmark" href="${WW}" aria-label="Watts Weekly home">Watts<svg aria-hidden="true" viewBox="0 0 12 20"><path d="M7 0 L0 12 L4.5 12 L3 20 L12 7 L7.5 7 Z"/></svg><em>Weekly</em></a>
    <nav aria-label="Watts Weekly">
      <a class="opt" href="${WW}/">Home</a>
      <a class="opt" href="${WW}/blog">Blog</a>
      <a class="opt" href="${WW}/guides">Guides</a>
      <a class="opt" href="${WW}/podcast">Podcast</a>
      <a class="opt" href="${WW}/about">About</a>
      <a href="/"${gridCurrent ? ' aria-current="page"' : ''}>Grid</a>
      <a class="subscribe" href="${WW}/subscribe">Subscribe</a>
    </nav>
  </div>
</header>`;

const SITE_FOOTER = `<footer class="site-foot">
  <div class="bar">
    <p class="credit">${esc(ATTRIBUTION)}. Forecasts are estimates.</p>
    <p>Part of <a href="${WW}">Watts Weekly</a>, an independent solar publication.</p>
    <p><a href="/patterns">Patterns over the year</a> <a href="${REPO_URL}">Open source (MIT)</a></p>
  </div>
</footer>`;

export function layout(title: string, body: string, opts: { description?: string; canonical?: string; noindex?: boolean; bodyClass?: string; chrome?: boolean; gridCurrent?: boolean; wide?: boolean; social?: boolean; jsonLd?: object } = {}): string {
  const chrome = opts.chrome ?? true;
  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${opts.description ? `<meta name="description" content="${esc(opts.description)}">` : ''}
${opts.canonical ? `<link rel="canonical" href="${esc(opts.canonical)}">` : ''}
${opts.noindex ? '<meta name="robots" content="noindex">' : ''}
${opts.social && opts.description && opts.canonical ? `<meta property="og:site_name" content="Watts Weekly">
<meta property="og:locale" content="en_AU">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(opts.description)}">
<meta property="og:url" content="${esc(opts.canonical)}">
<meta property="og:image" content="${esc(SHARE_IMAGE)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Watts Weekly grid: when to run appliances in Canberra and NSW">
<meta name="twitter:card" content="summary_large_image">` : ''}
${opts.jsonLd ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#080d16" media="(prefers-color-scheme: dark)">
<link rel="preload" href="/public/fonts/playfair-display-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/public/fonts/playfair-display-latin-600-italic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/public/app.css?v=${assetVersion}">
<script src="/public/grid.js?v=${assetVersion}" defer></script>
</head>
<body${opts.bodyClass ? ` class="${esc(opts.bodyClass)}"` : ''}>
${chrome ? `<a class="skip" href="#main">Skip to the advice</a>
${siteHeader(opts.gridCurrent ?? false)}
<div class="page${opts.wide ? ' wide' : ''}">
${body}
</div>
${SITE_FOOTER}` : body}
</body>
</html>`;
}
