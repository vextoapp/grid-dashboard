# Grid layout: the answer first — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorder and reshape `/` and `/me` so the first screen answers "run things now, or when?", with a live snapshot beside it, and the rest of the page uses wide screens well.

**Architecture:** Server-rendered HTML strings, as today. New small render functions in focused files (`answer.ts`, `now-card.ts`, `power-facts.ts`), reshaped functions in `page-home.ts`, `page-me.ts`, `power-card.ts`, `chart.ts`, layout in `app.css`, and one more progressive switch in `grid.js`.

**Tech Stack:** Node 26 built-ins, erasable TypeScript compiled to `dist/`, `node:test`, hand-written CSS and SVG.

**Spec:** `docs/superpowers/specs/2026-12-08-grid-layout-design.md` (read it; it is the authority).

## Global Constraints

- No runtime dependencies; no `fetch()` in production code; TypeScript must be erasable-only (no enums, no namespaces, no parameter properties).
- CSP is `style-src 'self'`: no `style=""` attributes, no `<style>` blocks. Data-driven sizes are SVG attributes (`x`, `width`).
- Everything renders on the server and makes sense without JavaScript; `public/grid.js` only enhances.
- Every public page keeps `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo` (via `ATTRIBUTION` in the footer).
- Times through `fmtTime` / `fmtRange` from `src/time.ts` (Australia/Sydney); epoch ms internally.
- `/` and `/me` container `max-width: 72rem`; other pages stay at `60rem`. Two-column layouts from `64rem`. Body text lines at or under about 70 characters.
- Accessibility: visible focus, `aria-pressed` switches, existing roving tabindex kept, `prefers-reduced-motion` respected, text contrast ≥ 4.5:1, light and dark.
- No information on `/` or `/me` today may disappear (see the checklist in Task 9).
- Web server memory: no more than about 2 MB RSS growth on the Pi.
- Run tests with `npm test` (whole suite) and build with `npm run build`; both must pass at the end of every task.

## Review Focus

