# Search and AI visibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make grid.wattsweekly.com and four new WattsWeekly guides easy for search engines and AI answer tools to find, understand and quote.

**Architecture:** In grid-dashboard: richer `<head>` output from `layout()` (titles, link previews, JSON-LD), two new public routes (`/sitemap.xml`, `/robots.txt`), a pure `pattern-summary.ts` module that turns hourly pattern cells into "usual" runs of hours and sentences, shown on `/patterns` and as one line on `/`, and a read-only `guide-facts` script. In WattsWeekly: a `liveGrid` guide flag that places the existing grid card after a guide's opening answer, and four markdown guides.

**Tech Stack:** grid-dashboard: Node 26 built-ins, erasable TypeScript compiled to `dist/`, `node:test`, server-rendered HTML strings. WattsWeekly: TanStack Start, React, `react-markdown`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-seo-geo-aeo-design.md` (read it; it is the authority).

## Global Constraints

- grid-dashboard: no runtime dependencies; no `fetch()` in production code; erasable-only TypeScript; web server under 40 MB private memory.
- CSP stays `script-src 'self'; style-src 'self'`: no inline executable script, no `style=""`. JSON-LD goes in `<script type="application/ld+json">` (a data block, not executed), with every `<` in the JSON escaped as `<`.
- Every public grid page keeps `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo` (`ATTRIBUTION` in `src/web/html.ts`). Guides that quote grid figures carry the same line.
- Public host `grid.wattsweekly.com` never serves private paths. Non-public hosts never invite indexing.
- Times through `src/time.ts` helpers (Australia/Sydney display); epoch ms internally.
- Copy reads naturally to a person first; no keyword stuffing. Live "right now" facts are never written as lasting text. Lasting text says "averaged over the last N days" and has an "as of" date.
- Plan-parameter pages (`/?plan=…`) keep canonical `https://grid.wattsweekly.com/`.
- Nothing is deployed, pushed or merged without Mohammad's go-ahead. Guides are merged only after his review.
- Branches: `feat/seo` in grid-dashboard; `feat/grid-guides` in WattsWeekly (`~/Documents/Repos/WattsWeekly`).

## Review Focus

1. A fresh or short database (under a few days of history): `/`, `/patterns`, `/sitemap.xml` all still render, with no "usually" line or sentences and no errors. Pinned in Tasks 3, 4 and 5.
2. Runs that cross midnight (the dirtiest hours are often overnight, for example 10 pm to 5 am) read correctly. Pinned in Task 3.
3. A flat day, where every hour has the same value, gives no run rather than "cleanest 12 am to 12 am". Pinned in Task 3.
4. `/robots.txt` on `grid.vexto.app` or localhost must not allow indexing, and `/sitemap.xml` is only on the public host. Pinned in Task 2.
5. JSON-LD containing `</script>` (from a future description) can't break out of its block. Pinned in Task 1.

---

## Part 1: grid-dashboard (branch `feat/seo`)

### Task 1: Head tags, titles, link previews and JSON-LD

**Files:**
- Modify: `src/web/html.ts` (`layout()` options and head output)
- Modify: `src/web/page-home.ts` (the `layout(...)` call at the end of `renderHome`)
- Modify: `src/web/page-patterns.ts` (the `layout(...)` call in `renderPatterns`)
- Create: `public/share.png` (1200×630), `scripts/share-image.html` (its source)
- Test: `test/routes.test.ts`

**Interfaces:**
- Produces: `layout()` opts gain `social?: boolean` and `jsonLd?: object`. `export const SHARE_IMAGE = 'https://grid.wattsweekly.com/public/share.png'` in `html.ts`.

- [ ] **Step 1: Write the failing tests** in `test/routes.test.ts`:

