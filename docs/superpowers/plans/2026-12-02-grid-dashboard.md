# Grid Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Raspberry Pi service that collects NSW1 grid data, home solar and forecasts, and tells Mohammad and the public when to run each big appliance. It has a public site (`grid.wattsweekly.com`), a private site (`grid.vexto.app`), and evening emails.

**Architecture:** Short-lived collector and email processes on systemd timers write to one SQLite file. A long-running `node:http` server renders HTML/SVG on the server, routing by `Host` header. A pure advice engine (no I/O) turns stored rows into 30-minute slots and finds windows per plan type and appliance. It's the same shape as Vexto Pulse (`~/Documents/Repos/vexto-pulse`), whose `src/http.ts`, unit files and `deploy.sh` are the templates.

**Tech Stack:** Node 24.6+ (Node 26 LTS on the Pi), TypeScript 7 (`tsc` to `dist/`), `node:sqlite`, `node:https`, `node:zlib`, `node:test`. No runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-02-grid-dashboard-design.md`

## Global Constraints

- No runtime dependencies. `devDependencies` only: `typescript`, `@types/node` (same versions as vexto-pulse).
- No `fetch()` in production code. Use `node:https` (fetch costs about 50 MB). Production runs `dist/` JS, never `.ts`.
- TypeScript is erasable-only (no enums, namespaces or parameter properties). Copy vexto-pulse `tsconfig.json` verbatim.
- Web server RSS under 70 MB. Collector peak under 100 MB (systemd `MemoryMax=100M`).
- Timestamps are epoch ms in UTC. Market time is NEM = UTC+10 with no daylight saving. Display time is `Australia/Sydney` via `Intl.DateTimeFormat`.
- Secrets live in `/etc/grid-dashboard/env` (mode 600) and personal settings in `/etc/grid-dashboard/me.json` (mode 600). Neither is ever in git. `.gitignore` covers `data/`, `dist/`, `node_modules/`, `me.json`, `.env*`.
- No address, NMI, account number or bill data anywhere in the repo.
- Every public page and `/api/now.json` carries: `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.
- Open Electricity free tier: 500 credits a day and 2 requests a second. The collector budget is at most 350 calls a day. Back off (skip until the next run) on HTTP 429.
- The web server listens on `127.0.0.1:3001` (Vexto Pulse uses 3000).
- Public host: `grid.wattsweekly.com`. Private host: `grid.vexto.app` (whole host behind Cloudflare Access). Any other `Host` (localhost) is treated as private for development.
- Public responses: `Cache-Control: public, max-age=60`. Private: `Cache-Control: private, no-store`.
- The owner's plan lives only in `me.json` on the Pi. `me.example.json` uses generic values (flat 30 c/kWh, feed-in 7 c/kWh); the engine uses one feed-in rate all day (see Task 6).

## Review Focus

1. **Stale or missing data** (collector down, null values, newest grid row older than 30 min): pages show "Data delayed since {time}" and the verdict is `unknown`, never a stale "good". Owned by Task 6 (`verdictNow`) and Task 8.
2. **Daylight saving edges in Canberra** (5 Apr 2026 and 4 Oct 2026 style days): window labels, `.ics` times and the "18:00" email trigger use the right local hour. Owned by Task 1 (`time.test.ts`) and Task 9 (`ics.test.ts`).
3. **Negative wholesale prices:** costs go below zero, the best window picks them, and charts scale an axis that crosses zero. Owned by Task 6 and Task 8.
4. **No window fits** (appliance longer than the remaining horizon, or the earliest-to-latest span too short): `bestWindow` returns `null`, and the UI says "No good window in the next 24 h. Any time is about the same." Owned by Task 6 and Task 8.
5. **Hostile query strings on public endpoints** (unknown plan, rates of 1e9, `<script>` in parameters): unknown values fall back to defaults, numbers are clamped to 0–200 c/kWh, and all output is HTML-escaped. Owned by Task 8 and Task 10.

---

# Chunk 1: Data engine

### Task 1: Scaffold, HTTP and time helpers

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `CLAUDE.md`, `README.md` (stub), `src/http.ts`, `src/time.ts`
- Test: `test/time.test.ts`, `test/http.test.ts`

**Interfaces:**
- Produces:
  - `getJson(url, headers?, timeoutMs?): Promise<unknown>`, `postJson(url, body, headers?, timeoutMs?): Promise<unknown>`, `getBuffer(url, headers?, timeoutMs?): Promise<Buffer>`, and `getText(url): Promise<string>`. Each throws `HttpError` with `.status: number` on a non-2xx response.
  - `nemToMs(s: string): number`, which accepts `"2026/12/02 18:00:00"` and `"2026-12-02 18:00:00"`.
  - `localParts(ms): { date: string /*YYYY-MM-DD*/, hhmm: string, weekday: number /*0=Sun*/ }` in Australia/Sydney.
  - `fmtTime(ms): string` (for example `"1:30 pm"`), `fmtRange(a, b): string`, and `slotStart(ms, minutes=30): number` (floor).
  - `localMs(date: string, hhmm: string): number`, the epoch ms of a Canberra wall-clock time.

