# Grid page redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make grid.wattsweekly.com look like WattsWeekly and explain itself: a "where your power comes from" card (flow + map), a "this year on the grid" strip, a detailed "how we get this data" journey, and a polished MIT-licensed public repo.

**Architecture:** Same server-rendered Node app. New collector sources write small new tables (AEMO dispatch flows and unit output, Open Electricity facilities, rooftop/curtailment columns, temperature). A pure `buildPicture()` model feeds server-rendered SVG (flow and map) plus a tiny progressive-enhancement script for the view switch and taps. Records are SQL over existing history, cached for an hour.

**Tech Stack:** Node 26 built-ins only (`node:http`, `node:https`, `node:sqlite`, `node:zlib`, `node:test`), TypeScript (erasable only, `tsc` to `dist/`), hand-written SVG and CSS, one small vanilla JS file.

**Spec:** `docs/superpowers/specs/2026-12-07-grid-page-redesign-design.md`

## Global Constraints

- No runtime dependencies. `node:https` only, never `fetch()` in production code.
- TypeScript must be erasable-only; production runs `dist/`.
- Memory: collector peak under 100 MB on the Pi; web server must not grow more than ~5 MB over today's 74–82 MB.
- Open Electricity: at or under 350 calls/day (today 312; this plan adds 1/day).
- Timestamps epoch ms UTC; NEM time UTC+10; display Australia/Sydney.
- Public host never serves private paths. Every public surface carries `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.
- Plain language: "MW", "curtailment", "interconnector", "dispatch" never appear without plain words first. Labels sit on the thing they label.
- Sentence case everywhere. Works at 320 px, no horizontal scroll. Respects `prefers-reduced-motion`. Picture content also available as text.
- No personal data in git (no retailer, rates, car model, schedules).
- Nothing removed from the page except the old mix bars, which the new card replaces.
- Ask Mohammad before pushing to `main`, deploying to the Pi, or changing GitHub repo settings.

## Review Focus

1. **A source is missing or stale** (AEMO file 404, facilities never fetched, temperature null): the page still renders, the card drops only that piece, the sentence drops only that clause. Tests in Tasks 6, 7, 8, 9.
2. **Flow sign conventions**: AEMO interconnector MW is positive from the first-named region. "NSW1-QLD1 +500" means NSW *exports* to Queensland; "VIC1-NSW1 +500" means NSW *imports* from Victoria. Tests in Task 3.
3. **Night, export and quiet-grid wording**: no solar at 2 am, zero switched-off, NSW exporting, flows under 50 MW. Tests in Task 6.
4. **Phone width and taps**: 320 px, map circles' tap targets, the switch without JS. Tests in Tasks 8, 9 plus the browser check in Task 13.
5. **Memory creep in the web server** from facilities/units/records: these must be read per request (or cached small), never held as large arrays. Measured in Task 13.

---

### Task 1: WattsWeekly look (tokens, header, footer, restyle)

**Files:**
- Modify: `public/app.css`, `src/web/html.ts`, `src/web/page-home.ts`, `src/web/page-patterns.ts`, `src/web/page-me.ts`
- Create: `public/fonts/playfair-display-latin-600-italic.woff2` (copy from WattsWeekly's `node_modules/@fontsource/playfair-display/files/`)
- Test: `test/page-home.test.ts`, `test/routes.test.ts`

**Interfaces:**
- Produces: `layout(title, body, opts & { chrome?: boolean })`: `chrome` defaults to true; when true, wraps the body in the WattsWeekly header and footer. `page-embed.ts` passes `chrome: false` (it already uses `bodyClass: 'embed'`). `REPO_URL = 'https://github.com/vextoapp/grid-dashboard'` exported from `html.ts`.

- [ ] **Step 1: Write failing tests** in `test/page-home.test.ts`:
  - `renders the WattsWeekly header with Grid as the current page`: html matches `/<header class="site">/`, `/href="https:\/\/wattsweekly\.com\/blog"/`, and `/aria-current="page"[^>]*>Grid</`.
  - `renders the footer with attribution, open source note and repo link`: matches `ATTRIBUTION`, `/open source \(MIT\)/i`, `REPO_URL`.
  - In `test/routes.test.ts`: `embed has no site header`: GET `/embed` on the public host does not match `/class="site"/`.
- [ ] **Step 2: Run** `npm test` → the three new tests FAIL.
- [ ] **Step 3: Implement.** Header: wordmark "Watts" + italic amber "Weekly" linking to `https://wattsweekly.com`; nav Home, Blog, Guides, Podcast, About (to wattsweekly.com paths; check the real paths in WattsWeekly `src/components/site-header.tsx` or equivalent), "Grid" with `aria-current="page"`, and a "Subscribe" link to WattsWeekly's subscribe page. On under 640 px show wordmark + Grid + Subscribe only. Footer (navy): attribution, "Forecasts are estimates.", "Part of Watts Weekly, an independent solar publication", "Open source (MIT)" linking to `REPO_URL`, link to `/patterns`. Replace the old `<footer>` in each page body.
  CSS: copy WattsWeekly's light and dark token values from `../WattsWeekly/src/styles.css` (navy, amber, background, card, muted, border, foreground) into `:root` and the `prefers-color-scheme: dark` block; keep the existing `--good/--poor` verdict colours but retune them to sit on the new background with at least 4.5:1 contrast. Headings in Playfair Display; `theme-color` metas updated. Define fuel colour tokens used by later tasks: `--f-coal --f-gas --f-hydro --f-wind --f-solar --f-rooftop --f-battery --f-import --f-other`.
