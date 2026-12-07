# Contributing

Thanks for taking a look. Small, focused changes are easiest to review.

## Run the tests

You need Node 24.6 or newer.

```bash
npm ci
npm run build   # type-checks and compiles to dist/
npm test        # node:test, no extra tools
```

Both must pass before a pull request is merged. CI runs them on every push and pull request.

## The rules that matter

- **No runtime dependencies.** Use Node's built-ins (`node:http`, `node:https`, `node:sqlite`, `node:zlib`,
  `node:test`). Dev dependencies are limited to TypeScript and its type definitions.
- **No `fetch()` in production code.** Use `node:https`; `fetch()` costs about 50 MB more memory on the Pi.
- **Erasable-only TypeScript.** No enums, namespaces or parameter properties.
- **Memory.** Web server under 70 MB, collector under 100 MB, on a 1 GB Raspberry Pi 3B+ shared with other services.
- **Open Electricity budget.** Stay at or under 350 calls a day (about 313 today).
- **No personal data in git.** Rates, solar details and tokens belong in `/etc/grid-dashboard/` on the Pi.
- **Plain language on the page.** Say what a thing means in everyday words before using a term like "interconnector".
- **Attribution.** Every public surface carries `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.

## Pull requests

Describe what changed and why, and say how you checked it. For anything visual, include a screenshot. By
contributing you agree your code is released under the [MIT licence](LICENSE).