- [ ] **Step 1:** Copy `package.json` scripts and engines, `tsconfig.json`, and the `src/http.ts` pattern from vexto-pulse. The package is named `grid-dashboard` and the user-agent is `GridDashboard/1.0 (+https://grid.wattsweekly.com)`. Scripts: `build`, `start` (`dist/server.js`), `collect` (`dist/collect.js`), `backfill` (`dist/backfill.js`), `email` (`dist/email.js`), and `test`. Add `getBuffer` and `getText` to `http.ts`, and make errors throw `class HttpError extends Error { status: number }` (the status is assigned in the constructor body, not as a parameter property). `CLAUDE.md` copies vexto-pulse's Rules section plus the API budget and the private/public host rule from Global Constraints.
- [ ] **Step 2:** Write `test/time.test.ts`:
  - `nemToMs("2026/12/02 18:00:00") === Date.UTC(2026,11,2,8,0)`.
  - `localParts(Date.UTC(2026,11,2,8,0)).hhmm === "19:00"` (AEDT).
  - `localParts(Date.UTC(2026,5,2,8,0)).hhmm === "18:00"` (AEST).
  - `localMs("2026-10-04","03:00")` maps to 16:00 UTC on 3 Oct, i.e. 02:00 local doesn't exist and 03:00 is the first valid time.
  - `localMs("2026-04-05","02:30")` returns the first occurrence.
  - `slotStart` floors to :00 or :30.
- [ ] **Step 3:** `npm test`. It should fail (module missing).
- [ ] **Step 4:** Implement `src/time.ts` with `Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hourCycle: 'h23', ... })`. `localMs` guesses UTC+10, checks with `localParts` and adjusts by an hour if needed.
- [ ] **Step 5:** Write `test/http.test.ts` against a local `node:http` server: 200 JSON parses, 429 rejects with `HttpError` `status === 429`, and `getBuffer` returns bytes. Run `npm test`. It should pass.
- [ ] **Step 6:** `git init` is done already. Commit: `chore: scaffold grid-dashboard with http and time helpers`.

### Task 2: Database

**Files:**
- Create: `src/db.ts`
- Test: `test/db.test.ts`

**Interfaces:**
- Produces:
  - `openDb(path = process.env.GRID_DB ?? 'data/grid.db'): DatabaseSync`. It creates tables if missing, with WAL mode and `busy_timeout=5000`.
  - `getMeta(db, key): string | null` and `setMeta(db, key, value)`.
- Tables (all `ts` are epoch ms; `*_end` are period-ending times):
  - `grid_5m(ts INTEGER PRIMARY KEY, price REAL, demand REAL, mix TEXT /*JSON {group: MW}*/, emissions_t REAL)`
  - `forecast_30m(slot_end INTEGER PRIMARY KEY, price REAL, demand REAL, solar_mw REAL, wind_mw REAL, run INTEGER)`
  - `rooftop_30m(slot_end INTEGER PRIMARY KEY, mw REAL)`
  - `weather_1h(ts INTEGER PRIMARY KEY, gti REAL)` (`ts` is the hour end, W/m² mean over the preceding hour)
  - `home_5m(ts INTEGER PRIMARY KEY, pv_w REAL, feedin_w REAL, yield_today REAL, feedin_total REAL, consume_total REAL)`
  - `recommendations(day TEXT, appliance TEXT, plan TEXT, start INTEGER, end INTEGER, cost_c REAL, g_kwh REAL, PRIMARY KEY(day, appliance, plan))`
  - `charges(ts INTEGER PRIMARY KEY, kwh REAL)`
  - `emails(key TEXT PRIMARY KEY, sent_at INTEGER)`
  - `meta(key TEXT PRIMARY KEY, value TEXT)`

- [ ] **Step 1:** Test: open `:memory:`, check that all 9 tables exist, `setMeta`/`getMeta` round-trip, and opening twice is idempotent.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: sqlite schema`.

### Task 3: Zip and MMS CSV readers

**Files:**
- Create: `src/zip.ts`, `src/mms.ts`, `test/fixtures/predispatch-mini.zip`, `test/fixtures/predispatch-mini.csv`
- Test: `test/mms.test.ts`

**Interfaces:**
- Produces:
  - `unzipSingle(zip: Buffer): Buffer`. It reads the central directory (so data-descriptor zips work), then the first entry's local header, and `inflateRawSync`s it. It throws on a compression method other than 0 or 8.
  - `scanMms(csv: Buffer, want: Record<string, (row: Record<string, string>) => boolean>): Record<string, Record<string, string>[]>`. Keys are `"PREDISPATCH,REGION_PRICES"` style. It walks the buffer line by line with `indexOf(0x0a)` and only decodes lines starting with `I,` or `D,<wanted key>`, so an 11.7 MB file never becomes one string. Quoted fields are unquoted, and columns are mapped by the most recent matching `I` row.

- [ ] **Step 1:** Make the fixture. Download one live `PUBLIC_PREDISPATCHIS_*.zip` from `https://nemweb.com.au/Reports/Current/PredispatchIS_Reports/` and keep the `C` header, the `I` rows and 3 NSW1 plus 1 VIC1 `D` rows for `REGION_PRICES` and `REGION_SOLUTION`, plus the `C,"END OF REPORT"` row. Save it as `predispatch-mini.csv` and zip it with `zip -X` to `predispatch-mini.zip`.
- [ ] **Step 2:** Test:
  - `unzipSingle(fixtureZip)` equals the csv bytes.
  - `scanMms` with a filter `REGIONID === 'NSW1' && INTERVENTION === '0'` returns 3 rows per table.
  - Each row has `RRP`, `DATETIME`, `TOTALDEMAND`, `SS_SOLAR_UIGF` and `SS_WIND_UIGF` as strings.
  - VIC1 is excluded.