```ts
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
});

test('embed and private pages get no link previews or JSON-LD', () => {
  for (const [host, path] of [['grid.wattsweekly.com', '/embed'], ['grid.vexto.app', '/me']]) {
    const h = String(get(host, path).body);
    assert.doesNotMatch(h, /og:title|application\/ld\+json/);
  }
});
```

and a unit test for the escape (Review Focus 5), calling `layout('t', '', { jsonLd: { d: '</script><b>' } })` and asserting the output contains `</script>` and exactly one `</script>` after the JSON-LD opener.

- [ ] **Step 2: Run** `npm test` and confirm these fail (titles and tags don't exist yet).

- [ ] **Step 3: Implement.**
  - `layout()`: when `social` is true (requires `description` and `canonical`), output `og:site_name` "Watts Weekly", `og:locale` "en_AU", `og:type` "website", `og:title` (the page title), `og:description`, `og:url` (canonical), `og:image` = `SHARE_IMAGE`, `og:image:width` 1200, `og:image:height` 630, `og:image:alt`, `twitter:card` "summary_large_image". When `jsonLd` is set, output one `<script type="application/ld+json">` with `JSON.stringify(jsonLd).replace(/</g, '\\u003c')`. All attribute values through `esc()`.
  - `/`: title `When to run appliances in Canberra and NSW: live grid | Watts Weekly`; description (builder's wording, under 160 characters) naming EV charging, dishwasher, washing machine and aircon, cheapest and greenest times, and that it updates every 5 minutes; `social: true`; JSON-LD `WebApplication` with `name`, `description`, `url`, `applicationCategory: "UtilitiesApplication"`, `operatingSystem: "Any"`, `offers: { "@type": "Offer", price: 0, priceCurrency: "AUD" }`, `areaServed: [{ "@type": "State", name: "New South Wales" }, { "@type": "State", name: "Australian Capital Territory" }]`, `publisher: { "@type": "Organization", name: "Watts Weekly", url: "https://wattsweekly.com" }`, `inLanguage: "en-AU"`.
  - `/patterns`: title `When is NSW and Canberra electricity cheapest and greenest? | Watts Weekly`; description says it is averaged over the last 90 days by weekday and hour; `social: true`; JSON-LD `Dataset` with `name`, `description`, `url`, `license: "https://creativecommons.org/licenses/by-nc/4.0/"`, `creator` Watts Weekly (as above), `isBasedOn: ["https://openelectricity.org.au", "https://aemo.com.au"]`, `spatialCoverage: "New South Wales and the Australian Capital Territory"`, `temporalCoverage` (ISO interval of the last 90 days ending today, e.g. `2026-09-09/2026-12-08`), `inLanguage: "en-AU"`. `renderPatterns` gains a `now: number` parameter for the interval; update its caller in `routes.ts`.
  - Share image: `scripts/share-image.html` is a 1200×630 page in the grid's look (Playfair heading "When to run appliances in Canberra and NSW", a line "Live grid, cheapest and greenest times, updated every 5 minutes", "grid.wattsweekly.com" and the attribution), rendered once with the headless shell (`chrome-headless-shell --screenshot=public/share.png --window-size=1200,630 file://…/scripts/share-image.html`). Keep the PNG under 150 KB. `.png` is already served from `public/`.

- [ ] **Step 4: Run** `npm test` and `npm run build`; all pass.

- [ ] **Step 5: Commit** `feat(seo): search titles, link previews and JSON-LD on / and /patterns`.

### Task 2: `/sitemap.xml` and `/robots.txt`

**Files:**
- Modify: `src/web/routes.ts`
- Test: `test/routes.test.ts`

**Interfaces:**
- Consumes: `newestGridTs(db)` from `src/store.ts`.

- [ ] **Step 1: Write the failing tests:**

```ts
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
```

- [ ] **Step 2: Run** `npm test`; these fail.

- [ ] **Step 3: Implement.** In `route()`, answer `/robots.txt` before the public/private split: public host → `User-agent: *\nAllow: /\n\nSitemap: https://grid.wattsweekly.com/sitemap.xml\n`; any other host → `User-agent: *\nDisallow: /\n`; `text/plain; charset=utf-8`. In `publicRoute`, `/sitemap.xml` → `application/xml; charset=utf-8`, two `<url>` entries, each with `<lastmod>` as the ISO date (`YYYY-MM-DD`) of `newestGridTs(db)`, omitted when that is null. It must not be reachable on non-public hosts (the private fallback to `publicRoute` must skip it).

- [ ] **Step 4: Run** `npm test` and `npm run build`; all pass.

- [ ] **Step 5: Commit** `feat(seo): sitemap and robots.txt for the public host`.

### Task 3: Pattern summary (pure)

**Files:**
- Create: `src/web/pattern-summary.ts`
- Test: `test/pattern-summary.test.ts`

**Interfaces:**
- Consumes: `Cell` from `src/patterns.ts`; `hourLabel` from `src/web/page-patterns.ts` (move it to `pattern-summary.ts` and re-export from `page-patterns.ts` if the import would be circular).
- Produces:

```ts
// Local hours. `to` is exclusive and is less than `from` when the run crosses midnight. value: mean over the run.
export type Run = { from: number; to: number; value: number };
export type DayShape = { cleanest: Run | null; dirtiest: Run | null; cheapest: Run | null };
export type Summary = { weekday: DayShape; weekend: DayShape };
export function runAround(byHour: (number | null)[], pick: 'min' | 'max'): Run | null;
export function summarise(cells: Cell[]): Summary | null;
export function runText(r: Run): string; // "11 am to 2 pm", "10 pm to 5 am"
export function typicalLine(s: Summary, days: number): string | null;
```

- [ ] **Step 1: Write the failing tests** (`test/pattern-summary.test.ts`):
  - `runAround` on a 24-hour array with a clear dip at 11–13 (values 200, others 600) returns `{ from: 11, to: 14, value: 200 }`.
  - Crossing midnight: highs at hours 22, 23, 0, 1, 2, 3, 4 → `pick: 'max'` returns `from: 22, to: 5`, and `runText` gives `"10 pm to 5 am"`.
  - Flat array (all 400) → `null` (Review Focus 3).
  - A `null` hour stops a run.
  - Runs never exceed 12 hours: a wide shallow dip returns a run of length ≤ 12 around the extreme.
  - `summarise([])` → `null`; cells covering only 10 of 24 weekday hours → `null` (Review Focus 1).
  - `summarise` splits Monday–Friday (weekday 1–5) from Saturday–Sunday (0, 6), averaging each hour across days.
  - `cheapest` uses `price` and ignores cells whose price is `null`; with all prices null it is `null`.
  - `typicalLine` gives `"Usually cleanest 11 am to 2 pm and dirtiest 10 pm to 5 am on weekdays (last 90 days)."` for that shape, and `null` when either run is missing.

- [ ] **Step 2: Run** `npm test`; these fail.

- [ ] **Step 3: Implement.** `runAround`: find the extreme hour; the threshold is 10% of the day's range (max − min) from the extreme; grow left and right around the extreme, wrapping around midnight, while the next hour is non-null and within the threshold, stopping at 12 hours; return `null` when the range is 0 or fewer than 20 hours are non-null. `summarise`: average `gKwh` and `price` per hour for each group, call `runAround` (`min` for cleanest and cheapest, `max` for dirtiest), and return `null` when the weekday group has fewer than 20 hours. `runText` uses `hourLabel(from)` and `hourLabel(to % 24)`.

- [ ] **Step 4: Run** `npm test`; all pass.

- [ ] **Step 5: Commit** `feat(patterns): summarise the usual cleanest, dirtiest and cheapest hours`.

### Task 4: Plain sentences on `/patterns`

**Files:**
- Modify: `src/web/page-patterns.ts`
- Modify: `src/web/routes.ts` (patterns cache; pass `now`)
- Test: `test/routes.test.ts` (or a new `test/page-patterns.test.ts`)

**Interfaces:**
- Consumes: `summarise`, `runText`, `Summary` from Task 3.
- Produces: `export function patternSentences(s: Summary, days: number, asOf: number): string`.

- [ ] **Step 1: Write the failing tests:**
  - With a Summary fixture, `patternSentences` output contains an `h2` "When the grid is usually cleanest and cheapest", a weekday sentence naming the cleanest and dirtiest runs with whole-number `g CO₂/kWh`, a weekend sentence, a cheapest-wholesale sentence in c/kWh (`$/MWh ÷ 10`, rounded), one appliance sentence linking to `/` ("Dishwasher, washing machine, dryer and EV charging: …"), and `Averaged over the last 90 days, as of 8 December 2026` plus `ATTRIBUTION`.
  - Every dynamic value is escaped (feed a Summary whose runs are fine and assert no raw `<` beyond the markup; there is no user input here, so keep this light).
  - `/patterns` on an empty database still returns 200 and contains no "usually cleanest" section (Review Focus 1).

- [ ] **Step 2: Run** `npm test`; these fail.

- [ ] **Step 3: Implement.** Add the section after the heatmap `figure` and before "Is Canberra 100% renewable?", only when `summarise(cells)` is non-null. The appliance sentence names the weekday cleanest run and says that on a time-of-use plan the live page shows their own cheapest hours. It makes no claim about anyone's tariff. Format the date with the existing Australia/Sydney helpers in `src/time.ts`, or `Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', day: 'numeric', month: 'long', year: 'numeric' })` if there is none.

- [ ] **Step 4: Run** `npm test` and `npm run build`; all pass.

- [ ] **Step 5: Commit** `feat(patterns): the usual hours in plain sentences`.

### Task 5: "Usually cleanest…" line on `/`

**Files:**
- Modify: `src/web/view.ts` (hour-cached patterns; `HomeView.typical`)
- Modify: `src/web/page-home.ts` (`HomeView` type; render the line)
- Modify: `src/web/routes.ts` (reuse the same hour cache for `/patterns`)
- Test: `test/page-home.test.ts`

**Interfaces:**
- Consumes: `hourlyPattern`, `summarise`, `typicalLine`.
- Produces: `export function cachedPatterns(db: DatabaseSync, now: number): Cell[]` in `view.ts` (one entry, refreshed hourly, like `cachedRecords`); `HomeView.typical: string | null`.

- [ ] **Step 1: Write the failing tests:**
  - `renderHome` with `typical: 'Usually cleanest 11 am to 2 pm and dirtiest 10 pm to 5 am on weekdays (last 90 days).'` shows it in the hero, after the answer sentence and before the plan chip, as `<p class="typical">…<a href="/patterns">See the patterns</a></p>`.
  - With `typical: null` there is no `class="typical"`.
  - Update `meView()` and other view fixtures with `typical: null` as needed. `/me` doesn't show the line (keep its hero as it is).

- [ ] **Step 2: Run** `npm test`; these fail.

- [ ] **Step 3: Implement.** `buildView` sets `typical` from `typicalLine(summarise(cachedPatterns(db, now)), 90)`. `/patterns` uses `cachedPatterns` too, so each hour does one 90-day pass, not two. Add minimal CSS for `.typical` in `public/app.css` (muted text, same measure as `.answer`).

- [ ] **Step 4: Run** `npm test` and `npm run build`; all pass. On the Pi (Task 7), confirm private memory stays under 40 MB.

- [ ] **Step 5: Commit** `feat(home): the usual cleanest and dirtiest hours under the answer`.

### Task 6: `guide-facts` script

**Files:**
- Create: `src/guide-facts.ts`
- Modify: `package.json` (`"guide-facts": "node --disable-warning=ExperimentalWarning dist/guide-facts.js"`)
- Test: `test/guide-facts.test.ts`

**Interfaces:**
- Produces: `export type GuideFacts`, `export function guideFacts(db: DatabaseSync, now: number): GuideFacts`, `export function formatFacts(f: GuideFacts): string`. The CLI opens the database read-only (`GRID_DB` or `data/grid.db`) and prints `formatFacts`.

- [ ] **Step 1: Write the failing tests** with a `:memory:` database seeded through `upsertGrid` (as in `test/patterns.test.ts`):
  - `guideFacts` returns the weekday and weekend `Summary` over 365 days, plus the coverage (first and last data date, number of half-hours).
  - Fuel share by local hour: mean share of each `mix` key (coal, solar, wind, hydro, gas, battery, bioenergy, distillate) at each hour, counting negative battery as charging (excluded from supply share).
  - Negative prices: count and share of half-hours with `price < 0`, and the local hours where they mostly happen.
  - Curtailment and interconnector trade report their own coverage, so a short history is visible (e.g. "curtailment: 41 half-hours since 2 Dec 2026"). Flows are kept for only 2 days; say so in the output.
  - `formatFacts` output starts with `As of {date}, over {N} days` and ends with `ATTRIBUTION`.

- [ ] **Step 2: Run** `npm test`; these fail.

- [ ] **Step 3: Implement** with half-hour samples (`ts % 1800000 = 0`) and `.iterate()` so memory stays flat. Reuse `summarise` from Task 3.

- [ ] **Step 4: Run** `npm test` and `npm run build`; all pass.

- [ ] **Step 5: Commit** `feat: guide-facts script for the figures quoted in guides`.

### Task 7: Measurement doc, README, PR and deploy check

**Files:**
- Create: `docs/seo-queries.md`
- Modify: `README.md` (a short "Search and AI visibility" note)

- [ ] **Step 1: Write `docs/seo-queries.md`:** the 10 test questions (five "when to run", five "how it works", in natural Australian phrasing, e.g. "When is the best time to run my dishwasher in Sydney?", "Why are electricity prices negative in NSW?"); the monthly routine (ask ChatGPT, Perplexity and Google; record date, engine, cited yes or no, page; check Search Console; rerun `npm run guide-facts` on the Pi; re-check AI crawler access with the `curl -A` loop from the spec's Constraints); and a results table.
- [ ] **Step 2: README:** what the site exposes for search (titles, JSON-LD, sitemap, robots), that the grid host's robots.txt may be replaced by Cloudflare's managed file, and the one-time Search Console steps.
- [ ] **Step 3: Run** `npm test` and `npm run build`. Commit `docs: SEO query list and monthly check`.
- [ ] **Step 4:** Open the PR for `feat/seo` (ask Mohammad first). After merge and deploy (his go-ahead and sudo), verify on the live host:
  - `curl https://grid.wattsweekly.com/robots.txt`: if Cloudflare's managed file replaces the app's, record that in the README and rely on Search Console for the sitemap;
  - `curl https://grid.wattsweekly.com/sitemap.xml` returns the two URLs;
  - Google's Rich Results Test or the Schema Markup Validator accepts the JSON-LD on `/` and `/patterns`;
  - web server private memory (`Pss_Anon`) under 40 MB after some page loads.

