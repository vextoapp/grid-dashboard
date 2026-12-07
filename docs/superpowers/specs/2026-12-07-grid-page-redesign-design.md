# Grid page redesign: WattsWeekly look, "where your power comes from", records, how we get the data

Date: 2026-12-07. Builds on `2026-12-02-grid-dashboard-design.md`. Applies to the public page `grid.wattsweekly.com/`
(and the same sections on the private `/me` page where they appear).

## Intent and the why

The grid page already tells people *when* to run things. It doesn't show *why*, or where the numbers come from.
Mohammad wants a first-time visitor (any reader of WattsWeekly, no energy knowledge) to land on the page and think
"oh wow, I get it": where NSW's electricity is coming from right now, why midday is cheap and green and 7pm isn't,
and that the advice rests on real, public data. The page should also feel like part of WattsWeekly, and it doubles
as a portfolio case study.

**The test for every element:** someone who has never heard of a megawatt understands it in a few seconds, without
reading a legend.

## Goals

1. The page looks and feels like WattsWeekly: same colours, fonts, header and footer.
2. A "Where your power comes from" card with two views: **How it flows** (default) and **Where it's made** (a map).
3. Four new live stories inside that card: imports and exports with neighbouring states, big batteries charging or
   discharging, solar and wind being switched off (curtailment), and temperature as the reason demand is high or low.
4. A "This year on the grid" strip of four records from the Pi's history.
5. A detailed, interactive "How we get this data" section: the five-step journey from the grid to this page.

## Non-goals

- Removing anything. Every existing section stays (verdict, 24-hour strip, when to run what, plan picker, 24-hour
  charts, heating card, patterns link). The one exception: the existing "Where NSW's power is coming from now" bar
  chart is replaced by the new card, which shows the same information and more.
- Other regions (VIC, QLD, SA, TAS). NSW only, as now.
- Changes to the WattsWeekly site itself beyond what's needed (the embed card stays as is).
- Per-household data on the public page.

## Anti-goals (a failure even if it works)

- Jargon a reader has to decode: "MW", "curtailment", "interconnector", "dispatch", "RRP" never appear without plain
  words first. Write "switched off", "bought from Queensland", "big batteries".
- A pretty picture that needs a legend to read. Labels sit on the thing they label.
- Breaking the Pi's budgets: web server memory, collector under 100 MB, Open Electricity at or under 350 calls a day.
- A page that's slow or broken on a phone, or unreadable to a screen reader.
- Any runtime dependency or client framework (the existing rule: built-ins only; the page stays server-rendered).

## Constraints (from the project CLAUDE.md, unchanged)

- No runtime dependencies; `node:https`, not `fetch()`; erasable-only TypeScript compiled to `dist/`.
- Web server under 70 MB target (currently 74–82 MB; must not grow meaningfully), collector under 100 MB.
- Open Electricity free tier: keep at or under 350 calls a day. Today: grid every 10 minutes is 2 calls (288/day),
  rooftop hourly (24/day) = 312/day.
- Timestamps in epoch ms UTC; market time NEM (UTC+10); display Australia/Sydney.
- Public host never serves private paths. Attribution on every public surface:
  `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.

## Approaches considered (for the "where it comes from" picture)

| | Approach | Trade-off |
|---|---|---|
| A | Map first: NSW map, each power station a dot sized by live output, import arrows | Most striking and explorable, but can't show rooftop solar (no location), batteries' role or wasted solar well; slowest to "get" |
| B | Flow first: a left-to-right flow (sources → NSW → homes, batteries, exports), band thickness = power | Fastest to understand, shows every story including rooftop and wasted solar; less "wow" than a map |
| **C (chosen)** | **One card, two views: "How it flows" default, "Where it's made" one tap away** | Gets B's clarity and A's exploration; more to build |

Mohammad picked C after seeing mockups (`.superpowers/brainstorm/…/picture-b.html`, `full-page.html`).

## The page, top to bottom

Order agreed in the full-page mockup. "Existing" means restyled only.

1. **WattsWeekly header** (new): the WattsWeekly wordmark (Playfair "Watts" + amber italic "Weekly") linking to
   `https://wattsweekly.com`, nav links Home, Blog, Guides, Podcast to wattsweekly.com, and **Grid** marked current.
   Links are plain `<a>`; no JS menu. On phones the nav collapses to the wordmark plus "Grid" (other links in the
   footer).
