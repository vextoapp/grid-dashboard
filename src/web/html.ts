// HTML helpers: escaping and the page shell.
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c]);

const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
export const dollars = (cents: number): string => aud.format(cents / 100);

// Set at startup from a hash of app.css, so a deploy never serves a day-old stylesheet from caches.
let assetVersion = '1';
export const setAssetVersion = (v: string) => (assetVersion = v);

export const ATTRIBUTION = 'Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo';

export function layout(title: string, body: string, opts: { description?: string; canonical?: string; noindex?: boolean; bodyClass?: string } = {}): string {
  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${opts.description ? `<meta name="description" content="${esc(opts.description)}">` : ''}
${opts.canonical ? `<link rel="canonical" href="${esc(opts.canonical)}">` : ''}
${opts.noindex ? '<meta name="robots" content="noindex">' : ''}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f6f8f7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#18242b" media="(prefers-color-scheme: dark)">
<link rel="preload" href="/public/fonts/playfair-display-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/public/app.css?v=${assetVersion}">
</head>
<body${opts.bodyClass ? ` class="${esc(opts.bodyClass)}"` : ''}>
${opts.bodyClass === 'embed' ? '' : '<a class="skip" href="#main">Skip to the advice</a>'}
${body}
</body>
</html>`;
}