## Part 2: WattsWeekly (branch `feat/grid-guides`, repo `~/Documents/Repos/WattsWeekly`)

### Task 8: `liveGrid` guides show the grid card after the opening answer

**Files:**
- Modify: `src/lib/guides.ts` (`Guide.liveGrid?: boolean`; export `splitAtFirstSection(md: string): { lead: string; rest: string }`)
- Modify: `src/routes/guides.$slug.tsx` (render `lead`, `<GridNowCard />`, `rest` when `guide.liveGrid`)
- Test: `src/lib/guides.test.ts` (Vitest; follow `src/lib/guide-dates.test.ts`)

**Interfaces:**
- Consumes: `GridNowCard` from `src/components/grid-now-card.tsx`; the existing `stripLeadingTitle` runs first.

- [ ] **Step 1: Write the failing tests:** `splitAtFirstSection("Intro para.\n\n## First\nBody")` → `{ lead: "Intro para.\n", rest: "## First\nBody" }` (whitespace trimmed sensibly); no `##` heading → `{ lead: md, rest: "" }`; a `###` before any `##` doesn't split; a `## ` inside a fenced code block doesn't split.
- [ ] **Step 2: Run** `npm test`; these fail.
- [ ] **Step 3: Implement.** Guides without `liveGrid` render exactly as now (one `ReactMarkdown`). With it, render two `ReactMarkdown` blocks (same plugins and components) with the card between them, inside the same `prose-editorial` container, with spacing above and below.
- [ ] **Step 4: Run** `npm test`, `npm run lint` and `npm run build`; all pass. Check one existing guide renders unchanged in `npm run dev`.
- [ ] **Step 5: Commit** `feat(guides): optional live grid card after a guide's opening answer`.