1. **Flat or near-flat day (all slots rank the same).** A reader expects no made-up "cleanest until" sentence. Test: Task 2 `flat range: no sentence`.
2. **Good run that lasts to the end of the 24 hours.** A reader expects no end time invented from the last slot. Test: Task 2 `good run to the end of the slots: no sentence`.
3. **Picture or live data missing (collector catching up).** A reader expects the card to shrink, not show "NaN%" or an empty bar. Tests: Task 3 `no picture`, `no live and no picture`.
4. **Appliances whose best window is null (doesn't fit).** A reader expects them left out of the shared-numbers comparison and still shown with their own message. Test: Task 5 `shared line ignores appliances without a window`.
5. **JavaScript off.** A reader expects all three charts and both power views visible, and no empty switch. Test: Task 6 `all three charts are in the markup`; visual no-JS check in Task 9.

---

### Task 1: Wide container and the two-column scaffolding

**Files:**
- Modify: `src/web/html.ts` (the `layout()` options)
- Modify: `public/app.css`
- Test: `test/page-home.test.ts`

**Interfaces:**
- Produces: `layout(title, body, opts)` accepts `opts.wide?: boolean`; when true the wrapper is `<div class="page wide">`.
- Produces CSS classes later tasks use: `.page.wide` (max-width 72rem), `.hero` (grid: one column; from 64rem `grid-template-columns: 1.25fr 1fr`, gap ~2.5rem, `align-items: start`), `.split` (one column; from 64rem two columns, a modifier sets the ratio: `.split-facts` = `20rem 1fr`, `.split-journey` = `1.6fr 1fr`).

- [ ] **Step 1: Write the failing test**

```ts
test('layout: wide pages get the wide container, others do not', () => {
  assert.match(layout('x', '<main id="main"></main>', { wide: true }), /<div class="page wide">/);
  assert.match(layout('x', '<main id="main"></main>'), /<div class="page">/);
});
```
(import `layout` from `../src/web/html.ts`.)

- [ ] **Step 2: Run** `npm test` — Expected: FAIL on the new test.
- [ ] **Step 3: Implement** the `wide` option in `layout()`, and in `app.css` add `.page.wide { max-width: 72rem; }`, `.hero`, `.split`, `.split-facts`, `.split-journey` as described. Text blocks inside wide sections keep `max-width: 70ch` (add a rule for `.page.wide p` where needed, not on SVG containers).
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "feat(layout): wide container and two-column scaffolding for / and /me"`

---

### Task 2: The answer sentence

**Files:**
- Create: `src/web/answer.ts`
- Test: `test/answer.test.ts`

**Interfaces:**
- Consumes: `HomeView`, `rankFor(plan)` from `src/web/page-home.ts`; `fmtTime` from `src/time.ts`.
- Produces: `answerSentence(v: HomeView): string` — returns `''` when there is nothing to say. Plain text (callers escape).

**Rules (from the spec, exact):**
- `rank = rankFor(v.plan)`; values `r[i] = rank(v.slots[i])`. `lo = min`, `hi = max`. If no slots, `v.verdict === 'unknown'`, or `hi === lo` → `''`.
- Slot `i` is good when `r[i] <= lo + (hi - lo) / 3`. A run is consecutive good slots. Run end time = `slots[last].end`.
- Words: plan type `flat` or `green` (emission-ranked) → `Cleanest` / `dirtier`; otherwise → `Cheapest` / `dearer`.
- If any slot named in a sentence (the run's last slot, or the next run's first slot) has `typical: true`, append ` (typical pattern)` before that sentence's full stop.
- **good:** slot 0 not good → `''`. Run from 0 reaches the last slot → `''`. Otherwise sentence 1: `{Cleanest} until {fmtTime(end)}.` If a later good run exists, add ` Then {dirtier} until about {fmtTime(nextRun.start)}.`
- **okay / poor:** X = `v.windows.find((w) => w.best)?.best?.start` (the same window `verdictLine` uses). No X, or the slot whose `start <= X < end` is not good → `''`. The run containing it reaches the last slot → `''`. Otherwise: `That stretch runs to {fmtTime(end)}, then gets {dirtier} again.`

- [ ] **Step 1: Write the failing tests** (build slots with the helper below; expected strings use `fmtTime` so formatting is not guessed)

```ts
const T0 = localMs('2026-12-02', '13:00');
const H = 1_800_000;
const mk = (g: number[], typical: number[] = []) => g.map((gKwh, i) => ({ start: T0 + i * H, end: T0 + (i + 1) * H, price: 80, renewShare: 0.4, gKwh, solarKw: 0, typical: typical.includes(i) }));
const v = (over: Partial<HomeView>) => ({ ...baseView, plan: readerPlan('flat', 'evoenergy'), type: 'flat', ...over }) as HomeView;
// baseView: copy the view() helper from test/page-home.test.ts

test('good now: cleanest until the run ends, then dirtier until the next run', () => {
  const s = mk([100, 100, 500, 500, 100, 500]);
  assert.equal(answerSentence(v({ verdict: 'good', slots: s })), `Cleanest until ${fmtTime(s[1].end)}. Then dirtier until about ${fmtTime(s[4].start)}.`);
});
test('good now with no later good run: first sentence only', () => {
  const s = mk([100, 500, 500]);
  assert.equal(answerSentence(v({ verdict: 'good', slots: s })), `Cleanest until ${fmtTime(s[0].end)}.`);
});
test('good run to the end of the slots: no sentence', () => {
  // (For verdict good this can only happen on a flat day, so it is exercised through okay.)
  const s = mk([500, 100, 100]);
  const windows = [{ appliance, best: { start: s[1].start, end: s[2].end, costC: 5, gKwh: 100, typical: false }, worst: null }];
  assert.equal(answerSentence(v({ verdict: 'okay', slots: s, windows })), '');
});
test('good verdict but slot 0 is not in the good third: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'good', slots: mk([300, 100, 500]) })), '');
});
test('okay: names the end of the stretch that contains the best start', () => {
  const s = mk([500, 100, 100, 500]);
  const windows = [{ appliance, best: { start: s[1].start, end: s[2].end, costC: 5, gKwh: 100, typical: false }, worst: null }];
  assert.equal(answerSentence(v({ verdict: 'okay', slots: s, windows })), `That stretch runs to ${fmtTime(s[2].end)}, then gets dirtier again.`);
});
test('poor with no best window: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'poor', slots: mk([500, 100, 500]), windows: [{ appliance, best: null, worst: null }] })), '');
});
test('cost-ranked plans say cheapest and dearer', () => {
  const s = mk([300, 300, 300, 300]).map((x, i) => ({ ...x, price: [10, 10, 300, 10][i] }));
  assert.match(answerSentence(v({ verdict: 'good', slots: s, plan: readerPlan('wholesale', 'evoenergy'), type: 'wholesale' })), /^Cheapest until .*Then dearer until about /);
});
test('typical times say so', () => {
  const s = mk([100, 100, 500, 100], [1, 3]);
  assert.equal(answerSentence(v({ verdict: 'good', slots: s })), `Cleanest until ${fmtTime(s[1].end)} (typical pattern). Then dirtier until about ${fmtTime(s[3].start)} (typical pattern).`);
});
test('flat range: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'good', slots: mk([200, 200, 200]) })), '');
});
test('no slots or unknown verdict: no sentence', () => {
  assert.equal(answerSentence(v({ verdict: 'unknown', slots: [] })), '');
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `answerSentence` in `src/web/answer.ts` per the rules above.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(home): answer sentence built from the day's good runs"`

---

### Task 3: "The grid right now" card

**Files:**
- Create: `src/web/now-card.ts`
- Modify: `public/app.css` (`.now-card`, `.mixbar`, `.mix-legend`, `.now-stats`)
- Test: `test/now-card.test.ts`

**Interfaces:**
- Consumes: `Live` (`src/engine/types.ts`), `Picture` (`src/engine/picture.ts`), `esc`, `mwText` (`src/web/html.ts`).
- Produces: `nowCard(live: Live | null, p: Picture | null): string`.

**Content:**
- Returns `''` when both are null.
- Markup: `<aside class="now-card" aria-labelledby="now-h"><h2 id="now-h">The grid right now</h2> … </aside>`.
- Big figure: `{Math.round(share*100)}% renewable`, share from `live.renewShare`, else `p.renewShare`.
- Mix bar (only with a picture): `<svg class="mixbar" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="Fuel mix">` with one `<rect class="f-{key}" x=".." width="..">` per source in `p.sources` order, widths = share of the total MW in percent (one decimal via `f()`). Rooftop and big solar stay separate.
- Legend (only with a picture): the four largest sources, `<ul class="mix-legend"><li><span class="swatch f-{key}" aria-hidden="true"></span>{label} {pct}%</li>…`, label from `Source.label`.
- Stats `<dl class="now-stats">`: `CO₂` → `{Math.round(live.gKwh)} g/kWh`; `Wholesale` → `{(live.price/10).toFixed(1)}c/kWh` (only when `live.price !== null`); `NSW demand` → `mwText(homes sink mw)` (only with a picture). CO₂ and wholesale only with live.
- Link: `<a href="#power">See where it comes from</a>` (only with a picture).

- [ ] **Step 1: Write the failing tests** (reuse the `PIC` fixture and live object from `test/page-home.test.ts`; copy them)

```ts
test('full card: renewable share, a rect per source, top-four legend, three stats, link', () => {
  const h = nowCard(LIVE, PIC);
  assert.match(h, /42% renewable/);
  assert.equal((h.match(/<rect /g) ?? []).length, PIC.sources.length);
  assert.match(h, /class="f-rooftop"/);
  assert.equal((h.match(/<li>/g) ?? []).length, Math.min(4, PIC.sources.length));
  assert.match(h, /480 g\/kWh/);
  assert.match(h, /8\.0c\/kWh/);
  assert.match(h, /7,710 MW/);
  assert.match(h, /href="#power"/);
  assert.doesNotMatch(h, /style=/);
});
test('no picture: live figures only', () => {
  const h = nowCard(LIVE, null);
  assert.match(h, /42% renewable/);
  assert.doesNotMatch(h, /<svg|mix-legend|NSW demand|href="#power"/);
});
test('no live: picture share and demand, no CO₂ or wholesale', () => {
  const h = nowCard(null, PIC);
  assert.match(h, /30% renewable/);
  assert.doesNotMatch(h, /g\/kWh|Wholesale/);
});
test('no live and no picture: no card', () => {
  assert.equal(nowCard(null, null), '');
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `nowCard`, and its CSS (fills from the existing `--f-*` tokens via the existing `.f-*` classes; check `app.css` for how `.swatch.f-*` is coloured and make `rect.f-*` use the same tokens).
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(home): the grid right now card with an SVG fuel-mix bar"`

---

### Task 4: The hero on `/` with the plan chip

**Files:**
- Modify: `src/web/page-home.ts` (`renderHome`, new `planChip`)
- Modify: `public/app.css` (`.plan-chip`)
- Test: `test/page-home.test.ts`

**Interfaces:**
- Consumes: `answerSentence` (Task 2), `nowCard` (Task 3), `layout(..., { wide: true })` (Task 1).
- Produces: `planChip(v: HomeView): string` — `<details class="plan-chip"><summary>Times for {plan label}, {network label} <span class="change">Change</span></summary>{planPicker(v)}</details>`. Plan label is the `PLAN_TYPES` label `planPicker` already uses; network label is `DISTRIBUTORS[v.distributor].label`. When `v.custom` has a rate or fit, the summary reads `Times for your rates, {network label}`. No `open` attribute.

**Hero markup (replaces `header.top` and the old live line):**
```html
<div class="hero">
  <header class="top">
    <p class="where">Canberra and NSW grid, updated …</p>
    <h1 class="verdict verdict-{v}">{verdictLine}</h1>
    <p class="answer">{answerSentence}</p>   <!-- only when non-empty -->
    {planChip}
  </header>
  {nowCard(v.live, v.picture)}
</div>
```
The old `<p class="live">Right now the grid is …</p>` is removed from `/` (its numbers are in the card). The plan picker no longer renders after the appliance list. `renderHome` passes `wide: true` to `layout`.

- [ ] **Step 1: Write the failing tests**

```ts
test('hero: verdict, answer sentence, closed plan chip holding the form, and the now card', () => {
  const h = renderHome(view());
  assert.match(h, /<div class="page wide">/);
  assert.match(h, /<details class="plan-chip"><summary>Times for /);
  assert.doesNotMatch(h, /<details class="plan-chip" open/);
  assert.ok(h.indexOf('class="plan-chip"') < h.indexOf('<form class="picker"'));
  assert.ok(h.indexOf('<form class="picker"') < h.indexOf('</details>'));
  assert.match(h, /class="now-card"/);
  assert.doesNotMatch(h, /<p class="live">/);
});
test('plan chip says "your rates" when the reader typed rates', () => {
  assert.match(planChip(view({ custom: { rate: 30 } })), /Times for your rates, /);
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL. Existing tests that assert the old live line may also fail; update them to assert the same numbers inside the now card instead (the information must still be on the page).
- [ ] **Step 3: Implement** `planChip`, the hero markup and CSS (`.plan-chip summary` is a pill-like button-looking control; visible focus on `summary`; the form inside lays out in two columns from 40rem).
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(home): answer-first hero with the plan chip and the now card"`

---

### Task 5: Appliance cards, shared numbers, heating folded in

**Files:**
- Modify: `src/web/page-home.ts` (new `adviceParts`, `sharedLine`, `heatExtras`, `applianceCards`; remove `applianceRows` and `heatingCard` once Task 8 no longer uses them — keep them exported until then)
- Modify: `public/app.css` (`.cards`, `.card`, remove `.rows`/`.row`/`.heating` rules only when nothing uses them)
- Test: `test/page-home.test.ts`

**Interfaces:**
- Produces:
  - `adviceParts(a: ApplianceAdvice): { lead: string; rest: string }` — copy is fixed:
    - no best: `{ lead: 'As early as you can', rest: 'Doesn’t fit in the allowed hours.' }`
    - delay: `{ lead: fmtTime(b.start), rest: 'Set the delay start' + typical }`
    - charge: `{ lead: fmtTime(b.start), rest: 'Plug in, done by ' + fmtTime(b.end) + typical }`
    - climate: `{ lead: fmtRange(b.start, b.end), rest: 'Then ease off' + typical }`
    - `typical` = `' (typical pattern, not forecast)'` when `b.typical`, as in `adviceText`. `adviceText` itself stays unchanged (email and embed use it).
  - `sharedLine(windows: ApplianceAdvice[]): string | null` — among windows with a best: if fewer than two, `null`. If every `Math.round(gKwh)` matches and every non-null `costC.toFixed(1)` matches → `All at about {c}c/kWh and {g} g CO₂ per kWh on your plan.` (drop `about {c}c/kWh and ` when every cost is null). Otherwise `null`.
  - `heatExtras(plan: Plan, slot: Slot | undefined): string` — the `heatingCard` content without its section and h2: the `<dl class="heat">` with Reverse cycle and Oil heater per hour and the `<p class="note">Reverse cycle moves about 3.5 kWh…</p>` line, plus the "For the same 2 kW of warmth at today's rate (…)" line. `''` when no slot.
  - `applianceCards(v: HomeView): string` — `<section class="appliances"><h2>When to run what</h2>{shared ? <p class="shared">…</p>}<ul class="cards">` one `<li class="card">` per window: `<h3>` label, `<p class="lead">`, `<p class="rest">`, `<p class="detail">` only when there is no shared line (same text as today's detail), `<p class="avoid">` as today; the card whose `appliance.id === 'heat'` also gets `heatExtras(v.plan, v.slots[0])`. `</ul></section>`.

- [ ] **Step 1: Write the failing tests**

```ts
test('adviceParts keeps the advice wording, split into a big lead and the rest', () => {
  const b = { start: T0 + 3_600_000, end: T0 + 3 * 3_600_000, costC: 7, gKwh: 200, typical: false };
  assert.deepEqual(adviceParts({ appliance, best: b, worst: null }), { lead: fmtTime(b.start), rest: 'Set the delay start' });
  assert.deepEqual(adviceParts({ appliance: { ...appliance, kind: 'charge' }, best: b, worst: null }), { lead: fmtTime(b.start), rest: `Plug in, done by ${fmtTime(b.end)}` });
  assert.equal(adviceParts({ appliance, best: null, worst: null }).rest, 'Doesn’t fit in the allowed hours.');
});
test('shared line when every best window has the same rounded numbers', () => {
  const w = (costC: number | null, gKwh: number) => ({ appliance, best: { start: T0, end: T0 + 1, costC, gKwh, typical: false }, worst: null });
  assert.equal(sharedLine([w(5.02, 0.4), w(4.98, 0)]), 'All at about 5.0c/kWh and 0 g CO₂ per kWh on your plan.');
  assert.equal(sharedLine([w(5, 0), w(6, 0)]), null);
  assert.equal(sharedLine([w(null, 10), w(null, 10)]), 'All at 10 g CO₂ per kWh on your plan.');
});
test('shared line ignores appliances without a window', () => {
  const w = { appliance, best: { start: T0, end: T0 + 1, costC: 5, gKwh: 0, typical: false }, worst: null };
  assert.match(sharedLine([w, w, { appliance, best: null, worst: null }]) ?? '', /^All at about 5\.0c/);
});
test('cards: one per appliance; heating extras live on the heat card; no stand-alone heating section', () => {
  const heat = { ...appliance, id: 'heat', label: 'Heating', kind: 'climate' as const };
  const h = renderHome(view({ windows: [view().windows[0], { appliance: heat, best: view().windows[0].best, worst: null }] }));
  assert.equal((h.match(/<li class="card">/g) ?? []).length, 2);
  assert.match(h, /Reverse cycle moves about 3\.5 kWh/);
  assert.doesNotMatch(h, /<section class="heating">/);
});
```
(`sharedLine([w(null,10), …])` expects `All at 10 g CO₂ per kWh on your plan.` — the cost clause, including "about", drops out.)

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** the four functions; `renderHome` uses `applianceCards(v)` in place of the rows section and drops `heatingCard(...)`. CSS: `.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: … }`, `.card .lead` large (serif display size used by the verdict scale, smaller), `.card .avoid` keeps `var(--poor)`.
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(home): appliance cards with shared numbers said once and heating folded in"`

---

### Task 6: One 24-hour chart with a switch

**Files:**
- Modify: `src/web/chart.ts` (`lineChart` options; `dayRibbon` first tick)
- Modify: `src/web/page-home.ts` (new `detailCharts`)
- Modify: `public/grid.js` (chart switch), `public/app.css`
- Test: `test/page-home.test.ts`

**Interfaces:**
- Produces:
  - `lineChart(series, xLabels, opts?: { shade?: { from: number; to: number; label: string } })` — drawing width becomes `W = 960` (same as the ribbon); `from`/`to` are slot indices (inclusive `from`, exclusive `to`); shading is `<rect class="best" x=.. width=.. y=padT height=..>` drawn before the lines, plus `<text class="best-label">{label}</text>` at its top-left. Existing callers without `opts` keep working (only the width changes).
  - `dayRibbon`: its first tick label reads `Now` instead of a time.
  - `detailCharts(v: HomeView): string`:
    ```html
    <section class="details" id="details">
      <h2>The next 24 hours in detail</h2>
      <div class="switch" role="group" aria-label="Choose a chart">
        <button type="button" aria-pressed=".." aria-controls="chart-price">Your price</button>
        <button type="button" aria-pressed=".." aria-controls="chart-renew">Renewable share</button>
        <button type="button" aria-pressed=".." aria-controls="chart-co2">CO₂</button>
      </div>
      <div class="view" id="chart-price"><h3 class="view-title">Your price</h3>{lineChart cost}</div>
      <div class="view" id="chart-renew"><h3 class="view-title">Renewable share</h3>{lineChart renew}</div>
      <div class="view" id="chart-co2"><h3 class="view-title">CO₂</h3>{lineChart co2}</div>
    </section>
    ```
    Series values exactly as today's three `lineChart` calls. `xLabels[0] = 'Now'`, the rest `fmtTime(s.start)`. Default pressed: `chart-renew` when `v.plan.type` is `flat` or `green`, else `chart-price`. Shade: from `windows[0].best` (if any) mapped to the slot indices it covers; label `Best for your plan: {fmtRange(best.start, best.end)}`.
  - `grid.js`: a function `setupSwitch(root)` that wires `root`'s `.switch button` elements to show the view named by `aria-controls` and hide the others, starting from the button whose `aria-pressed="true"`. The power card calls it (behaviour unchanged, starting on `power-flow`); a new block calls it on `#details` if present. Adding the `js` class to `<html>` happens once, before either block, so either works alone.
  - CSS: `.chart` `max-width: none` inside `.details`; `.chart .best` a soft `var(--good)` tint (opacity ~0.12); `.best-label` small muted text. The existing `.switch`/`.view-title` rules already apply (check they are not scoped to `#power`; if they are, widen the selector).

- [ ] **Step 1: Write the failing tests**

```ts
test('detail chart: all three charts in the markup with a three-button switch', () => {
  const h = renderHome(view());
  for (const id of ['chart-price', 'chart-renew', 'chart-co2']) assert.match(h, new RegExp(`id="${id}"`));
  assert.equal((h.match(/aria-controls="chart-/g) ?? []).length, 3);
});
test('detail chart: default tab follows the plan type', () => {
  assert.match(renderHome(view()), /aria-pressed="true" aria-controls="chart-price"/);
  assert.match(renderHome(view({ plan: readerPlan('green', 'evoenergy'), type: 'green' })), /aria-pressed="true" aria-controls="chart-renew"/);
});
test('detail chart: shades the best window and starts at Now', () => {
  const h = detailCharts(view());
  assert.match(h, /class="best"/);
  assert.match(h, /Best for your plan: /);
  assert.match(h, />Now</);
});
test('lineChart: no shade without the option', () => {
  assert.doesNotMatch(lineChart([{ label: 'x', values: [1, 2], unit: 'u' }], ['a', 'b']), /class="best"/);
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** the chart options, `detailCharts`, the `renderHome` swap, `grid.js` and CSS.
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS. Then open `/` locally with JS on and off and check: switch works with mouse and keyboard; JS off shows all three, no switch.
- [ ] **Step 5: Commit** `git commit -m "feat(home): one 24-hour chart with a price, renewable and CO₂ switch"`

---

### Task 7: Power facts beside the power card

**Files:**
- Create: `src/web/power-facts.ts`
- Modify: `src/web/power-card.ts`, `public/app.css`
- Test: `test/power-facts.test.ts`, `test/page-home.test.ts`

**Interfaces:**
- Consumes: `Picture`, `homesFor` (`src/engine/picture.ts`), `mwText`, `esc`.
- Produces: `powerFacts(p: Picture): { big: string; line: string }[]` (at most four, in this order, each only when it applies):
  1. Biggest share of `sum(sources.mw)`. Solar and rooftop are combined as one candidate named `solar`; `import` and `other` are not candidates; `battery` is named `big batteries`; other keys use `label.toLowerCase()`. `big` = `{pct}% {name}`; `line` = `big farms and rooftops together` when the solar candidate won and a rooftop source exists, else `of NSW's power`.
  2. Batteries: battery sink ≥ 100 MW → `{ big: mwText(mw), line: 'into big batteries' }`; else battery source ≥ 100 MW → `{ …, line: 'from big batteries' }`.
  3. Largest single trade among `import` sources and `export` sinks, if ≥ 100 MW → `{ big: mwText(mw), line: 'buying from {neighbour}, enough for {homesFor(mw)}' }` (or `selling to {neighbour}, …`).
  4. `switchedOff.solarMw + switchedOff.windMw` ≥ 100 → `{ big: mwText(total), line: 'of solar and wind switched off: more than the grid needs' }`.
- `powerCard(v)` (with a picture) becomes:
  ```html
  <section id="power">
    <h2>…as today, with the as-of note…</h2>
    <p id="power-summary" class="visually-hidden">{summarySentence}</p>
    <div class="split split-facts">
      <ul class="facts">{<li><strong>{big}</strong> <span>{line}</span></li>…}</ul>
      <div class="power-card">…unchanged…</div>
    </div>
  </section>
  ```
  The no-picture branch is unchanged. Facts show at every width (stacked above the card below 64rem).

- [ ] **Step 1: Write the failing tests** (copy `PIC` from `test/page-home.test.ts`: coal 5000, rooftop 2500, import 620 from Queensland; sinks battery 210, export 200 to Victoria)

```ts
test('facts: biggest share, batteries, largest trade, in that order', () => {
  const f = powerFacts(PIC);
  assert.deepEqual(f.map((x) => x.big), ['62% coal', '210 MW', '620 MW']);
  assert.equal(f[1].line, 'into big batteries');
  assert.equal(f[2].line, `buying from Queensland, enough for ${homesFor(620)}`);
});
test('facts: solar and rooftop are combined', () => {
  const p = { ...PIC, sources: [{ key: 'solar', label: 'Solar farms', mw: 3000 }, { key: 'rooftop', label: 'Rooftop solar', mw: 3000 }, { key: 'coal', label: 'Coal', mw: 4000 }] } as Picture;
  assert.deepEqual(powerFacts(p)[0], { big: '60% solar', line: 'big farms and rooftops together' });
});
test('facts: under 100 MW is left out; switched off counts solar plus wind', () => {
  const p = { ...PIC, sinks: [{ key: 'homes', label: 'Homes', mw: 7000 }], sources: PIC.sources.filter((s) => s.key !== 'import'), switchedOff: { solarMw: 60, windMw: 50 } } as Picture;
  const f = powerFacts(p);
  assert.equal(f.length, 2);
  assert.deepEqual(f[1], { big: '110 MW', line: 'of solar and wind switched off: more than the grid needs' });
});
test('power section: summary stays for screen readers, facts sit beside the card', () => {
  const h = renderHome(view());
  assert.match(h, /<p id="power-summary" class="visually-hidden">/);
  assert.ok(h.indexOf('class="facts"') < h.indexOf('class="power-card"'));
});
```
(Check the first expected value against the fixture: coal 5000 of 8120 MW total = 62%.)

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `powerFacts`, the `powerCard` change, and CSS (`.facts` big numbers in the display face; the existing `.visually-hidden` class).
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(power): up to four big facts beside the power card"`

---

### Task 8: Year tiles, journey beside the limits, and `/me`

**Files:**
- Modify: `src/records.ts` (patterns link position), `src/web/journey.ts` (wrapper), `src/web/page-home.ts` (order), `src/web/page-me.ts`, `public/app.css`
- Test: `test/page-home.test.ts`, `test/records.test.ts`, `test/journey.test.ts`

**Interfaces:**
- Consumes: everything above.
- `recordsStrip`: under the h2, `<p class="intro">The grid's year so far. <a href="/patterns">See the full patterns over the year</a></p>`, before the tiles; the trailing link paragraph goes. CSS: four tiles across from 40rem, two below.
- `dataJourney`: the section's content becomes `<div class="split split-journey"><div>{h2, lede, ol.steps}</div><div class="limits-box">{h3 What this can’t tell you, ul.limits}</div></div>` — text unchanged. Check the journey's horizontal step layout still fits at 64rem and 72rem; if not, move its breakpoint so it only goes horizontal when its column is wide enough.
- `renderHome` order: hero → ribbon figure → appliance cards → detail charts → power section → records → journey.
- `renderMe` order: `<div class="hero"><header class="top">` where line, verdict h1, `<p class="live">` solar, `<p class="live">` today, `<p class="answer">` (when non-empty) `</header>{nowCard(h.live, h.picture)}</div>` → ribbon figure → charge form → `applianceCards(h)` → savings, accuracy, battery sections → `powerCard(h)`. No plan chip, no heating section. `layout('Your grid', body, { noindex: true, wide: true })`.
- Remove `applianceRows` and `heatingCard` (no callers left) and their CSS.

- [ ] **Step 1: Write the failing tests**

```ts
test('home order: hero, ribbon, cards, details, power, records, journey', () => {
  const h = renderHome(view());
  const at = (s: string) => h.indexOf(s);
  const order = ['class="hero"', 'class="day"', 'class="appliances"', 'id="details"', 'id="power"', 'id="records"', 'id="journey"'].map(at);
  assert.ok(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1])), String(order));
});
test('me: hero with solar and today lines and the now card, cards, power; no chip, no heating section', () => {
  const h = renderMe(meView());
  assert.match(h, /<div class="page wide">/);
  assert.match(h, /class="hero"[\s\S]*Your panels are making|Estimated solar right now/);
  assert.match(h, /class="now-card"/);
  assert.match(h, /<li class="card">/);
  assert.doesNotMatch(h, /plan-chip|<section class="heating">|id="details"|id="journey"/);
});
test('records: patterns link sits in the intro, above the tiles', () => {
  const h = recordsStrip(RECORDS);
  assert.ok(h.indexOf('href="/patterns"') < h.indexOf('class="records"'));
});
```
(`meView()` builds a `MeView` from the home `view()` helper; add it to `test/page-home.test.ts` if no `/me` test helper exists. `RECORDS` is the fixture `test/records.test.ts` already uses.)

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(layout): new order on / and /me, journey beside its limits"`

---

### Task 9: Nothing lost, and the visual pass

**Files:**
- Test: `test/page-home.test.ts`
- Modify: `public/app.css` (fixes found in the visual pass only)

- [ ] **Step 1: Write the checklist tests** (they should pass if Tasks 1–8 kept every piece; a failure is a real loss to fix)

```ts
const NO_STYLE = /\sstyle=/;
test('home keeps every piece of information', () => {
  const h = renderHome(view());
  for (const s of [
    'id="main"', ATTRIBUTION, 'updated', 'class="verdict', '% renewable', 'g/kWh', 'c/kWh', // verdict and live numbers
    'class="day"', 'Next 24 hours for your plan', // ribbon and caption
    'Dishwasher', 'Set the delay start', // advice
    '<form class="picker"', 'name="plan"', 'name="dist"', 'name="rate"', 'name="fit"', // plan form
    'id="power-summary"', 'id="power-flow"', 'id="power-map"', 'class="chips"', '1 MW (megawatt)', // power
    'Cost for your plan', 'Renewable share', 'Emissions', // the three series
    'id="records"', 'href="/patterns"', 'id="journey"', 'What this can’t tell you', REPO_URL,
  ]) assert.ok(h.includes(s), `missing: ${s}`);
  assert.doesNotMatch(h, NO_STYLE);
});
test('me keeps every piece of information', () => {
  const h = renderMe(meView());
  for (const s of ['id="main"', 'class="verdict', 'action="/me/charge"', 'I charged the BYD now', 'What charging well has saved', 'Was the advice right?', 'What a home battery would save', 'id="power"']) assert.ok(h.includes(s), `missing: ${s}`);
  assert.doesNotMatch(h, NO_STYLE);
});
```
(Also make sure the heating content is on `/` when the `heat` appliance is in `windows`: covered by Task 5.)

- [ ] **Step 2: Run** `npm test` — Expected: PASS. If anything is missing, put it back in the task's code it belongs to, then re-run.
- [ ] **Step 3: Visual pass.** `npm run build`, start the server locally (`npm start` against a copy of real data, as in earlier work) and look at `/` and `/me` at 320, 390, 768, 1024, 1280, 1440 and 1920 px, light and dark, with JS on and off. Expected: no horizontal scroll at any width (`document.documentElement.scrollWidth <= innerWidth`), hero two columns from 1024, cards five across at 1440+, journey and limits side by side from 1024, keyboard focus visible on the chip, both switches and the cards' links. Fix CSS only.
- [ ] **Step 4: Run** `npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "test(home): checklist that / and /me keep every piece; visual fixes"`

After all tasks: code-simplifier on the changed files, web-design-guidelines on the changed UI files, `/code-review`, then `/security-review` before any deploy. Ask Mohammad before pushing, merging or deploying. After deploy, compare web RSS on the Pi with the value before (≤ about 2 MB growth).