- [ ] **Step 4: Run** `npm test` → all pass. Run `npm run build`, start the server, look at `http://public.localhost:3001/` at 1280 and 375 px in the browser, light and dark.
- [ ] **Step 5: Commit** `feat: WattsWeekly look for the grid pages`.

### Task 2: Rooftop and switched-off figures in the grid data

**Files:**
- Modify: `src/sources/openelectricity.ts`, `src/db.ts`, `src/store.ts`, `src/collect-run.ts`
- Create: `test/fixtures/oe-data-fueltech.json`, `test/fixtures/oe-market-curtail.json` (captured from the live API once, trimmed to ~3 intervals)
- Test: `test/sources.test.ts`, `test/store.test.ts`, `test/db.test.ts`

**Interfaces:**
- Produces: `GridRow` gains `rooftopMw: number | null; curtailSolarMw: number | null; curtailWindMw: number | null`. `grid_5m` gains columns `rooftop_mw`, `curtail_solar`, `curtail_wind` (REAL, nullable). `mix` keeps exactly today's group keys and values (`solar` still includes rooftop), so `actual()`, history and the engine are unchanged.

- [ ] **Step 1: Check the credit cost first.** With `OE_KEY` set on the Pi, make one market call with `metrics=price&metrics=demand&metrics=curtailment_solar_utility&metrics=curtailment_wind` and read the response/credit headers or the account usage page. Ledger the result. If it costs more than one call, skip the curtailment parts of this task (the fallback is in Task 3) and note it.
- [ ] **Step 2: Capture fixtures** with `secondary_grouping=fueltech` for the data call and the four-metric market call (NSW1, 5m, 15 minutes). Commit trimmed fixtures.
- [ ] **Step 3: Write failing tests**:
  - `parseOeData with fueltech grouping rebuilds the same groups`: from the fixture, `mix` has keys among `coal, gas, solar, wind, hydro, bioenergy, distillate, battery` only; `mix.solar === solar_utility + solar_rooftop (+ solar_thermal if present)`; `rooftopMw` equals the `solar_rooftop` value; `mix.battery` equals discharging minus charging (whatever sign convention the fixture shows; assert it is negative in a charging interval).
  - `parseOeMarket reads curtailment`: `curtailSolarMw` and `curtailWindMw` from the fixture.
  - `openDb adds the new columns to an existing database` (create a db with the old schema first).
  - `upsertGrid stores rooftop and curtailment`.