- [ ] **Step 3:** Run. It should fail. **Step 4:** Implement. **Step 5:** Run. It should pass.
- [ ] **Step 6:** Commit: `feat: zip and AEMO MMS csv readers`.

### Task 4: Source clients (parse functions are pure and tested; fetch functions are thin)

**Files:**
- Create: `src/sources/openelectricity.ts`, `src/sources/aemo.ts`, `src/sources/openmeteo.ts`, `src/sources/solax.ts`
- Fixtures: `test/fixtures/oe-data.json`, `oe-market.json`, `oe-rooftop.json`, `openmeteo.json`, `solax.json`, and `nemweb-index.html` (a saved directory listing)
- Test: `test/sources.test.ts`

**Interfaces:**
- Consumes: `http.ts`, `time.ts`, `mms.ts`, `zip.ts`
- Produces:
  - `type GridRow = { ts: number; price: number|null; demand: number|null; mix: Record<string, number>; emissionsT: number|null }`
  - `parseOeData(json): Map<number, { mix: Record<string,number>; emissionsT: number|null }>`. It reads `data[]` where `metric` is `power` or `emissions`. The group comes from `results[].columns.fueltech_group` and the timestamp from `Date.parse(data[i][0])`. It sums emissions across groups and drops `battery_charging`, `battery_discharging` and `pumps` from the mix. It keeps `battery` (net), so nothing is counted twice.
  - `parseOeMarket(json): Map<number, { price: number|null; demand: number|null }>`
  - `fetchGrid(sinceMs: number, key: string): Promise<GridRow[]>`. It makes 2 calls:
    - `GET {OE_BASE}/data/network/NEM?metrics=power&metrics=emissions&interval=5m&network_region=NSW1&primary_grouping=network_region&secondary_grouping=fueltech_group&date_start={NEM-naive ISO of sinceMs}`
    - `GET {OE_BASE}/market/network/NEM?metrics=price&metrics=demand&interval=5m&network_region=NSW1&primary_grouping=network_region&date_start=...`

    It merges the two by `ts`. `OE_BASE` defaults to `https://api.openelectricity.org.au/v4`, and the header is `Authorization: Bearer {key}`. `sinceMs` is clamped to at most 7 days ago (the 8-day limit).
  - `fetchRooftopForecast(key): Promise<{ slotEnd: number; mw: number }[]>` from `market/network/NEM?metrics=solar_rooftop_forecast&interval=30m&network_region=NSW1&primary_grouping=network_region&date_start={now−1h}&date_end={now+48h}`. The builder confirms whether the timestamp is period-start or period-end from the docs, and normalizes to the end.
  - `parseNemwebIndex(html): string[]` (zip hrefs, sorted) and `latestPredispatchUrl(): Promise<string>`. The newest `PUBLIC_PREDISPATCHIS_*.zip` is in `https://nemweb.com.au/Reports/Current/PredispatchIS_Reports/`.
  - `parsePredispatch(csv: Buffer): { slotEnd: number; price: number; demand: number; solarMw: number; windMw: number }[]`. It uses `RRP` from `REGION_PRICES` and `TOTALDEMAND`, `SS_SOLAR_UIGF` and `SS_WIND_UIGF` from `REGION_SOLUTION`, joined on `DATETIME`, with `slotEnd = nemToMs(DATETIME)`. It filters NSW1 and `INTERVENTION=0`.
  - `parseOpenMeteo(json): { ts: number; gti: number }[]`. The request is `https://api.open-meteo.com/v1/forecast?latitude=-35.28&longitude=149.13&hourly=global_tilted_irradiance&tilt={tilt}&azimuth={azimuth}&timeformat=unixtime&past_days=1&forecast_days=2`, with defaults tilt 20 and azimuth 180 (north-facing; Open-Meteo uses 0 = south). `ts = time*1000`. The value is the mean over the hour ending at `ts`.
  - `parseSolax(json): { ts: number; pvW: number; feedinW: number; yieldToday: number; feedinTotal: number; consumeTotal: number } | null`. It uses `result.acpower` (W), `feedinpower` (W, negative means import), `yieldtoday` (kWh), `feedinenergy` (kWh) and `consumeenergy` (kWh). `ts` is `uploadTime` read as Canberra local via `localMs`. It returns null when `success` is false or `code !== 0`. The timezone is unverified, so the builder logs the raw `uploadTime` beside the server time on the first live run and adjusts if needed.
  - `fetchSolax(base, token, wifiSn)` does `POST {base}/api/v2/dataAccess/realtimeInfo/get`, with header `tokenId` and body `{"wifiSn": wifiSn}`. `base` comes from env `SOLAX_BASE` (default `https://global.solaxcloud.com`).

- [ ] **Step 1:** Save the fixtures. Take OE responses from one live call each (an OE key from env, or anonymous). Hand-write `solax.json` from the V2 doc example, with `acpower: 3200, feedinpower: 1800, yieldtoday: 12.4, feedinenergy: 4100.2, consumeenergy: 9050.7, uploadTime: "2026-12-02 13:05:00"`.
- [ ] **Step 2:** Tests, one per parser:
  - Row counts.
  - A known timestamp's values. For example, assert `mix.coal` equals the fixture's coal value at the first timestamp, `emissionsT` equals the sum across groups, and the mix has no `battery_charging` key.
  - `parsePredispatch` returns rows sorted by `slotEnd` with numeric fields.
  - `parseSolax` on `{success:false}` returns `null`.
