# Grid Dashboard

When to run big appliances (BYD charging, dishwasher, washing, reverse cycle) on the NSW1 grid, for Mohammad and the public.
Runs on the same Raspberry Pi 3B+ (1 GB RAM) as Vexto Pulse. Spec and plan: `docs/superpowers/`.

## Rules
- Memory: web server under 40 MB private memory (`Pss_Anon` in `/proc/<pid>/smaps_rollup`), collector under 100 MB RSS. Vexto Pulse and cloudflared share the Pi. Don't judge the web server by RSS: about 55 MB of it is the Node binary, shared with the other Node services.
- No runtime dependencies. Use the built-ins: `node:http`, `node:https`, `node:sqlite`, `node:zlib`, `node:test`.
- Don't use `fetch()` in production code (about 50 MB more than `node:https`).
- Production runs compiled JS from `dist/`. TypeScript must be erasable-only.
- Timestamps are epoch milliseconds (UTC). Market time is NEM (UTC+10, no daylight saving); display is Australia/Sydney.
- Open Electricity free tier: 500 credits/day. Keep the collector at or under 350 calls/day.
- Public host `grid.wattsweekly.com` never serves private paths. Private host `grid.vexto.app` is behind Cloudflare Access.
- Personal data (rates, solar, tokens) lives only in `/etc/grid-dashboard/env` and `/etc/grid-dashboard/me.json`, never in git.
- Every public surface carries: `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.

## Commands
`npm run build` · `npm test` · `npm run collect` · `npm run backfill` · `npm start` · `npm run email`