2. **Verdict, live line, 24-hour strip** (existing).
3. **When to run what + plan picker** (existing).
4. **Where your power comes from** (new, replaces the old mix bars):
   - One plain-English summary sentence generated from live data, e.g. "Right now solar (big farms and rooftops)
     makes 52% of NSW's power and coal 40%. NSW is buying 620 MW from Queensland, and 400 MW of solar is being
     switched off because there's more than the grid needs." Only clauses that are true and notable appear (no
     imports clause when flows are small; no switched-off clause when it's zero).
   - The card, with a two-button switch: **How it flows** (default) | **Where it's made**.
   - Chips under the picture: temperature ("31° in Sydney, demand above normal"), batteries ("Big batteries
     charging 210 MW"), one chip per neighbour flow.
   - Power figures are shown in MW **and** a plain equivalent the first time on the page: "620 MW, enough for about
     X homes" (builder picks a defensible average-home figure and cites it in the "how we get this data" section).
5. **The next 24 hours in detail** (existing).
6. **Heating: what an hour costs** (existing).
7. **This year on the grid** (new): four tiles, each a big number and one line:
   - Greenest moment of the past 12 months (highest renewable share, with date and time).
   - This month versus the same month last year (renewable share, percentage points). Hidden until 13 months of data
     exist; until then show "Greenest day this month" instead.
   - Hours with negative wholesale prices in the past 12 months.
   - Greenest hour on a typical day (from the existing patterns engine).
   - Link: "See the full patterns over the year" → `/patterns`.
8. **How we get this data** (new), see below.
9. **WattsWeekly-style footer** (navy): attribution line, "Forecasts are estimates", "Part of Watts Weekly, an
   independent solar publication", link to wattsweekly.com, link to the public GitHub repo.

## "How it flows" view

A left-to-right flow drawn as server-rendered SVG (same approach as the existing charts):

- **Left (sources), largest at top:** coal, rooftop solar, big solar, wind, hydro, gas, bioenergy, "from
  Queensland", "from Victoria", "big batteries (discharging)". Sources under about 1% merge into "Other".
- **Middle:** a single "NSW" bar.
- **Right (where it goes):** "Homes and businesses", "Into big batteries" (when charging), "To Queensland" / "To
  Victoria" (when exporting).
- **Switched-off solar and wind:** a dashed, faded band leaving the solar/wind source that ends before NSW, labelled
  "switched off: 400 MW".
- Labels sit next to each band with the plain name and the figure. Colours per fuel are consistent everywhere on the
  page (the flow, the map and the chips). The 24-hour charts are restyled only; they don't gain a fuel split.
- Hover (desktop) or tap (phone) a band to highlight it; the same text is also in the summary sentence and in an
  accessible table, so nothing depends on hovering.

## "Where it's made" view (map)

- A simplified outline of NSW + ACT (and a faint edge of QLD/VIC for the arrows), as an inline SVG path with a
  committed, simplified outline (a few hundred points at most). The builder picks a public-domain or CC-BY boundary
  source and records it in the attribution.
- Every operating NSW power station from Open Electricity's facilities list is a circle at its real location, sized
  by area to its output right now, coloured by fuel. Stations at zero output show as a small hollow ring.
- Arrows at the Queensland and Victoria borders, thickness by flow, labelled "+620 MW from Queensland".
- Rooftop solar: a soft shaded overlay over the populated east coast with a label ("rooftop solar on ~1 million
  homes: 3,100 MW"), since it has no single location.
- Tap or hover a station → small panel: name, fuel, output now, capacity, "running at 74% of its maximum".
- Labels on the five biggest stations by output; the rest by tap only.
- On phones the map fills the card width; station circles have a minimum tap target via an invisible larger hit
  circle.

## "How we get this data" section

The most elaborate part of the page. A horizontal five-step journey (vertical on phones). Each step is a
`<details>`-style disclosure so it works without JS; one step is open by default (step 2).

1. **The grid.** What AEMO is (the market operator), that every power station reports its output every 5 minutes,
   and that NSW trades power with Queensland and Victoria through interconnectors (explained in plain words).
2. **Open data.** Three source cards: Open Electricity (what it provides, how often, licence), AEMO's own forecasts
   and live dispatch files (what, how often), Open-Meteo (sunshine and temperature, how often). Each card shows a
   live "fetched N minutes ago" dot from the collector's `meta` run times.
3. **A Raspberry Pi.** A small computer in a Canberra home collects everything every 5 minutes and keeps a year of
   history. Live "online" dot (the page itself being served is the proof; show the last successful collection time).
4. **The maths.** In plain words: how renewable share is worked out, how emissions per kWh are estimated, how the
   cost for your plan is calculated, and how the next 24 hours are forecast (AEMO forecast first, typical pattern
   after that, shown faded).
5. **This page.** Also feeds the calendar feed, the WattsWeekly card and the evening email; updated every 5 minutes;
   open source (link to GitHub).

Under the steps, a short **"What this can't tell you"** list: forecasts are estimates; data runs about 5–10 minutes
behind; household numbers on this page use typical rates unless you enter yours; the map shows big stations, not
rooftops.

## New data and where it comes from

| What | Source | How often | Budget impact |
|---|---|---|---|
| Switched-off solar and wind (`curtailment_solar_utility`, `curtailment_wind`) | Open Electricity market endpoint, added as metrics to the existing price/demand call | 10 min | None if extra metrics on one call cost one call; **builder must confirm** the credit cost first. If it costs more, use the fallback: derive switched-off solar and wind from AEMO's 5-minute dispatch data (available vs dispatched output of semi-scheduled solar and wind units), which costs no credits. Step 2 then credits AEMO for this figure |
| Big batteries (net) | Already in the mix as `battery` (charging negative) | 10 min | None |
| Flows with every neighbouring state (per neighbour) | AEMO NEMWeb `DispatchIS` reports, `INTERCONNECTORRES` rows for **every interconnector with NSW1 at either end** (today NSW1-QLD1, N-Q-MNSP1, VIC1-NSW1, and the NSW–SA link once AEMO reports it). Group by neighbouring state. Sign convention: positive is flow from the first-named region | 5 min | No Open Electricity credits |
| Live output per power station | AEMO NEMWeb `Dispatch_SCADA` reports (`UNIT_SCADA.SCADAVALUE` per DUID) | 5 min | No credits; small file |
| Station names, locations, fuel, capacity, DUIDs | Open Electricity `/facilities/?network_region=NSW1&status_id=operating` | Once a day | +1 call/day |
| Temperature, Sydney and Canberra | Open-Meteo, `temperature_2m` added to the existing hourly call (plus a second location for Sydney) | Hourly | None |
| Records | Computed from `grid_5m` history already on the Pi | On request, cached | None |

Total Open Electricity: about 313 calls a day, under the 350 limit.

## Data and storage decisions

- New tables (or columns) for: per-neighbour flows (5 min), curtailment (with the grid rows), unit output (latest
  snapshot only, not history, to keep the database small), facilities (refreshed daily), temperature (hourly with
  weather).
- Unit output: keep only the latest snapshot plus enough to show "running at X%". No per-unit history.
- Records are computed by SQL over `grid_5m` and cached in memory for an hour (the web server's memory budget
  matters more than freshness here).
- Map outline and DUID-to-facility mapping are committed data files in the repo (small). The outline is static.

## Behaviour when data is missing

- Any one source failing never breaks the page: the card hides the piece it can't show and the summary sentence
  drops that clause. Flows missing → no arrows, no "from Queensland" band. Unit output missing → map shows stations
  as hollow rings with "live output unavailable".
- Data older than 30 minutes shows "as of 2:05 pm" next to the card title.

## Look and feel

- WattsWeekly tokens: deep navy `#0A1628`, solar amber `#F5A623`, white background, warm off-white paper for
  panels, WattsWeekly's dark mode (navy background). Playfair Display for headings, Inter for text (fonts already
  bundled). Builder copies the exact light/dark values from WattsWeekly's `src/styles.css`.
- Fuel colours: one fixed, accessible set used everywhere (coal dark grey, gas burnt orange, hydro blue, wind teal,
  big solar amber, rooftop solar pale amber, batteries violet, imports navy).
- Sentence case everywhere (WattsWeekly convention).
- Interactions use small progressive-enhancement JS (switch between views, hover/tap highlights, map station panel).
  With JS off: both views render one under the other, and every number is still readable.

## Accessibility

- Each picture has a text equivalent: the summary sentence plus a visually-hidden table of sources and flows.
- Switch is a real two-button control with `aria-pressed`; map stations are focusable buttons with names.
- Colour is never the only signal (labels on bands, legend words on chips).
- Works at 320 px wide; respects reduced motion (no animated flows when `prefers-reduced-motion`).

## Success criteria

- A person with no energy background, shown the page for ten seconds, can say what's making most of NSW's power right
  now and why midday is the cheap time. (Mohammad checks this with a friend or family member.)
- All existing sections still present and working; existing tests pass.
- Collector stays under 100 MB peak; web server doesn't grow by more than ~5 MB; Open Electricity calls at or under
  350/day.
- Lighthouse accessibility score 100 on the public page; no horizontal scroll at 320 px.

## Public repo: licence and presentation

The repo `vextoapp/grid-dashboard` is public and doubles as a portfolio piece. It should read like a well-kept modern
open-source project.

- **Licence:** MIT for the code, copyright Mohammad Syed / Vexto Apps (builder confirms the exact holder string
  matches WattsWeekly's footer "Made by Vexto Apps"). The README states plainly that the *data* is not covered by
  MIT: Open Electricity data is CC BY-NC 4.0 (non-commercial), AEMO and Open-Meteo have their own terms.
- **README, rewritten top to bottom**, in this order:
  1. Title, one-line pitch, a small row of badges (licence, Node version, tests, "no runtime dependencies").
  2. A hero screenshot of the live page (light and dark), plus a link to grid.wattsweekly.com.
  3. "Why this exists": two short paragraphs in plain English.
  4. "What it does": the features as a short list with small screenshots or a GIF of the flow/map switch.
  5. "How it works": a diagram (Mermaid, rendered by GitHub) of the same five-step journey as the page, then the
     data sources table.
  6. "Run it yourself": quick start in a handful of commands; then a collapsible "Deploy on a Raspberry Pi" section
     holding today's detailed setup, Cloudflare and email steps (nothing lost, just tucked away).
  7. "Project rules": the memory and API budgets and why (good case-study material).
  8. Credits and data licences, then the licence.
- **Supporting files:** `LICENSE`, `CONTRIBUTING.md` (short: how to run tests, the no-dependency rule),
  `.github/ISSUE_TEMPLATE/` (bug, idea), a pull-request template, `SECURITY.md` (how to report a problem
  privately), GitHub repo description, topics and website URL set to grid.wattsweekly.com.
- **Screenshots** live in `docs/images/`, taken from the real page after the redesign ships.
- **CI:** a GitHub Actions workflow running `npm run build` and `npm test` on pushes and pull requests, so the tests
  badge is real.
- No personal data anywhere: same scrub rules as before (no retailer, rates, car model, schedules).
- The page footer and step 5 say "open source (MIT)" and link to the repo.

## Decided by Mohammad

- Approach C (flow default, map one tap away), the full-page order in the mockup, all of ideas 1, 2, 3, 5, 6 and the map now.
- Code licence MIT; repo polished as above (2026-12-07).

## Calls made while writing this up (check these)

- The 24-hour charts are restyled only, no fuel split (the reviewer spotted loose wording).
- Flows show **every** neighbour AEMO reports for NSW, including South Australia once the new link is live, so the
  picture always adds up. Map arrows and step 1 text follow whatever neighbours exist.
- If extra Open Electricity metrics cost extra credits, switched-off solar and wind come from AEMO's own 5-minute
  data instead.
- Dark mode follows the device setting (the grid page can't read WattsWeekly's saved toggle).
- Header nav: Home, Blog, Guides, Podcast, About, plus Subscribe as a link to wattsweekly.com's subscribe page;
  no search.
- Rooftop solar is split out of the combined "solar" figure using the rooftop data already collected.
- Records over the past year use the 30-minute history where 5-minute data doesn't exist.

## Left to the builder

- Exact SVG geometry and layout of the flow and map, the NSW outline source, the average-home figure, and how the
  facilities list is matched to AEMO DUIDs (Open Electricity unit codes are DUIDs; confirm).
- Whether the private `/me` page gets the same new sections (default: yes, below the personal sections).
- Copy for every label, under the anti-goal above.