- [ ] **Step 3:** Run. It should fail. **Step 4:** Implement. **Step 5:** Run. It should pass.
- [ ] **Step 6:** Commit: `feat: Open Electricity, AEMO, Open-Meteo and SolaX clients`.

### Task 5: Collector and backfill entry points

**Files:**
- Create: `src/collect.ts` (entry), `src/store.ts`, `src/backfill.ts` (entry)
- Test: `test/store.test.ts`, `test/collect.test.ts`

**Interfaces:**
- Consumes: Task 2, Task 4
- Produces:
  - `upsertGrid(db, rows)`, `upsertForecast(db, rows, runMs)`, `upsertRooftop`, `upsertWeather` and `insertHome`, all using `INSERT ... ON CONFLICT DO UPDATE`.
  - `due(db, source: string, everyMs: number, now: number): boolean` and `markRun(db, source, now)`, stored in `meta` as `last:<source>`.
  - `runCollect(now, deps): Promise<string[]>` returns one log line per source. `deps` lets tests swap fetchers.

Schedule (the timer fires every 5 min):

| Source | Every | Calls/day |
|---|---|---|
| OE grid (2 calls, `since` = newest `grid_5m.ts` or now−1 h) | 10 min | 288 |
| OE rooftop forecast | 60 min | 24 |
| AEMO predispatch | 30 min | 0 OE |
| Open-Meteo | 60 min | 0 OE |
| SolaX (only if `SOLAX_TOKEN` and `SOLAX_SN` are set) | 5 min | 0 OE |

That's 312 OE calls a day, under the 350 budget. Each source runs in its own try/catch, so one failure never blocks the others. On `HttpError` 429, mark the run anyway (back off until the next slot). The LED is set at the end (Task 15 adds it).

`backfill.ts`:
- Pulls `interval=30m` OE data and market data for NSW1 in 15-day chunks, going back from the oldest stored day to 365 days.
- Each 30m row is stored once in `grid_5m` (fine for patterns).
- At most 20 chunks per run (40 calls), so it takes about 2 runs. The cursor is saved in `meta` (`backfill:cursor`).
- Sleeps 1 s between calls.

- [ ] **Step 1:** Tests:
  - `due` is true first, false right after `markRun`, and true after `everyMs`.
  - `upsertGrid` twice with the same ts keeps one row with the newer values.
  - `runCollect` with fake deps where the OE fetcher throws `HttpError(429)` still runs the AEMO fetcher and returns a line containing `429`.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Live smoke test on the Mac. Run `OE_KEY=… GRID_DB=/tmp/g.db node --experimental-strip-types src/collect.ts`. Expect log lines for OE, AEMO and Open-Meteo, and `sqlite3 /tmp/g.db "select count(*) from grid_5m"` above 0. Measure `/usr/bin/time -l node dist/collect.js`, with max RSS under 100 MB during the AEMO parse.
- [ ] **Step 6:** Commit: `feat: collector and backfill`.

### Task 6: Advice engine

**Files:**
- Create: `src/engine/defaults.ts`, `src/engine/config.ts`, `src/engine/tariffs.ts`, `src/engine/slots.ts`, `src/engine/advise.ts`
- Test: `test/tariffs.test.ts`, `test/slots.test.ts`, `test/advise.test.ts`