- [ ] **Step 4: Run** → FAIL.
- [ ] **Step 5: Implement** a `FUELTECH_GROUP: Record<string, string>` map (coal_black/coal_brown→coal; gas_*→gas; solar_utility/solar_rooftop/solar_thermal→solar; wind/wind_offshore→wind; hydro→hydro; bioenergy_*→bioenergy; distillate→distillate; battery_discharging/battery_charging→battery as net; pumps excluded), verified against the fixture. Unknown fueltechs go to `other` and are logged once. `openDb` runs `ALTER TABLE grid_5m ADD COLUMN …` only when `PRAGMA table_info` lacks it. `fetchGrid30m` (backfill) keeps working (new fields null).
- [ ] **Step 6: Run** `npm test` → pass. **Commit** `feat: rooftop and switched-off solar and wind in grid data`.

### Task 3: AEMO live dispatch (flows with neighbours, power station output)

**Files:**
- Create: `src/sources/dispatch.ts`, `test/dispatch.test.ts`, `test/fixtures/dispatchis-sample.csv`, `test/fixtures/scada-sample.csv` (a few rows cut from real files)
- Modify: `src/db.ts`, `src/store.ts`, `src/collect-run.ts`, `test/collect.test.ts`

**Interfaces:**
- Consumes: `scanMms`, `scanMmsZipStream` (`src/mms.ts`), `parseNemwebIndex`, `getBuffer`, `getText`.
- Produces:
  - `type Neighbour = 'Queensland' | 'Victoria' | 'South Australia'`
  - `const INTERCONNECTORS: Record<string, { neighbour: Neighbour; nswIsFrom: boolean }>`: `NSW1-QLD1` and `N-Q-MNSP1` → Queensland, `nswIsFrom: true`; `VIC1-NSW1` → Victoria, `nswIsFrom: false`; the NSW–SA link's id (read from a current DispatchIS file; e.g. it may be `NSW1-SA1` or similar) → South Australia.
  - `parseInterconnectors(t: Tables): { ts: number; id: string; mw: number }[]` (METEREDMWFLOW, INTERVENTION 0, ts = SETTLEMENTDATE as period end in epoch ms).
  - `intoNsw(rows): { neighbour: Neighbour; mw: number }[]`: summed per neighbour, positive = into NSW.
  - `parseScada(t: Tables): { ts: number; duid: string; mw: number }[]`.
  - `fetchDispatch(): Promise<{ flows: {ts,id,mw}[]; units: {ts,duid,mw}[]; curtail?: { ts: number; solarMw: number; windMw: number } }>`: newest file from `/Reports/Current/DispatchIS_Reports/` and `/Reports/Current/Dispatch_SCADA/`, streamed.
  - Tables: `flows_5m(ts, id, mw, PRIMARY KEY(ts,id))` pruned to 2 days on insert; `unit_now(duid PRIMARY KEY, ts, mw)` replaced each run.
  - Deps: `fetchDispatch` added to `Deps`/`realDeps`; collector source `'dispatch'` every 5 minutes, run before `aemo`.
- **Curtailment fallback (only if Task 2 Step 1 said extra metrics cost credits):** from DispatchIS `DISPATCH,UNIT_SOLUTION` rows for NSW semi-scheduled solar and wind DUIDs, switched-off = Σ max(0, AVAILABILITY − TOTALCLEARED). Then `grid_5m.curtail_*` is filled from here instead.

- [ ] **Step 1: Write failing tests**: `parseInterconnectors reads metered flow` (fixture); `intoNsw flips NSW1-QLD1 so exports are negative` (NSW1-QLD1 +500 → Queensland −500; VIC1-NSW1 +300 → Victoria +300; N-Q-MNSP1 adds to Queensland); `unknown interconnector with NSW in its id is kept out and reported`; `parseScada reads unit output`; `collector stores dispatch and prunes flows older than 2 days` (fake deps).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Use the streaming zip scanner. Filter rows in the scanner callbacks so only NSW-relevant rows are kept.
- [ ] **Step 4: Run** `npm test` → pass. Run `npm run build && node --expose-gc dist/collect.js` locally twice and check peak RSS stays well under 100 MB (`/usr/bin/time -l` on macOS).
- [ ] **Step 5: Commit** `feat: flows with neighbouring states and live power station output from AEMO`.

### Task 4: Power station list (facilities, once a day)