### Task 9: Four grid guides (drafts for Mohammad's review)

**Files:**
- Create: `src/content/guides/watts_weekly_guide_12.md` … `_15.md`
- Modify: `src/lib/guides.ts` (four registry entries, `liveGrid: true`)

Figures come from `npm run guide-facts` run read-only on the Pi (`ssh pi@pulse.local 'cd /home/pi/grid-dashboard && npm run guide-facts'`). Outside facts come only from official sources (AER, AEMO, IPART, ACT and NSW government sites), each linked, with a "Sources reviewed {date}" line as in guide 01. Never use Mohammad's own rates.

| File | slug | title |
|---|---|---|
| `_12` | `when-is-electricity-cheapest-greenest-nsw-act` | When Is Electricity Cheapest and Greenest in NSW and the ACT? |
| `_13` | `where-does-nsw-power-come-from` | Where Does NSW's Power Come From? |
| `_14` | `why-electricity-prices-go-negative` | Why Electricity Prices Go Negative at Midday (and What Curtailed Solar Means) |
| `_15` | `time-of-use-vs-flat-electricity-plans` | Time-of-Use vs Flat Plans: When Timing Your Appliances Saves Money |

- [ ] **Step 1:** Run `guide-facts` and save its output beside the drafts for review (in the WattsWeekly PR description, not in git).
- [ ] **Step 2:** Write each guide in the existing guide format (`# Title`, `**Watts Weekly · Comprehensive Guide**` byline, then content). Each one:
  - opens with a two- or three-sentence direct answer to its title, before the first `##`;
  - uses grid figures as "over the past year, as of {date}" and ends with the attribution line;
  - links to `https://grid.wattsweekly.com` (and `/patterns` where relevant) with descriptive link text, and to the other three guides;
  - is plain Australian English; no keyword stuffing; no live "right now" claims in the text.
- [ ] **Step 3:** Registry entries: `metaTitle` `"{short title} | Watts Weekly"` under 65 characters; `description` under 160 characters that answers the question; tags include `"Grid"` plus one or two existing tags where they fit (e.g. `"Energy Policy"`); `lastUpdated` and `publishedAt` = the drafting date; `liveGrid: true`.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`. Check all four pages in `npm run dev`: title, card position, links, and that `/sitemap.xml` lists them.
- [ ] **Step 5: Commit** `content(guides): four grid guides (draft for review)`. Open the PR as a draft and stop: Mohammad reviews and edits before it is marked ready or merged.

## Order and hand-offs

Tasks 1–7 (grid) ship first as one PR, then deploy with Mohammad's go-ahead. Tasks 8–9 (WattsWeekly) follow as one PR, merged after his review. Search Console setup (a DNS TXT record for a `wattsweekly.com` Domain property, then submitting both sitemaps) is Mohammad's step after the grid deploy.