**Interfaces:**
- Consumes: Task 2 tables, `time.ts`
- Produces:
  - `type PlanType = 'flat-solar' | 'flat' | 'tou' | 'wholesale' | 'green'`
  - `type Plan = { type: PlanType; flatC: number; fitC: number; tou?: { peakC: number; shoulderC: number; offpeakC: number; peak: [string,string][]; shoulder: [string,string][] }; networkC: number; solarKw: number; baseLoadKw: number; home: boolean /*true: Mohammad's real solar*/ }`
  - `type Appliance = { id: string; label: string; kw: number; hours: number; earliest: string; latest: string /*finish by, HH:MM*/; kind: 'delay' | 'charge' | 'climate' }`
  - `defaults.ts` holds:
    - `READER_PLANS: Record<string /*distributor*/, Plan>` for Evoenergy, Ausgrid, Endeavour and Essential, each value with a `// source, date` comment. The builder fills in current published TOU rates and windows. The flat default is 33 c/kWh, the feed-in default 5 c, `solarKw` 6.6 and `baseLoadKw` 0.5.
    - `APPLIANCES: Appliance[]` with the spec defaults: `byd` 2.3 kW × 3.5 h, `dishwasher` 1.8 × 2, `washer` 2 × 2, `cool` 4 kW × 3 h from 11:00 to 17:00, `heat` 4 × 3 from 12:00 to 18:00, and `oil-heater` 2 kW.
  - `loadMe(path = process.env.GRID_ME ?? '/etc/grid-dashboard/me.json'): Me | null`, where `Me = { plan: Plan; byd: { kwhToAdd: number; chargerKw: number; away: number[] /*weekdays 0-6*/ }; appliances?: Partial<Record<string, Partial<Appliance>>>; solax?: { tilt: number; azimuth: number } }`. It returns null if the file is missing; the public site works without it.
  - `costC(plan, slot, loadKw): number | null` (null for `green`):
    - flat-solar: `covered = min(load, max(0, solarKw_slot − baseLoad))`, then `(covered*fitC + (load−covered)*flatC)/load`. It uses the 7c feed-in tariff, not the 8 kWh cap tiers; this simplification is noted in a code comment.
    - flat: `flatC`
    - tou: rate by the slot's local start `hhmm` against the windows. Peak, then shoulder, else off-peak.
    - wholesale: `slot.price/10*1.1 + networkC`. `price` is in $/MWh, so dividing by 10 gives c/kWh, and 1.1 adds GST.
  - `type Slot = { start: number; end: number; price: number|null; renewShare: number; gKwh: number; solarKw: number; typical: boolean }`
  - `buildSlots(db, now, plan, me): Slot[]`. It covers 48 half-hours from `slotStart(now)`:
    - Use `forecast_30m` and `rooftop_30m` where `slot_end` matches.
    - Otherwise use the "typical" value: the mean of the same weekday and half-hour over 28 days of `grid_5m` (with `typical: true`).
    - `renewShare = (solar_mw + wind_mw + rooftop + hydroTypical) / (demand + rooftop)`, clamped to 0..1. `hydroTypical` is the mean `mix.hydro` for that half-hour over the last 14 days.
    - `gKwh = k * (1 − renewShare)`. `k` is the median over the last 28 days of `actualG / (1 − actualShare)` for rows with share < 0.95. Fallback k = 850.
    - `actualG = emissions_t / (totalMW/12) * 1000`, where `totalMW` sums the positive mix values.
    - `solarKw`: if `plan.home` and the slot is the current one with SolaX data under 15 min old, use `pv_w/1000`. Otherwise `plan.solarKw × gti/1000 × 0.8`, interpolating `weather_1h` to the slot's midpoint.
  - `liveNow(db, now): { ts: number; price: number|null; renewShare: number; gKwh: number; mix: Record<string,number> } | null`. It uses the newest `grid_5m` row and returns null if that's older than 30 min.
  - `type Window = { start: number; end: number; costC: number|null; gKwh: number; typical: boolean }`
  - `bestWindow(slots, appliance, plan): Window | null` and `worstWindow(...)`:
    - Take `n = ceil(hours*2)` contiguous slots whose start is at or after the next `earliest` and whose end is at or before the following `latest`. When `latest < earliest`, the window crosses midnight.
    - Score = the sum of `costC` (or `gKwh` for `flat` and `green`), using the sum of `gKwh` as the tie-break. Best is the minimum and worst the maximum.
    - Returns null when no candidate exists.
  - `verdictNow(slots, plan, loadKw, live): 'good' | 'okay' | 'poor' | 'unknown'`. It's `unknown` if `live` is null. Otherwise it ranks the current slot's score among all 48: the lowest third is good and the highest third poor.
  - `bydAppliance(me, weekday): Appliance`:
    - hours = `kwhToAdd / chargerKw`.
    - On home days the window is 00:00–23:59, and the engine picks it.
    - On away weekdays it's 18:00–07:00.

- [ ] **Step 1:** `tariffs.test.ts`:
  - flat-solar with solar 3 kW, base 0.5 and load 2.3 gives exactly 7.
  - With solar 1 kW, base 0.5 and load 2.3 it's `(0.5*7 + 1.8*30)/2.3`.
  - wholesale with price −50 and network 10 gives `−5.5+10 = 4.5`.
  - tou at 17:30 local in the peak window returns `peakC`.
  - green returns null.
- [ ] **Step 2:** `slots.test.ts`, seeding a `:memory:` db with 28 days of synthetic `grid_5m` and two forecast rows:
  - 48 slots.
  - The forecast slots have `typical: false` and the rest `typical: true`.
  - `renewShare` is within 0..1.
  - With no weather rows, `solarKw` is 0.
- [ ] **Step 3:** `advise.test.ts` with hand-built slots:
  - Picks the cheapest 3-slot run.
  - Respects an overnight 18:00–07:00 window.
  - Breaks ties by `gKwh`.
  - Returns null when `hours` exceeds the span (Review Focus 4).
  - Picks negative-cost slots (Review Focus 3).
  - `verdictNow` with `live = null` returns `unknown` (Review Focus 1).
  - `bydAppliance` with `away=[3]` on a Wednesday gives an 18:00–07:00 window and `hours ≈ 3.48` (8/2.3).
- [ ] **Step 4:** Run. It should fail. **Step 5:** Implement. **Step 6:** Run. It should pass.
- [ ] **Step 7:** Commit: `feat: advice engine`.

### Task 7: Deploy files (end of Chunk 1)

**Files:**
- Create: `deploy/grid-collect.service`, `deploy/grid-collect.timer` (`OnCalendar=*:0/5`), `deploy/grid-backfill.service`, `deploy.sh`, `me.example.json`, `README.md` (setup sections)