**Files:**
- Create: `test/fixtures/oe-facilities.json` (captured once, trimmed to ~10 facilities across fuels)
- Modify: `src/sources/openelectricity.ts`, `src/db.ts`, `src/store.ts`, `src/collect-run.ts`
- Test: `test/sources.test.ts`, `test/collect.test.ts`

**Interfaces:**
- Produces: `type Facility = { code: string; name: string; fuel: string; lat: number; lng: number; capacityMw: number; duids: string[] }` where `fuel` is a group key from Task 2 (rooftop never appears). `parseOeFacilities(json): Facility[]` (skips facilities without a location; `fuel` = the group of its largest unit; `capacityMw` = Σ unit capacities; `duids` = unit codes). `fetchFacilities(key): Promise<Facility[]>` (`/facilities/?network_region=NSW1&status_id=operating`). Table `facilities(code PK, name, fuel, lat, lng, capacity_mw, duids TEXT)` replaced wholesale. Collector source `'facilities'` every 24 h.

- [ ] **Step 1: Failing tests**: `parseOeFacilities maps units to a facility with location and capacity`; `skips facilities without a location`; `collector fetches facilities at most once a day` (two runs 5 minutes apart → one call).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Confirm on the fixture that unit codes match AEMO DUIDs (ledger the finding; if not, add a mapping note and match by code where possible).
- [ ] **Step 4: Run** `npm test` → pass. **Commit** `feat: NSW power station list from Open Electricity`.

### Task 5: Temperature in Sydney and Canberra

**Files:**
- Modify: `src/sources/openmeteo.ts`, `src/db.ts`, `src/store.ts`, `src/collect-run.ts`
- Test: `test/sources.test.ts`, `test/store.test.ts`

**Interfaces:**
- Produces: `weather_1h` gains `temp_cbr REAL, temp_syd REAL`. `fetchWeather(): Promise<{ ts: number; gti: number; tempCbr: number | null; tempSyd: number | null }[]>` replacing `fetchIrradiance` in `realDeps` (Canberra call adds `temperature_2m`; one extra Open-Meteo call for Sydney `-33.87,151.21`, `temperature_2m` only). `upsertWeather` writes all four.

- [ ] **Step 1: Failing tests**: `parseOpenMeteo reads temperature when present`; `merges Sydney temperature by hour`; `upsertWeather stores temperatures`.
- [ ] **Step 2–4:** Run → FAIL, implement, run → pass. **Commit** `feat: Sydney and Canberra temperature`.

### Task 6: The live picture model and summary sentence

**Files:**
- Create: `src/engine/picture.ts`, `test/picture.test.ts`

**Interfaces:**
- Consumes: tables from Tasks 2–5; `liveNow` from `src/engine/slots.ts`.
- Produces:
  ```ts
  export type Source = { key: 'coal'|'gas'|'hydro'|'wind'|'solar'|'rooftop'|'bioenergy'|'distillate'|'battery'|'import'|'other'; label: string; mw: number; neighbour?: Neighbour };
  export type Sink = { key: 'homes'|'battery'|'export'; label: string; mw: number; neighbour?: Neighbour };
  export type Picture = {
    ts: number; stale: boolean;                 // stale: newest grid row older than 30 min
    sources: Source[];                          // sorted largest first; under 1% of total merged into 'other'
    sinks: Sink[];
    switchedOff: { solarMw: number; windMw: number } | null;
    temps: { sydney: number | null; canberra: number | null };
    demandNote: 'high' | 'low' | 'normal' | null; // demand vs the 28-day mean for this half-hour (±10%)
    renewShare: number;
  };
  export function buildPicture(db: DatabaseSync, now: number): Picture | null;
  export function summarySentence(p: Picture): string;
  export const HOME_AVG_KW: number;            // builder sets it with a cited source (e.g. average NSW household consumption)
  export function homesFor(mw: number): string; // "about 840,000 homes", rounded to 2 significant figures
  ```
  `solar` here is big solar only (`mix.solar − rooftop_mw`, floored at 0); `rooftop` is `rooftop_mw`. Battery discharging is a source; charging is a sink. Imports are sources per neighbour; exports are sinks per neighbour. Flows under 50 MW are omitted.

