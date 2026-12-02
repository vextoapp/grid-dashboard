# Grid Dashboard

When is the NSW/ACT grid cheapest and greenest to charge the car or run the dishwasher, washing machine or aircon?
Every 5 minutes a Raspberry Pi collects NSW1 market data, AEMO forecasts, a solar forecast and (optionally) live
output from a SolaX inverter, and works out the best window for each appliance over the next 24 hours.

- Public: `grid.wattsweekly.com` (anyone, cached at Cloudflare's edge)
- Private: `grid.vexto.app` (behind Cloudflare Access: Mohammad's own plan, solar and savings)

Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo. Non-commercial use only.

## How it works

| Part | File | Runs |
|---|---|---|
| Collector | `src/collect.ts` | every 5 min (`grid-collect.timer`); each source on its own schedule |
| History backfill | `src/backfill.ts` | by hand, twice, after setup |
| Advice engine | `src/engine/` | pure functions used by the pages and emails |
| Database | `data/grid.db` | SQLite via the built-in `node:sqlite` |

Sources and schedules:

| Source | What | Every |
|---|---|---|
| Open Electricity | NSW1 price, demand, generation by fuel, emissions (5-minute) | 10 min (2 calls) |
| Open Electricity | Rooftop solar forecast | 60 min |
| AEMO NEMWeb pre-dispatch | Price, demand, solar and wind forecasts to 04:00 the day after tomorrow | 30 min |
| Open-Meteo | Solar irradiance forecast for Canberra | 60 min |
| SolaX Cloud | Live inverter output (only when a token is set) | 5 min |

Open Electricity's free tier allows 500 credits a day; the collector uses about 312 calls. A 429 reply just
skips that source until its next slot.

**How advice is worked out.** The next 24 hours become 48 half-hour slots. Where AEMO has a forecast, a slot gets its
forecast price and renewable share ((solar + wind + rooftop + typical hydro) ÷ (demand + rooftop)), and emissions are
estimated as k × (1 − renewable share), with k fitted on the last four weeks. Beyond the forecast, a slot uses the
typical value for that weekday and half-hour over the last four weeks, and is labelled "typical". Each plan type
prices a slot differently: flat + solar (solar-covered kWh cost the feed-in you give up), flat (greenness only),
time-of-use, wholesale-linked, or greenest only. The best window is the cheapest run of slots that fits the
appliance's hours and allowed times, with greenness breaking ties.

## Run it locally

Needs Node 24.6 or newer.

```bash
npm install
npm run build
npm test
OE_KEY=... npm run collect    # one collector run into data/grid.db
```

## Raspberry Pi setup

Same Pi, user and Node version as Vexto Pulse (see its README for flashing the Pi and installing Node 26).

**1. Clone and build** into `/home/pi/grid-dashboard`:

```bash
cd ~
git clone <repo-url> grid-dashboard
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

```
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