- [ ] **Step 1:** Unit files copy vexto-pulse's hardening:
  - `User=pi`, `WorkingDirectory=/home/pi/grid-dashboard`, `EnvironmentFile=-/etc/grid-dashboard/env`, `Environment=GRID_ME=/etc/grid-dashboard/me.json`.
  - `MemoryMax=100M`, `ProtectSystem=strict`, `ReadWritePaths=/home/pi/grid-dashboard/data`.
  - `deploy.sh` copies vexto-pulse's: pause the timer, build, restart, and warn on changed units. Its targets are `grid-web` and `grid-collect.timer`.
- [ ] **Step 2:** `me.example.json` holds Mohammad's plan rates, `solarKw: 6.6` (placeholder), the BYD settings `{ kwhToAdd: 8, chargerKw: 2.3, away: [] }` and the solax tilt and azimuth. README sections:
  - Env vars: `OE_KEY`, `SOLAX_BASE`, `SOLAX_TOKEN`, `SOLAX_SN`, and Resend settings.
  - Getting an Open Electricity key.
  - Installing the units.
  - Running the backfill twice.
- [ ] **Step 3:** `npm run build && npm test`, which should be all green.
- [ ] **Step 4:** Commit: `chore: systemd units, deploy script, setup docs`.
- [ ] **Step 5 (chunk gate):** Run the code-simplifier agent on `src/` and `/code-review`. Fix real findings and commit. Report to Mohammad in 3 lines.

---

# Chunk 2: Everything you see

Load the **frontend-design** skill before Task 8. Match WattsWeekly's typography (Inter body, Playfair Display headings), serving the fonts from `@fontsource` copies in `public/` or system fallbacks. No client framework. There's one small inline script for the plan picker, which keeps the choice in localStorage behind a try/catch and adds it to the URL.

### Task 8: Public dashboard `/`

**Files:**
- Create: `src/web/html.ts` (`esc`, `layout(title, body, opts)`), `src/web/chart.ts`, `src/web/params.ts`, `src/web/page-home.ts`, `public/` (fonts, `app.css`)
- Test: `test/params.test.ts`, `test/page-home.test.ts`

**Interfaces:**
- Consumes: Task 6 (`buildSlots`, `liveNow`, `bestWindow`, `worstWindow`, `verdictNow`, `READER_PLANS`, `APPLIANCES`)
- Produces:
  - `readPlanParams(url: URL): { plan: Plan; distributor: string; type: PlanType }`. The query keys are `plan`, `dist`, `rate` and `fit`. Unknown values fall back to `flat-solar` and `evoenergy`, and numbers are clamped to 0–200.
  - `lineChart(series: { label: string; values: (number|null)[]; unit: string }[], xLabels: string[]): string` (inline SVG; the axis includes 0 when values are negative).
  - `renderHome(view: HomeView): string`, where `HomeView = { live, verdict, windows: { appliance: Appliance; best: Window|null; worst: Window|null }[], slots: Slot[], plan, distributor, generatedAt }`.

Page content, top to bottom:
1. Verdict banner ("Good time to run things", "Okay", "Poor, wait until {fmtTime}", or "Data delayed since {time}").
2. Plan picker.
3. One card per appliance with best and worst window. Delay-start appliances say "Set the delay start to {time}". When there's no window, say "No good window in the next 24 h. Any time is about the same." When the window is typical, add "(typical pattern, not forecast)".
4. A 24-hour chart of cost, renewable share and gCO₂/kWh.
5. Mix now, as a bar per fuel group.
6. Heating card: $/h of heat for reverse cycle (COP 3.5, 4 kW of heat) versus oil heater (2 kW), at the plan's current rate, plus "New oil heaters use the same power for the same heat."
7. Attribution footer.

- [ ] **Step 1:** Tests:
  - `readPlanParams` with `?plan=evil&rate=1e9` gives `flat-solar` with rate 200 (Review Focus 5).
  - `renderHome` with `live: null` contains "Data delayed".
  - With a `<script>` appliance label, the output contains `&lt;script&gt;`.
  - With `best: null` it contains "Any time is about the same".
  - `lineChart` with a negative value renders a 0 gridline.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: public dashboard page`.

### Task 9: Patterns, embed, JSON and calendar

**Files:**
- Create: `src/patterns.ts`, `src/web/page-patterns.ts`, `src/web/page-embed.ts`, `src/web/ics.ts`, `src/web/api.ts`
- Test: `test/patterns.test.ts`, `test/ics.test.ts`, `test/api.test.ts`

**Interfaces:**
- Produces:
  - `hourlyPattern(db, days=90): { weekday: number; hour: number; gKwh: number; price: number }[]` (Canberra local hours).
  - `greenestHour(pattern)`.
  - `renderPatterns(...)` shows a weekday × hour heatmap as SVG, "Greenest hour: {day} {hour}", and the honest "Is Canberra 100% renewable?" note. That note says the ACT buys renewable output equal to its yearly use under contract, while the power in your wires is the NSW mix shown here.
  - `renderEmbed(view)` is a 320×160 card: verdict, the next best BYD-type window, and a link "Full forecast" to `https://grid.wattsweekly.com/?…` with `target="_top"`.
  - `nowJson(view): object` returns `{ generatedAt, attribution, live, verdict, slots, windows }`.
  - `buildIcs(windows: { appliance: Appliance; best: Window }[], name: string): string`:
    - VCALENDAR with one VEVENT per window.
    - `DTSTART`/`DTEND` in UTC (`YYYYMMDDTHHMMSSZ`).
    - `UID = {applianceId}-{start}@grid.wattsweekly.com`.
    - CRLF line endings.
    - `REFRESH-INTERVAL;VALUE=DURATION:PT6H`.

