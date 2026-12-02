# Grid Dashboard: design

2 Dec 2026 · Status: draft for approval

## Intent

A dashboard on Mohammad's Raspberry Pi that answers, for each big appliance: **run it now, wait until X, or avoid Y**. It serves him first (BYD charging, dishwasher, washing, ducted reverse cycle), works for anyone in NSW/ACT, and is embedded in WattsWeekly. It's also a portfolio case study: someone in solar and renewables turning market data into a daily decision, and measuring whether the advice was right.

## The key insight that shapes everything

Mohammad's plan is a **flat rate with solar**: the same price per kWh at all hours, a daily supply charge, and a solar feed-in tariff of a few cents per kWh. So the wholesale price never changes his bill. What does:

- **His own solar.** Every kWh he uses from his panels instead of exporting saves the gap between the retail rate and the feed-in tariff (around 25c). Midday solar is his cheapest power by far.
- **Grid greenness** for anything that has to run when the sun is down.

Readers differ by plan, so advice is always computed **for a plan type**, never from the wholesale price alone.

## Goals

1. Per-appliance advice for the next 24 hours, for five plan types: flat + solar (Mohammad's), flat without solar, time-of-use, wholesale-linked (e.g. Amber), and "greenest only".
2. Live grid view for NSW1 (which includes the ACT): price, renewable share, emissions intensity, generation mix, 24-hour chart.
3. Mohammad's private view: his real solar (SolaX), his costs, CO₂ and dollars saved, a heating cost comparison.
4. Evening email (Resend): tomorrow's best windows per appliance. Weekly summary on Sundays.
5. Proof: forecast accuracy (was yesterday's advice right?), patterns ("greenest hour in Canberra"), and a battery sizing insight from his own data.
6. Public on `grid.wattsweekly.com`, embedded in WattsWeekly, cheap to serve.

## Non-goals

- Controlling anything: no inverter, battery, car or appliance control.
- Reader accounts, logins, saved profiles. Plan choice lives in the URL and the browser's localStorage.
- Push notifications other than Mohammad's email. Readers get a calendar feed instead.
- Home battery modelling beyond the sizing insight (no battery yet).
- Commercial use. Open Electricity data is CC BY-NC 4.0, and WattsWeekly is non-commercial. Revisit if that changes.

## Anti-goals (failure even if it "works")

- Advice that's wrong for the reader's bill, e.g. "cheapest now" from wholesale price shown to a flat-rate customer.
- A traffic spike that takes down the Pi, or pushes Vexto Pulse off it.
- Any personal data in the repo or on public pages: address, NMI, account number or bills.
- Overclaiming: e.g. calling Canberra "100% renewable" without explaining that the figure is contract-based and the physical mix is NSW's.

## Approaches

**Hosting**

| Option | Trade-off |
|---|---|
| **A. Pi + existing Cloudflare Tunnel + Cloudflare edge cache (picked)** | Reuses Vexto Pulse's setup. Edge caching (about 60 s) absorbs spikes. One machine to run. |
| B. Pi publishes static files to Cloudflare Pages every 5 min | The Pi is never hit at all, but there's a second deploy pipeline and no server-side ICS or plan parameters. |
| C. Railway | Costs money, and it splits the project from the Pi. |

**Data**

| Option | Trade-off |
|---|---|
| **1. Open Electricity for actuals + AEMO NEMWeb for forecasts (picked)** | Clean actuals with fuel mix and emissions already mapped. AEMO is the only source of forecasts. |
| 2. AEMO only | No API key, but we'd have to map every generator to a fuel and parse many zipped CSVs. Much more code. |
| 3. Open Electricity only | No 24-hour forecast, so no "best window" feature. |

Mohammad picked A and 1 by handing over the how. These are Claude's calls, made with reasons given in the conversation.

## Constraints (inherited from Vexto Pulse, same Pi 3B+ with 1 GB)

- Node 26 LTS, TypeScript (erasable-only), built-in `node:sqlite`, `node:https` (no `fetch()`), `node:test`. No runtime dependencies. Production runs compiled `dist/`.
- Memory: Vexto Pulse web (about 70 MB) + cloudflared (about 40 MB) already run. The grid web server should stay under about 70 MB RSS. Collectors are short-lived processes on systemd timers.
- Timestamps are epoch milliseconds. Market data uses NEM time (UTC+10, no daylight saving). Everything is **shown** in Australia/Sydney (Canberra) time, with daylight saving.
- Secrets and personal settings live in `/etc/grid-dashboard/env` and `/etc/grid-dashboard/me.json` (root-owned, mode 600). Never in git.
- Every public surface carries attribution: "Data: Open Electricity (CC BY-NC 4.0), AEMO".
- Respect rate limits: one request per source per 5 minutes, cache everything, back off on 429 errors.

## Data sources

| Source | What | Cadence |
|---|---|---|
| Open Electricity API (free key) | NSW1 price, demand, generation by fuel, emissions intensity | Every 5 min. One-off backfill of about 12 months for patterns |
| AEMO NEMWeb pre-dispatch (public zipped CSVs) | Half-hourly forecast to the end of the next trading day: regional price, demand, semi-scheduled solar and wind availability | Every 30 min |
| AEMO rooftop PV forecast | Rooftop solar forecast for NSW1 | Every 30 min |
| Open-Meteo (free, non-commercial) | Solar radiation forecast for Canberra, used for home-solar estimates (his, before SolaX is connected, and a generic one for readers) | Hourly |
| SolaX Cloud API (token, once the inverter is back on Wi-Fi) | Mohammad's live PV output, feed-in, house load | Every 5 min (that's the dongle's upload rate) |

The forecast renewable share is (forecast solar + wind + rooftop PV) ÷ forecast demand. It's an estimate, and it's labelled as one. The builder must confirm the exact AEMO file and field names (e.g. `PREDISPATCHREGIONSUM` semi-scheduled fields) before relying on them.

## How advice is computed

For each 30-minute slot in the next 24 hours and each plan type, compute **cost (c/kWh)** and **emissions intensity (g/kWh)** of the marginal kWh:

- **Flat + solar (Mohammad):** if forecast home solar surplus ≥ the appliance's draw, the cost is the feed-in tariff forgone (7c, or 5c once past the daily cap). Otherwise it's a blend weighted toward the 31.5c grid rate for the shortfall. Emissions count only the grid portion.
- **Flat, no solar:** cost is flat, so advice ranks by greenness only.
- **Time-of-use:** cost from configured peak, shoulder and off-peak windows (defaults: Evoenergy residential TOU for the ACT, Ausgrid for NSW; the builder confirms current windows).
- **Wholesale-linked:** cost follows the forecast spot price plus a fixed network adder.
- **Greenest only:** emissions only.

Each **appliance** has: power draw (kW), run length, an earliest start, a latest finish, and whether it can be split into pieces. The engine finds the cheapest contiguous window, using greenness to break ties, and the worst window to avoid. The verdict for "now" is good / okay / poor, measured against the 24-hour range (the builder picks thresholds and documents them).

Default appliances (power and run length are editable in `me.json`; readers see defaults):

| Appliance | Default | Notes |
|---|---|---|
| EV (plug-in hybrid) | Charger kW and kWh to add from `me.json` | Per weekday: home or away. Home → solar window. Away → greenest overnight window |
| Dishwasher | 1.8 kW × 2 h | Answer is phrased as "set the delay start to …" |
| Washing machine | 2 kW × 2 h | Same |
| Ducted reverse cycle, summer | About 4 kW | "Pre-cool on solar from about 1 to 4pm, ease off 5 to 8pm" |
| Ducted reverse cycle, winter | About 4 kW | "Pre-heat on solar in the afternoon" |
| Oil heater | 2 kW | Shown mainly in the heating cost card |

**Heating cost card** (private and public): dollars per hour of heat from the reverse cycle (COP about 3.5) versus an oil heater (COP 1.0), at the chosen plan's rate. Plain fact for readers: old and new oil heaters use the same energy for the same heat.

## Pages and outputs

| Path | Who | What |
|---|---|---|
| `/` | Public | Verdict now, best window per appliance, plan-type picker (URL parameter + localStorage), 24-hour chart of price, renewable share and emissions, mix right now, attribution |
| `/patterns` | Public | Greenest and cheapest hour by weekday, seasonal changes, the honest note on "is Canberra 100% renewable?" |
| `/embed` | Public | A small card for WattsWeekly: verdict + next best window. Served as an iframe-able page |
| `/calendar.ics?plan=…&appliance=…` | Public | Daily best-window events for a plan and appliance, refreshed each evening |
| `/api/now.json` | Public | Current state + next 24 h of advice. Cached, with attribution in the payload |
| `/me` | Private: only on `grid.vexto.app` | His solar live (SolaX) or estimated, today's cost, CO₂ and $ saved per BYD charge versus a 6pm charge, an "I charged now" button, forecast accuracy, battery sizing insight |

All public responses send `Cache-Control: public, max-age=60`, plus a Cloudflare cache rule so HTML is cached at the edge. **Two hostnames, one server** (both are in the same Cloudflare account and use the same tunnel):

- `grid.wattsweekly.com` is **public**. It serves only the public paths above. `/me` returns 404 there.
- `grid.vexto.app` is **private**. The whole host sits behind Cloudflare Access (email one-time code, only Mohammad's address). `/` there redirects to `/me`.

The server routes by `Host` header. Private responses are `Cache-Control: private, no-store` and are never edge-cached.

**Design:** server-rendered HTML with inline SVG charts and no client framework, matching WattsWeekly's look (Inter, Playfair Display) closely enough that the embed feels native. The frontend-design skill guides the visual pass.

## Email (Resend, the same pattern as Vexto Pulse)

- **Daily at 18:00 (Canberra time):** tomorrow's best and worst windows per appliance for his plan, including the BYD for the right home/away day.
- **Sunday 18:00:** weekly summary: greenest and cheapest hours, how many BYD charges fell in a good window (from the "I charged" log), $ and CO₂ saved, and forecast accuracy.

## Proof (case-study metrics)

- **Forecast accuracy:** at 18:00 each day, store the recommended window per appliance. The next day, compare the recommended window's actual cost and emissions with the best window in hindsight. Report the average gap.
- **Savings:** for each logged BYD charge, compare its actual cost and CO₂ with charging at 18:00 that day.
- **Battery sizing:** after 30 or more days of SolaX data, estimate how much evening grid import a 5, 10 or 13 kWh battery would have covered from exported solar, and the yearly saving at his rates.

## Pi LED

Use the Pi 3B+'s onboard green ACT LED (`/sys/class/leds/ACT`), so no hardware is needed. Steady on means good time now (for his plan), slow blink means okay, off means poor. This needs root, so it's set by the 5-minute collector unit.

## Build order: three chunks, each finished and usable

1. **Data engine:** repo, collectors (Open Electricity, AEMO pre-dispatch and rooftop PV, Open-Meteo, SolaX stub that switches on when a token is present), SQLite schema, 12-month backfill, advice engine with tests, systemd units, `deploy.sh`.
2. **Everything you see:** `/`, `/patterns`, `/embed`, `/calendar.ics`, `/api/now.json`, plan picker, heating card, caching, both hostnames, and the WattsWeekly embed (a separate change in the WattsWeekly repo).
3. **Personal and proof:** `/me`, daily and weekly emails, charge log, savings, forecast accuracy, battery sizing, LED.

After each chunk: code-simplifier, web-design-guidelines (UI chunks), `/code-review`. Before going public: `/security-review`. Deploys to the Pi and the WattsWeekly change need Mohammad's go-ahead.

## Decided by Mohammad

- Audience: him first, then the public and WattsWeekly readers.
- Appliances: BYD (top priority), dishwasher, washing machine, aircon and heating.
- Both domains. Email via Resend. WattsWeekly is non-commercial.
- Build everything in a few chunks, without many review stops.
- He'll reconnect the SolaX inverter to Wi-Fi and provide an API token.

## Calls made after the builder check (Claude's, correctable)

- **WattsWeekly** is TanStack Start (React 19, SSR) on Cloudflare Pages, with Tailwind v4 + shadcn/ui and Inter + Playfair Display, at `~/Documents/Repos/WattsWeekly`. The embed is an `<iframe>` of `/embed` placed in one WattsWeekly page or component. That avoids CORS, and the blog keeps working if the Pi is down (the iframe just shows a fallback link).
- **Reader defaults:**
  - Flat + solar assumes a 6.6 kW system, 5c feed-in and a typical ACT flat rate.
  - Time-of-use gets a distributor picker (Evoenergy, Ausgrid, Endeavour, Essential), each with typical retail TOU rates and windows.
  - Wholesale-linked uses a per-distributor network adder.

  All values sit in one checked-in defaults file with a source and date for each. Readers can override rates in the URL. The builder fills in the current figures.
- **Horizon:** pre-dispatch only runs to the end of the next trading day (04:00), so before about 13:00 it covers less than 24 h. Beyond it, slots are filled from the average of the same weekday and half-hour over the last 4 weeks. Those slots are shown as "typical, not forecast", and the best window is labelled when it falls in them.
- **BYD energy per charge:** set in `me.json` as "kWh to add". The run length is that figure ÷ charger kW. If solar can't cover the whole run, the engine uses the blended cost rule above.

## Answers from Mohammad after the builder check

- Same Cloudflare account for both domains.
- The EV charges from a normal 10 A power point (about 2.3 kW). Default "kWh to add" is 8, about 3.5 h at 2.3 kW, which fits inside the midday solar window.
- Solar system size is unknown for now. Use 6.6 kW as a placeholder in `me.json`. Replace it from the SolaX app or the panel and inverter labels (Mohammad will send photos). The inverter reconnect to Wi-Fi is a separate help task and doesn't block the build.
- Private on `grid.vexto.app`, public on `grid.wattsweekly.com` (see Pages and outputs).

## Left to the builder

- Exact AEMO file names and fields, and the thresholds for the verdict.
- SQLite schema, module layout, the chart rendering approach.
- Default TOU windows (confirm current Evoenergy and Ausgrid tariffs).
- Rate-limit handling and backfill pacing.