- [ ] **Step 1: Failing tests** (build a small in-memory db per case):
  - `midday: solar first, rooftop split out, sentence names solar and coal shares` → sentence starts "Right now solar (big farms and rooftops) makes 52%".
  - `night: no solar clause, no switched-off clause`.
  - `importing from Queensland adds a clause with homes equivalent` (contains "buying" and "from Queensland" and "homes").
  - `exporting to Victoria reads as selling`.
  - `small flows under 50 MW are left out`.
  - `switched-off solar over 50 MW adds the clause "switched off because there's more than the grid needs"`.
  - `missing flows and facilities still builds a picture`; `no grid rows → null`; `stale when newest row is 40 minutes old`.
  - `sentence never contains MW without words` (regex: every `\d+ MW` is preceded within the clause by a plain noun).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass. **Commit** `feat: live picture model and plain-English summary`.

### Task 7: "How it flows" SVG

**Files:**
- Create: `src/web/flow.ts`, `test/flow.test.ts`

**Interfaces:**
- Consumes: `Picture`.
- Produces: `flowSvg(p: Picture): string` (SVG with `role="img"` and `aria-labelledby` pointing at the summary sentence id `power-summary`) and `flowTable(p: Picture): string` (visually hidden `<table>` of sources and sinks).
- Geometry (choose freely within this): sources stacked left, single NSW bar centre, sinks right; band thickness proportional to MW with a 2 px minimum; switched-off drawn as a dashed band from the solar/wind source ending before the NSW bar, labelled "switched off: N MW"; each band labelled with plain name + MW at its source end; colours via the `--f-*` tokens; each band a `<g class="band" data-key=… tabindex="0">` for highlight.