- [ ] **Step 1:** Tests:
  - `hourlyPattern` on seeded rows puts a UTC 02:00 row into local hour 13 in December and 12 in June (Review Focus 2).
  - `buildIcs` output contains `BEGIN:VEVENT`, ends lines with `\r\n`, and `DTSTART:20261202T030000Z` for start `Date.UTC(2026,11,2,3)`.
  - `nowJson` contains the attribution.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: patterns, embed card, JSON API and calendar feed`.

### Task 10: Server and host routing

**Files:**
- Create: `src/server.ts` (entry), `src/web/routes.ts`, `deploy/grid-web.service`
- Test: `test/routes.test.ts`

**Interfaces:**
- Produces: `route(req: { method: string; host: string; url: URL; body?: string }, ctx): { status: number; headers: Record<string,string>; body: string|Buffer }`. It's pure, so it's tested without a socket.
  - Public paths: `/`, `/patterns`, `/embed`, `/api/now.json`, `/calendar.ics`, `/public/*`.
  - Private-only paths: `/me` and `POST /me/charge` (Task 12).
  - Public host: private paths return 404, and the response carries `Cache-Control: public, max-age=60`.
  - Private host: `/` returns 302 to `/me`, and every response carries `Cache-Control: private, no-store` plus `X-Robots-Tag: noindex`.
  - `/embed` sends `Content-Security-Policy: frame-ancestors https://wattsweekly.com https://www.wattsweekly.com`. Every other page sends `frame-ancestors 'none'`.
  - A view is computed at most once per 60 s in-process. It's cached by plan parameters, with up to 50 entries (LRU), to stay inside the memory budget.

- [ ] **Step 1:** Tests:
  - `host: grid.wattsweekly.com` with `/me` returns 404.
  - `host: grid.vexto.app` with `/` returns 302 to `/me`.
  - Public `/` has the `public, max-age=60` header.
  - `/embed` has the WattsWeekly frame-ancestors.
  - `/calendar.ics` has `content-type: text/calendar; charset=utf-8`.
  - An unknown path returns 404.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Run locally: `npm run build && GRID_DB=/tmp/g.db PORT=3001 npm start`. Open `http://localhost:3001/` in the built-in browser. Check the layout at phone width (375 px) and desktop width, in light and dark modes. Measure RSS with `ps -o rss`, which should be under 70 MB.
- [ ] **Step 6:** README "Go public" section:
  - Add tunnel public hostnames `grid.wattsweekly.com` and `grid.vexto.app` pointing to `http://127.0.0.1:3001`.
  - Add a Cloudflare Cache Rule for `grid.wattsweekly.com` (eligible for cache, respect origin TTL).
  - Add a Cloudflare Access app covering all of `grid.vexto.app`, allowing only Mohammad's email.
  - Check from a private window.
- [ ] **Step 7:** Commit: `feat: web server with public/private host routing`.

### Task 11: WattsWeekly embed (separate repo, separate change)

**Files (in `~/Documents/Repos/WattsWeekly`, on a new branch `feat/grid-card`):**
- Create: `src/components/GridNowCard.tsx`
- Modify: the home page route file (the builder finds it under `src/routes/`, following AGENTS.md), adding the card to the sidebar or below the hero.

- [ ] **Step 1:** Read WattsWeekly `AGENTS.md` and follow its rules.
- [ ] **Step 2:** `GridNowCard` renders `<iframe src="https://grid.wattsweekly.com/embed" title="Canberra grid right now" loading="lazy" width="100%" height="160" style={{border:0}} />`. Below the iframe sits a plain `<a href="https://grid.wattsweekly.com">` fallback link, so readers whose iframe fails to load still get a link.
- [ ] **Step 3:** `npm run lint && npm run build` in WattsWeekly. View it with `npm run dev` in the browser.
- [ ] **Step 4:** Commit on `feat/grid-card`. **Ask Mohammad before pushing or deploying.**
- [ ] **Step 5 (chunk gate):** code-simplifier, web-design-guidelines on all pages, and `/code-review`. Fix real findings and commit. Report to Mohammad.

---

# Chunk 3: Personal and proof

### Task 12: Private `/me` page and charge log

**Files:**
- Create: `src/web/page-me.ts`, `src/me-model.ts`
- Modify: `src/web/routes.ts` (add `/me` and `POST /me/charge`)
- Test: `test/me-model.test.ts`, extend `test/routes.test.ts`

**Interfaces:**
- Consumes: `loadMe`, `buildSlots(…, plan.home=true)`, Task 13 functions
- Produces:
  - `todayCost(db, me, now): { importKwh: number; exportKwh: number; costC: number } | null`. It uses deltas of `consume_total` and `feedin_total` since local midnight, and returns null without SolaX data.
  - `logCharge(db, ts, kwh)`.
  - The page shows:
    - Live solar (SolaX, or "estimated, inverter not connected"), today's cost, and the next 24 h windows for his plan, including the BYD for today's home/away day.
    - An "I charged now" button that POSTs `/me/charge` with `kwh` defaulting to `me.byd.kwhToAdd`.
    - Savings, accuracy and battery cards (Task 13).

- [ ] **Step 1:** Tests:
  - `todayCost` with two `home_5m` rows (consume 100→103, feedin 50→58) gives import 3, export 8, and cost `3*30 − 8*7`.
  - `POST /me/charge` on the public host returns 404.
  - On the private host it returns 303 to `/me` and inserts a row.
  - A POST whose `Origin` isn't `https://grid.vexto.app` (or localhost in dev) returns 403.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: private me page and charge log`.

### Task 13: Proof — accuracy, savings, battery sizing

**Files:**
- Create: `src/proof.ts`
- Test: `test/proof.test.ts`

**Interfaces:**
- Produces:
  - `storeRecommendations(db, me, now)`. It stores tomorrow's best window per appliance for `me.plan` in `recommendations` (day = tomorrow's local date). It's called by the 18:00 email job.
  - `accuracy(db, days=28): { appliance: string; avgGapC: number; avgGapG: number; n: number }[]`. For each stored recommendation, it compares the actual cost and intensity of the recommended window with the best window in hindsight. Hindsight is built from actual `grid_5m` (and actual `home_5m` PV when present) using the same `costC` and the same window search.
  - `chargeSavings(db, me, from, to): { charges: number; savedC: number; savedKgCo2: number; inGoodWindow: number }`. It compares each logged charge (hours = kwh/chargerKw from `ts`) with the same charge starting at 18:00 that day. A charge counts as "good" if its cost was in the lowest third of that day.
  - `batterySizing(db, me, sizesKwh=[5,10,13.5]): { sizeKwh: number; yearlySavingC: number; daysUsed: number } [] | null`. It returns null under 30 days of `home_5m`. For each day, `shifted = min(size*0.9, exportKwh, eveningImportKwh)`, where evening import is import after 16:00 local, worked out from the deltas. Saving = `shifted × (flatC − fitC)`, scaled to 365 days.

- [ ] **Step 1:** Tests:
  - `accuracy` with a recommendation equal to the hindsight best gives gap 0.
  - `chargeSavings` with one charge at 12:00 where solar covers it gives `savedC > 0` and `inGoodWindow: 1`.
  - `batterySizing` with 29 days gives null.
  - With 30 identical days of 10 kWh export and 6 kWh evening import at size 5: `shifted = 4.5`, so the yearly saving is `4.5*(30−7)*365`.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: forecast accuracy, charge savings, battery sizing`.

### Task 14: Evening and weekly emails

**Files:**
- Create: `src/email.ts` (entry), `src/render-email.ts`, `deploy/grid-email.service`, `deploy/grid-email.timer`
- Test: `test/render-email.test.ts`, `test/email.test.ts`

**Interfaces:**
- Produces:
  - `runEmail(now, deps): Promise<string>`:
    - Runs at 18:00 local (timer `OnCalendar=*-*-* 18:00:00`; the Pi's time zone is Australia/Sydney, the same as vexto-pulse's digest).
    - Calls `storeRecommendations`, renders the daily email and sends it once per `emails.key = daily-YYYY-MM-DD`.
    - On Sundays it also sends `weekly-YYYY-MM-DD`.
    - It uses the vexto-pulse Resend call pattern (`RESEND_API_KEY`, `GRID_EMAIL_TO`, `GRID_EMAIL_FROM`, and an `idempotency-key` equal to the email key).
    - Without a key it stores the email but doesn't send it, and logs that.
  - `renderDaily(...)`: subject "Tomorrow: charge the BYD {range}", with each appliance's best and worst window.
  - `renderWeekly(...)`: greenest and cheapest hour, charges in good windows, $ and CO₂ saved, and forecast accuracy.

- [ ] **Step 1:** Tests:
  - `renderDaily` contains every appliance label and escapes HTML.
  - `runEmail` run twice on the same day calls the sender once.
  - On a Sunday it calls it twice the first time.
  - Without `RESEND_API_KEY` it returns a line containing "not emailed".
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: evening and weekly emails`.

### Task 15: Pi LED

**Files:**
- Create: `src/led.ts`, `deploy/grid-led.conf` (a tmpfiles.d entry)
- Modify: `src/collect.ts` (call `setLed` at the end), README

**Interfaces:**
- Produces: `ledState(verdict): { trigger: 'none' | 'timer'; brightness: 0 | 1 }`. Good is `none` with 1, okay is `timer` (blink), poor and unknown are `none` with 0. `setLed(verdict, base='/sys/class/leds/ACT')` writes `trigger` then `brightness`, and does nothing if the path is missing (on the Mac).
- `deploy/grid-led.conf`: `z /sys/class/leds/ACT/trigger 0666 - - -` and `z /sys/class/leds/ACT/brightness 0666 - - -`. It installs to `/etc/tmpfiles.d/`, so the `pi` user can write without root. The collector unit needs `ReadWritePaths=/sys/class/leds/ACT`.

- [ ] **Step 1:** Test `ledState` for all 4 verdicts, and that `setLed` writes to a temp directory base.
- [ ] **Step 2:** Run. It should fail. **Step 3:** Implement. **Step 4:** Run. It should pass.
- [ ] **Step 5:** Commit: `feat: Pi LED shows the verdict`.
- [ ] **Step 6 (final gate):**
  - code-simplifier, web-design-guidelines on `/me` and the emails, `/code-review`, then `/security-review` before going public.
  - Fix findings and commit.
  - Ask Mohammad before pushing, deploying to the Pi, or merging WattsWeekly.
