# Grid Dashboard

[![MIT licence](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Node 24.6+](https://img.shields.io/badge/node-%E2%89%A5%2024.6-339933?logo=node.js&logoColor=white)](package.json)
[![CI](https://github.com/vextoapp/grid-dashboard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vextoapp/grid-dashboard/actions/workflows/ci.yml)
![Zero runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen)

**When is the NSW/ACT electricity grid cheapest and greenest for charging the car, running the dishwasher or the aircon?**
A live page, a calendar feed and an evening email, all running from one Raspberry Pi.

**Live site: [grid.wattsweekly.com](https://grid.wattsweekly.com)**

<p align="center">
  <img src="docs/images/grid-light.png" alt="The Grid Dashboard page in light mode" width="49%">
  <img src="docs/images/grid-dark.png" alt="The Grid Dashboard page in dark mode" width="49%">
</p>

## Why this exists

Power in New South Wales is not the same price, or the same colour, all day. At midday the sun floods the grid and
prices drop, often with most of the power coming from solar. At 7 pm the sun is gone and gas and coal fill the gap.
Moving a dishwasher cycle or a car charge by a few hours can cut the cost and the emissions a lot, but nobody wants
to read a market dashboard to find out when.

This project does that reading. It collects the public market data, works out the best window for each appliance over
the next 24 hours, and explains where the power is coming from in words anyone can follow. It started as a tool for
one household and is now a public page. It also serves as a case study in building something useful on very little
hardware: no frameworks, no runtime dependencies, one 1 GB Raspberry Pi.

## What it does

- **Best time to run things.** The cheapest, greenest window in the next 24 hours for the car, dishwasher, washing
  machine and aircon, for the electricity plan you pick.
- **Where your power comes from.** Two views you can switch between: how it flows (generation, imports, exports,
  batteries, demand) and where it is made (a map of NSW power stations sized by live output).
- **Why it is what it is.** Switched-off solar and wind, temperature in Sydney and Canberra, and trade with
  Queensland, Victoria and South Australia, in plain words.
- **This year on the grid.** Records from a year of history.
- **Patterns.** A weekday-by-hour heatmap of the grid's emissions, with the greenest and cheapest hours.
- **Take it with you.** A calendar feed (`/calendar.ics`) of the best times, an embeddable card, a JSON endpoint
  (`/api/now.json`), and an optional evening email.
- **How we get this data.** An interactive five-step explanation, from the grid to the page.

<p align="center">
  <img src="docs/images/grid-flow.png" alt="How it flows: coal, solar, wind, hydro, batteries and imports flowing into NSW homes and businesses, with switched-off solar and wind shown dashed" width="49%">
  <img src="docs/images/grid-map.png" alt="Where it's made: a map of NSW with its power stations sized by output, arrows for power bought from Queensland and Victoria, and rooftop solar around Sydney" width="49%">
</p>
<p align="center">
  <img src="docs/images/grid-phone.png" alt="The page on a phone" width="30%">
</p>

## How it works

A collector runs every 5 minutes. Each source has its own schedule and its own error handling, so one failing source
never blocks the others. Everything lands in a single SQLite file, and the web server reads from it.

```mermaid
flowchart LR
  G["1. The grid<br/>AEMO and power stations"] --> D["2. Open data<br/>Open Electricity, AEMO, Open-Meteo"]
  D --> P["3. Raspberry Pi<br/>collector writes SQLite"]
  P --> M["4. The maths<br/>renewable share, emissions, cost, forecast"]
  M --> W["5. The page<br/>site, calendar feed, embed, email"]
```

| Part | File | Runs |
|---|---|---|
| Collector | `src/collect.ts` | every 5 min (`grid-collect.timer`); each source on its own schedule |
| History backfill | `src/backfill.ts` | by hand, twice, after setup |
| Advice engine | `src/engine/` | pure functions used by the pages and emails |
| Database | `data/grid.db` | SQLite via the built-in `node:sqlite` |

Data sources and how often each is fetched:

| Source | What | Every | Licence |
|---|---|---|---|
| [Open Electricity](https://openelectricity.org.au) | NSW1 generation by fuel (including rooftop solar), price, demand and emissions | 10 min (2 calls) | CC BY-NC 4.0 |
| Open Electricity | Rooftop solar forecast | 60 min (1 call) | CC BY-NC 4.0 |
| Open Electricity | List of NSW power stations (needs a free API key) | daily (1 call) | CC BY-NC 4.0 |
| [AEMO NEMWeb](https://www.aemo.com.au/energy-systems/data-dashboards/nem-data-dashboard) pre-dispatch | Price, demand, solar and wind forecast, to 04:00 the day after tomorrow | 30 min | AEMO terms |
| AEMO NEMWeb 5-minute dispatch | Power flows with Queensland, Victoria and South Australia, each station's output, switched-off solar and wind | 5 min (two small zips) | AEMO terms |
| [Open-Meteo](https://open-meteo.com) | Sunshine forecast, and Sydney and Canberra temperature | 60 min | Open-Meteo terms |
| SolaX Cloud | Live output of your own solar inverter (optional, only when a token is set) | 5 min | your own data |
| [Natural Earth](https://www.naturalearthdata.com) | NSW outline for the map, simplified once by `scripts/make-outline.mjs` | never at runtime | public domain |

Open Electricity's free tier allows 500 credits a day; the collector uses about 313. A 429 reply just skips that
source until its next slot.

**How advice is worked out.** The next 24 hours become 48 half-hour slots. Where AEMO has a forecast, a slot gets its
forecast price and renewable share ((solar + wind + rooftop + typical hydro) ÷ (demand + rooftop)), and emissions are
estimated as k × (1 − renewable share), with k fitted on the last four weeks. Beyond the forecast, a slot uses the
typical value for that weekday and half-hour over the last four weeks, and is labelled "typical". Each plan type
prices a slot differently: flat + solar (solar-covered kWh cost the feed-in you give up), flat (greenness only),
time-of-use, wholesale-linked, or greenest only. The best window is the cheapest run of slots that fits the
appliance's hours and allowed times, with greenness breaking ties.

## Run it yourself

You need Node 24.6 or newer. There is nothing to install beyond TypeScript and the Node type definitions for the build.

```bash
git clone https://github.com/vextoapp/grid-dashboard.git
cd grid-dashboard
npm ci
npm run build
npm test
OE_KEY=your-free-key npm run backfill   # loads about a year of history (run it twice)
OE_KEY=your-free-key npm run collect    # one collector run into data/grid.db
npm start                               # web server on 127.0.0.1:3001
```

Get a free Open Electricity key at [platform.openelectricity.org.au](https://platform.openelectricity.org.au). Then
open `http://public.localhost:3001` to see the public site. Any other local address shows the private view.

<details>
<summary>Deploy on a Raspberry Pi</summary>

### Raspberry Pi setup

Any Raspberry Pi 3B+ (1 GB) running Raspberry Pi OS with the `pi` user, systemd and a recent Node (the live site runs Node 26).

**1. Clone and build** into `/home/pi/grid-dashboard`:

```bash
cd ~
git clone https://github.com/vextoapp/grid-dashboard.git grid-dashboard
cd grid-dashboard
npm ci
npm run build
```

**2. Get an Open Electricity API key.** Register at platform.openelectricity.org.au (free Community plan) and copy
the key.

**3. Secrets and settings.** Both files are root-owned with mode 600 and never go in git:

```bash
sudo mkdir -p /etc/grid-dashboard
sudo install -m 600 /dev/null /etc/grid-dashboard/env
sudo nano /etc/grid-dashboard/env
```

```text
OE_KEY=...
# Optional, once the inverter is back on Wi-Fi (SolaX Cloud → Service → API):
SOLAX_BASE=https://global.solaxcloud.com
SOLAX_TOKEN=...
SOLAX_SN=...        # the Wi-Fi dongle's registration number
```

```bash
sudo install -m 600 me.example.json /etc/grid-dashboard/me.json
sudo chown pi /etc/grid-dashboard/me.json
sudo nano /etc/grid-dashboard/me.json
```

`me.json` holds your plan (`flatC` and `fitC` in c/kWh incl. GST, `solarKw` system size, `baseLoadKw` house load),
the BYD (`kwhToAdd` per charge, `chargerKw` 2.3 for a 10 A power point, `away` weekdays as numbers 0=Sun…6=Sat when
the car is out during the day) and optional per-appliance overrides, e.g. `"dishwasher": { "kw": 1.5 }`.

**4. Install the services:**

```bash
sudo cp deploy/*.service deploy/*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now grid-collect.timer
```

**5. Load a year of history** for the patterns page (about 40 API calls per run; run it twice):

```bash
sudo systemctl start grid-backfill && journalctl -u grid-backfill -n 30 --no-pager
```

Check it: `journalctl -u grid-collect -n 20 --no-pager` shows one line per source each run.

**Updates:** `./deploy.sh` (pull, build, restart; warns when a unit file changed).

#### Web server and going public

`src/server.ts` serves both hostnames on `127.0.0.1:3001` (`grid-web.service`). It routes by the `Host` header:

| Host | Who | Serves |
|---|---|---|
| `grid.wattsweekly.com` | anyone | `/`, `/patterns`, `/embed`, `/api/now.json`, `/calendar.ics`; `Cache-Control: public, max-age=60`; private paths are 404 |
| `grid.vexto.app` | the owner (Cloudflare Access) | `/` → `/me`, plus everything public; `Cache-Control: private, no-store`, `noindex` |
| anything else (localhost) | development | treated as private; use `http://public.localhost:3001` to preview the public site |

Query parameters for the public pages: `plan` (`flat-solar`, `flat`, `tou`, `wholesale`, `green`), `dist` (`evoenergy`,
`ausgrid`, `endeavour`, `essential`), `rate` and `fit` (c/kWh, 0–200). The calendar feed also takes `appliance`
(`byd`, `dishwasher`, `washer`, `cool`, `heat`), e.g. `https://grid.wattsweekly.com/calendar.ics?plan=tou&dist=ausgrid&appliance=dishwasher`.

**1. Start the web server on the Pi:**

```bash
sudo cp deploy/grid-web.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now grid-web
curl -s -H 'Host: grid.wattsweekly.com' http://127.0.0.1:3001/ | head -5
```

**2. Add both hostnames to the existing tunnel.** Cloudflare dashboard → Zero Trust → Networks → Tunnels → your
existing tunnel → Published application routes → add:

- subdomain `grid`, domain `wattsweekly.com`, service `http://127.0.0.1:3001`
- subdomain `grid`, domain `vexto.app`, service `http://127.0.0.1:3001`

**3. Cache the public site at the edge.** `wattsweekly.com` zone → Caching → Cache Rules → create: hostname equals
`grid.wattsweekly.com` → Eligible for cache, Edge TTL "Use cache-control header if present". HTML is then served
from Cloudflare for up to 60 seconds, so a traffic spike barely reaches the Pi.

**4. Lock the private site.** Zero Trust → Access → Applications → Add → Self-hosted: domain `grid.vexto.app` (whole
host, no path), policy "Allow" with only your email address (one-time PIN). Check from a private window:
`grid.vexto.app` asks you to log in; `grid.wattsweekly.com` doesn't.

**Memory.** Measure on the Pi after a day of use:
`grep Pss_Anon /proc/$(systemctl show -p MainPID --value grid-web)/smaps_rollup`. That is the web server's own memory,
and it should stay under 40 MB. RSS (`ps -o rss=`) reads about 80 MB, but most of that is the Node binary, which is
shared with any other Node service on the Pi.

#### Your private page and emails

`grid.vexto.app/me` (needs `/etc/grid-dashboard/me.json`) shows your solar (live from SolaX, or estimated), today's
import, export and net cost, the next 24 hours for your plan, an **I charged the BYD now** button, and the proof:
savings per logged charge compared with plugging in at 6 pm, forecast accuracy, and what a 5, 10 or 13.5 kWh battery
would save (after 30 days of inverter data).

Every day at 18:00 `grid-email.timer` stores tomorrow's best windows (for the accuracy check) and emails them to you;
on Sundays it also sends the week's summary. Add to `/etc/grid-dashboard/env`:

```text
RESEND_API_KEY=re_...           # sending access only, restricted to your sending domain
GRID_EMAIL_TO=you@example.com
GRID_EMAIL_FROM=Grid Dashboard <grid@your-domain.example>
```

```bash
sudo cp deploy/grid-email.service deploy/grid-email.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now grid-email.timer
```

Without the Resend settings the job still stores recommendations and logs "not emailed".

#### The green LED

The collector sets the Pi's onboard green LED (the ACT light) every 5 minutes: **steady** = good time to run things on
your plan, **blinking** = okay, **off** = wait (or no data). No extra hardware. Allow the `pi` user to drive it:

```bash
sudo cp deploy/grid-led.conf /etc/tmpfiles.d/
sudo systemd-tmpfiles --create /etc/tmpfiles.d/grid-led.conf
```

The LED then no longer flashes for SD-card activity.

</details>

## Search and AI visibility

- `/` and `/patterns` have a search title and description, Open Graph and Twitter tags (image: `public/share.png`)
  and one JSON-LD block: `WebApplication` on `/`, `Dataset` on `/patterns`.
- The sitemap's `lastmod` for both URLs is the date of the newest grid data.
- `/robots.txt` on `grid.wattsweekly.com` allows everything and names `https://grid.wattsweekly.com/sitemap.xml`.
  On any other host it disallows everything. `/sitemap.xml` is public-host only and lists `/` and `/patterns`.
- Cloudflare may serve its own managed `robots.txt` in place of the app's. If it does, the sitemap is submitted
  through Search Console instead.
- `npm run guide-facts` prints the figures that guides quote. It reads `GRID_DB` (default `data/grid.db`) read-only.
  Run it on the Pi; the database holds personal data and must not be copied off.
- One-time Search Console setup: add a Domain property for `wattsweekly.com` with a DNS TXT record in Cloudflare,
  then submit `https://grid.wattsweekly.com/sitemap.xml` and `https://wattsweekly.com/sitemap.xml`.
- The test questions and monthly check are in [docs/seo-queries.md](docs/seo-queries.md).

## Project rules

These constraints are the point of the project. Most design choices come from them.

- **Memory.** The Pi has 1 GB and shares it with other services. Target: web server under 40 MB of its own memory
  (not counting the shared Node binary), collector under 100 MB. That is why there are no frameworks and no big downloads held in memory.
- **No runtime dependencies.** Only Node's built-ins: `node:http`, `node:https`, `node:sqlite`, `node:zlib`,
  `node:test`. Less to install, less to patch, nothing to break on an old Pi.
- **No `fetch()` in production code.** It costs about 50 MB more memory than `node:https`, which matters on this
  hardware.
- **Erasable-only TypeScript.** No enums, namespaces or parameter properties, so Node can run the TypeScript
  directly and the compiled JavaScript in `dist/` stays a straight copy of the source.
- **API budget.** Open Electricity's free tier gives 500 credits a day. The collector uses about 313 and is kept at
  or under 350, so a retry or two can never push it over.
- **Times.** Timestamps are epoch milliseconds (UTC). Market time is NEM time (UTC+10, no daylight saving); the page
  displays Australia/Sydney.
- **Privacy.** Personal settings (plan, solar, tokens) live in `/etc/grid-dashboard/` on the Pi, never in git. The
  public host never serves private paths.

## Credits and data licences

The MIT licence covers the **code only**. The data has its own terms:

- **Open Electricity**: CC BY-NC 4.0, so non-commercial use only. Attribution is required.
- **AEMO** (Australian Energy Market Operator): data used under AEMO's own terms and conditions.
- **Open-Meteo**: used under Open-Meteo's terms (free for non-commercial use, attribution required).
- **Natural Earth**: public domain. The NSW outline comes from its admin-1 boundaries.

Every public page carries: `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem privately, see
[SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE), copyright (c) 2026 Vexto Apps. Built by [Vexto Apps](https://vexto.app).
