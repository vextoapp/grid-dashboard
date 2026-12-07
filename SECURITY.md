# Security

## Reporting a problem

Please report security problems privately, not in a public issue. Use GitHub's
[private vulnerability reporting](https://github.com/vextoapp/grid-dashboard/security/advisories/new)
for this repository.

Include what you found, how to reproduce it, and what you think the impact is. I will reply as soon as I can and
tell you when it is fixed.

## What is in scope

The web server in `src/server.ts` and `src/web/`, and the collector. The private host sits behind Cloudflare Access,
and the public host never serves private paths, so anything that exposes the private pages or the settings files in
`/etc/grid-dashboard/` is the most serious kind of problem.

Problems in Open Electricity, AEMO, Open-Meteo or Cloudflare should go to those services.