- [ ] **Step 1: Failing tests**: `one band per source and sink with labels`; `band heights are proportional to MW`; `switched-off band only when present`; `fits a 320-wide viewBox without labels overflowing` (check every label's x+estimated width ≤ viewBox width for a long label like "From South Australia"); `table lists the same numbers`.
- [ ] **Step 2–4:** Run → FAIL, implement, run → pass. **Commit** `feat: flow diagram of where NSW's power comes from`.

### Task 8: "Where it's made" map

**Files:**
- Create: `src/web/nsw-outline.ts` (exported simplified outline path data for NSW + ACT and short QLD/VIC/SA border stubs, projected to a fixed viewBox; header comment names the boundary source and licence), `scripts/make-outline.mjs` (dev-only, not shipped, documents how the path was simplified), `src/web/map.ts`, `test/map.test.ts`

**Interfaces:**
- Consumes: `Picture`, `facilities` rows, `unit_now` rows.
- Produces: `project(lat: number, lng: number): [x: number, y: number]` (same projection as the outline); `mapSvg(p: Picture, stations: { name: string; fuel: string; lat: number; lng: number; capacityMw: number; mw: number | null }[]): string`. Station output = Σ `unit_now.mw` over its DUIDs (null when none). Circle area ∝ MW; zero/null → small hollow ring. Each station is a `<button>`-equivalent (`<g role="button" tabindex="0" aria-label="Bayswater, coal, 1,820 MW now, 69% of its maximum">`) with an invisible hit circle of at least 22 px radius. Labels on the five largest by output. Arrows at each neighbour's border sized by flow, labelled "+620 MW from Queensland". Rooftop overlay over the east coast with its label. `stationsFor(db): …` helper reads facilities + unit_now in one query.
- Boundary source: use a public-domain or CC BY source (e.g. ABS state boundaries, CC BY 4.0; credit it in the "How we get this data" section and README). Keep the committed path small (aim under 8 KB).

- [ ] **Step 1: Failing tests**: `project puts Sydney east of Canberra and north of it`; `one focusable station per facility with an accessible name`; `largest five are labelled`; `stations with no live output are hollow`; `arrows only for neighbours with flows`; `renders without facilities (outline, arrows, rooftop only)`.
- [ ] **Step 2–4:** Run → FAIL, implement, run → pass. **Commit** `feat: NSW map of power stations sized by live output`.

### Task 9: The card on the page (switch, chips, progressive enhancement)

**Files:**
- Create: `public/grid.js` (under ~2 KB, no build step), `src/web/power-card.ts`
- Modify: `src/web/page-home.ts`, `src/web/page-me.ts`, `src/web/view.ts`, `src/web/routes.ts` (serve `grid.js` with the CSS cache rules), `public/app.css`
- Test: `test/page-home.test.ts`, `test/routes.test.ts`

**Interfaces:**
- Consumes: `buildPicture`, `summarySentence`, `flowSvg`, `flowTable`, `mapSvg`, `stationsFor`.
- Produces: `HomeView` gains `picture: Picture | null` and `stations: Station[]` (built in `buildView`, inside the existing 60 s cache). `powerCard(v: HomeView): string`: `<section id="power">` with h2 "Where your power comes from", `<p id="power-summary">`, a two-button switch (`aria-pressed`), both views in the HTML (flow visible, map in a sibling panel), chips (temperature + demand note, batteries, one per neighbour flow), "as of 2:05 pm" when stale. Without JS (`<html>` lacks `js` class) both panels show one under the other. `grid.js` adds the `js` class, wires the switch, highlights a band on hover/focus, and opens a small station panel on tap/Enter. No animation runs when `prefers-reduced-motion: reduce`; band highlights are instant colour changes only.
- Replaces the `mixBars` section on the home page; `/me` gets the card below its personal sections. `mixBars` stays exported only if still used elsewhere; otherwise delete it with its CSS.

- [ ] **Step 1: Failing tests**: `home shows the power card with summary, switch and both views`; `home no longer shows the old mix bars`; `card is omitted gracefully when picture is null` (section shows "Live data is catching up" line, page still 200); `stale picture shows "as of"`; `public /grid.js is served with a long cache and a version query`.
- [ ] **Step 2–4:** Run → FAIL, implement, run → pass. Then check in the browser at 1280 and 320 px, light and dark, JS on and off (disable via devtools or by blocking `grid.js`). **Commit** `feat: where your power comes from card`.

### Task 10: This year on the grid

**Files:**
- Create: `src/records.ts`, `test/records.test.ts`
- Modify: `src/web/page-home.ts`, `src/web/view.ts`, `public/app.css`

**Interfaces:**
- Consumes: `grid_5m`, `actual()` from `src/engine/slots.ts`, `hourlyPattern`/`greenestHour` from `src/patterns.ts`.
- Produces:
  ```ts
  export type Records = {
    greenest: { ts: number; share: number } | null;           // past 365 days
    vsLastYear: { month: string; points: number } | null;      // null until 13 months of data
    greenestDayThisMonth: { day: number; share: number } | null;
    negativeHours: number;                                     // past 365 days; 30m rows count 0.5 h, 5m rows 1/12 h
    greenestHour: number | null;                               // 0–23 on a typical day
  };
  export function yearRecords(db: DatabaseSync, now: number): Records;
  export function recordsStrip(r: Records): string;            // four tiles + link to /patterns
  ```
  Cached in `view.ts` for 1 hour (single entry, not per plan). Compute with SQL aggregates where possible; never load a year of rows into an array at once (iterate with `stmt.iterate()`).

- [ ] **Step 1: Failing tests**: `greenest moment is the highest share`; `negative hours weight 30m and 5m rows correctly`; `vsLastYear is null with 12 months of data and present with 13`; `strip swaps in greenest day this month when vsLastYear is null`; `strip handles an empty database`.
- [ ] **Step 2–4:** Run → FAIL, implement, run → pass. **Commit** `feat: this year on the grid records`.

### Task 11: How we get this data

**Files:**
- Create: `src/web/journey.ts`, `test/journey.test.ts`
- Modify: `src/web/page-home.ts`, `public/app.css`

**Interfaces:**
- Consumes: `meta` run times (`lastRun:<source>` keys written by `markRun`; check the exact key names in `src/store.ts`), `newestGridTs`.
- Produces: `dataJourney(fresh: Record<'grid'|'dispatch'|'aemo'|'weather'|'facilities', number | null>, now: number): string`: five `<details>` steps (step 2 `open`) in a horizontal row on wide screens, vertical on phones, connected by a dashed line. Copy exactly as in the spec's "How we get this data" section, plain words only. Step 2 holds three source cards each with a live dot: green "fetched N minutes ago" when within 2× its schedule, amber "last fetched at 2:05 pm" otherwise, grey "not yet" when null. Then the "What this can't tell you" list. Credits the map boundary source and the average-home figure's source.
- [ ] **Step 1: Failing tests**: `five steps, the second open`; `fresh source shows minutes ago`; `late source shows the time in amber`; `never-run source says not yet`; `copy has no unexplained jargon` (no bare "MW", "curtailment", "interconnector", "dispatch" outside parentheses after a plain phrase).
- [ ] **Step 2–4:** Run → FAIL, implement, run → pass. **Commit** `feat: how we get this data journey`.

### Task 12: Public repo: licence, README, community files, CI

**Files:**
- Create: `LICENSE` (MIT, `Copyright (c) 2026 Vexto Apps`, matching WattsWeekly's footer credit), `CONTRIBUTING.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `.github/ISSUE_TEMPLATE/idea.md`, `.github/pull_request_template.md`, `.github/workflows/ci.yml`, `docs/images/` (screenshots taken in Task 13, light and dark, desktop and phone, plus a short GIF of the switch if practical)
- Modify: `README.md` (rewrite in the spec's order; move today's deploy, Cloudflare, email and LED instructions under a collapsible "Deploy on a Raspberry Pi" `<details>`, losing nothing), `package.json` (`"license": "MIT"`, `"repository"`, `"homepage"`; keep `"private": true` since it isn't published to npm)

**Interfaces:** none in code.

- [ ] **Step 1:** CI workflow: on push and pull_request, `ubuntu-latest`, `actions/setup-node` with Node 26, `npm ci`, `npm run build`, `npm test`. Pin action versions.
- [ ] **Step 2:** README: title + one-line pitch; badges (MIT, Node ≥ 24.6, CI status, "zero runtime dependencies"); hero screenshot; why it exists; what it does; how it works (Mermaid `flowchart LR` of the five-step journey + data sources table with licences); run it yourself (clone, `npm ci`, `npm run backfill`, `npm run collect`, `npm start`, open `http://public.localhost:3001`); deploy on a Pi (collapsed); project rules (memory and API budgets and why); credits and data licences (MIT covers code only; Open Electricity CC BY-NC 4.0; AEMO terms; Open-Meteo terms; boundary data credit); licence.
- [ ] **Step 3:** Scrub check: `git grep -n -i -E "origin|31\.4985|sea lion|byd sea|wife|away\": \[[0-9]"` returns nothing personal (the generic `byd` appliance id is fine).
- [ ] **Step 4:** `npm test` passes; preview README rendering with `gh markdown-preview` or by reading it on the pushed branch. **Commit** `docs: MIT licence, README rewrite, community files and CI`.
- [ ] **Step 5 (ask first):** set GitHub description, topics (`electricity`, `nem`, `nsw`, `solar`, `raspberry-pi`, `nodejs`, `open-data`) and website `https://grid.wattsweekly.com` with `gh repo edit`.

### Task 13: Verify on the Pi and ship (ask first)

- [ ] **Step 1:** Full `npm test` and `npm run build` locally; browser check of `/`, `/patterns`, `/embed`, `/me` (dev host) at 1280 and 320 px, light and dark, JS off; keyboard through the switch and map. Run Lighthouse accessibility on the public page (target 100). Take the README screenshots now and commit them.
- [ ] **Step 2:** Run code-simplifier on the changed code, then web-design-guidelines on the changed UI, then `/code-review`, then `/security-review` (required before deploy). Fix what they find; report each.
- [ ] **Step 3 (ask Mohammad):** push the branch, open a PR, merge to `main` after his OK.
- [ ] **Step 4 (ask Mohammad):** deploy to the Pi with `deploy.sh`; run one collection; check `journalctl -u grid-collect` shows `dispatch`, `facilities` and the new weather fields; measure collector peak memory (`systemctl show grid-collect -p MemoryPeak` or `/usr/bin/time -v`) under 100 MB and web RSS growth ≤ 5 MB after an hour; Open Electricity calls/day projected ≤ 350.
- [ ] **Step 5:** Check grid.wattsweekly.com and the WattsWeekly home card from outside; purge the Cloudflare cache only if the old page persists beyond 60 s.
