# Grid page layout: the answer first

Date: 2026-12-08. Status: approved direction, design for review.
Mockup: `.superpowers/brainstorm/91480-1796689314/content/answer-first.html` (gitignored; screenshots on request).

## Why

The grid page has good data, but no clear order of "look first, then dig deeper". Mohammad's words: the flow when you land, how the data is shown and how it reads all have "a lot of room for improvement", and bigger screens need work. It must stay in WattsWeekly's look, stand out, and read more easily. The earlier goal still holds: anyone landing on it should get it at a glance ("any Tom, Dick and Harry… oh wow").

What we saw on the live page (1920, 1440 and 390 px wide):

1. Everything sits in one column about 830 px wide (`.page { max-width: 60rem }`). On wide screens more than half the width is empty, and the headline has nothing beside it.
2. The order doesn't build: headline → ribbon → appliance rows → plan picker (below the advice it changes) → power card → three line charts → a stand-alone heating block → year tiles → data journey.
3. Numbers repeat. The five appliance rows mostly say "about 5.0c/kWh, 0 g CO₂/kWh". Three separate half-width line charts repeat what the ribbon shows.
4. The "where your power comes from" summary is a five-line paragraph of numbers.
5. The phone page is about 7,000 px long, and every section has the same weight.

## Decided by Mohammad

- **The answer first.** People come to decide when to switch things on. The live grid story is what keeps them reading, so it comes second.
- **The direction in the mockup** ("Yes, this direction").
- **Rework in place.** No new tools or libraries; reshape the existing server-rendered pieces.
- **`/me` gets the same new layout**, so the two pages don't drift apart.
- SEO, GEO and AEO are a separate project, after this one.

## Goals

- The first screen answers "should I run things now, and if not, when?" in one sentence, with the plan it applies to right beside it.
- A "grid right now" snapshot sits next to the answer on laptop and desktop.
- Wide screens use the width: a container of about 72rem (1152 px) with two-column sections from 64rem.
- Fewer, clearer charts: one 24-hour chart with tabs instead of three.
- No number is said five times; heating stops being a loose block.
- Every piece of information on the page today is still on it.

## Non-goals

- SEO, GEO and AEO (titles, descriptions, structured data, answer wording). Next project.
- New data sources or collector changes.
- Redesigning the flow diagram or the map themselves (they get more room, not new drawing).
- `/patterns`, the embed card, the calendar feed, the JSON API and the evening email.

## Anti-goals (a failure even if it works)

- Anything that only works with JavaScript. Every piece must render and make sense without it, as today.
- Losing information that's on the page today, or weakening the "What this can't tell you" honesty.
- Breaking the attribution line, the CSP, keyboard access, dark mode or the 320 px phone layout.
- Making the web server noticeably heavier on the Pi (it already sits about 20 MB over its 70 MB target; this must not add to that).

## Constraints (from CLAUDE.md and the code)

- Built-ins only, no runtime dependencies; erasable TypeScript compiled to `dist/`.
- **CSP is `style-src 'self'`**: no inline `style=""` attributes and no `<style>` blocks. Sizes that come from data (the fuel-mix bar, for example) must be SVG attributes (`width`, `x`), not CSS.
- All rendering on the server; `public/grid.js` only enhances (it already does the power-card switch and plan memory).
- Every public surface carries `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo`.
- Times shown in Australia/Sydney; epoch ms internally.
- Accessibility at the level the last review set: visible focus, roving tabindex where it exists today, `aria-pressed` switches, reduced motion respected, contrast at least 4.5:1 for text.

## Approaches

1. **Rework in place (chosen).** Reshape `page-home.ts`, `page-me.ts`, `power-card.ts`, `chart.ts`, `app.css` and `grid.js` around the new order. Keeps the tested flow diagram, map, journey and records code. Cheapest and safest.
2. **Rebuild the page from scratch.** More freedom, but throws away tested pieces (flow, map, keyboard handling) and repeats their reviews. Ruled out.
3. **Render in the browser with a front-end framework.** Breaks the no-dependency and memory rules and is slower on phones. Ruled out.

## The page, top to bottom

Widths: phone up to 40rem, tablet 40–64rem, laptop/desktop from 64rem. Container `max-width: 72rem` for `/` and `/me` (a `wide` modifier on `.page`); other pages keep 60rem. Body text stays at or under about 70 characters a line even inside the wider container.

### 1. The answer (hero)

From 64rem: two columns, about 1.25 : 1. Below that: one column, snapshot under the answer.

**Left column**
- "Canberra and NSW grid, updated 11:19 am" (as today).
- The verdict headline, unchanged wording from `verdictLine()` (good / okay / poor / unknown), in the verdict colour.
- **New: the answer sentence**, one or two short sentences built from the 24-hour slots, ranked with the same `rankFor(plan)` the ribbon uses (so it follows the plan). Each half hour is classed by its position in the day's range: better third = good, worse third = poor, middle = okay (the same scale as the ribbon's colours).
  - **The verdict is the source of truth** (my call). The headline from `verdictLine()` stays word for word; the sentence only adds what it doesn't say. The thirds are used only to find where runs start and end.
  - Verdict good: "{Cleanest|Cheapest} until {end of the good run that contains now}. Then {dirtier|dearer} until about {start of the next good run}." If now isn't in a good run by the thirds, or the run lasts past the 24 hours, the first sentence only, or none.
  - Verdict okay or poor: the headline already says "Better/Best from {X}" (X = `windows[0].best.start`). The sentence adds the end: "That stretch runs to {end of the good run containing X}, then gets {dirtier|dearer} again." No good run containing X: no sentence.
  - A run is one or more consecutive good half hours. If every half hour ranks the same (flat range), there is no sentence.
  - The word is "cleanest/dirtier/cleaner" when the plan ranks by emissions (flat and green plans today) and "cheapest/dearer/cheaper" when it ranks by cost.
  - Times that come from the typical pattern rather than the forecast say so, e.g. "(typical pattern)".
  - No slots (verdict unknown): no sentence.
- **The plan chip**: "Times for {plan type}, {network}" with a **Change** control. Built as `<details>` holding the existing plan form, so it works without JavaScript. When the reader typed their own rates, the chip says "your rates". The `<details>` starts closed (my call). The form's fields, behaviour and `localStorage` memory stay as they are.

**Right column: "The grid right now" card (new)**
- Big figure: renewable share, e.g. "66% renewable".
- A fuel-mix bar drawn as SVG rects from `Picture.sources` (rooftop and big solar shown separately, as in the flow), with a legend of the four largest shares and their percentages. Colours are the existing `--f-*` tokens.
- Three small stats: CO₂ g/kWh, wholesale c/kWh (both from `Live`, as in today's live line), and NSW demand (homes and businesses MW, from the picture's `homes` sink).
- A link "See where it comes from" to `#power`.
- If the picture is missing: the card shows only the live figures. If `Live` is missing too: no card (the verdict already says "Data delayed").
- Today's one-line "Right now the grid is 66% renewable…" text is replaced by this card (its numbers all move here).

### 2. The 24-hour ribbon

Full container width under the hero, unchanged in drawing (cells, solar line, Best bracket, Now marker, typical cells). Its first tick says "Now". Caption unchanged.

### 3. When to run what: cards

- One card per appliance in a responsive grid (`repeat(auto-fill, minmax(11rem, 1fr))`): five across on wide screens, two on tablets, one column on phones.
- Each card: appliance label (small), the **start time big** (or the range for climate kinds), the rest of the advice in one line ("done by 2:30 pm", "set the delay start", "then ease off"), then the "Avoid …" line. The text comes from today's `adviceText()` split into a lead and a rest, so wording doesn't change.
- **Shared numbers said once**: among the appliances that have a best window (ones that don't fit are left out of the comparison), when every best window rounds to the same c/kWh (compared only where cost is known) and the same g/kWh, one line above the cards ("All at about 5.0c/kWh and 0 g CO₂ per kWh on your plan.") and none on the cards. Otherwise each card keeps its own line, as today.
- "Doesn't fit in the allowed hours" and typical-pattern notes stay on the card they belong to.
- **Heating folded in**: the `heat` appliance card carries what `heatingCard()` shows today: reverse cycle vs oil heater cost per hour at the current rate, and the one-line explanation ("Reverse cycle moves about 3.5 kWh of heat for each kWh it uses…") as a note on the card. The stand-alone heating section goes away on `/` and `/me`.
- The plan form no longer appears here; it lives in the hero chip.

### 4. The next 24 hours in detail: one chart

- One chart area, full container width, with a switch: **Your price**, **Renewable share**, **CO₂**. Same `aria-pressed` button pattern as the power card's switch.
- All three charts are still rendered on the server. Without JavaScript all three show, stacked, as today. With JavaScript, only the chosen one shows.
- The chart is wider (drawn for the container, not 640 px) and shades the best window from the ribbon, with a short label ("Cheapest: 5.0c until 2:30 pm" or "Cleanest until 2:30 pm"). First x label is "Now".
- Default tab: price for cost-ranked plans, renewable share for emission-ranked plans.
- Shading (my call): the same best window as the ribbon's bracket (`windows[0].best`) on all three tabs, labelled "Best for your plan: {start}–{end}". No window: no shading.
- The chart switch runs on its own in `grid.js`, independent of the power card (each sets up only if its markup is present).

### 5. Where your power comes from

- From 64rem: two columns. Left (about 20rem): **up to four big facts**, built from the `Picture`. Right: the existing power card (switch, flow, map, chips, footnote) unchanged except it gets more width.
- Facts, in this order, each only when it applies:
  1. The biggest share: "77% solar" with "big farms and rooftops together" (solar and rooftop combined, as the summary sentence does today), or the biggest single source.
  2. Big batteries: "1,476 MW into big batteries" or "… from big batteries", when at least 100 MW.
  3. The largest trade with a neighbour: "Buying 230 MW from Queensland, enough for about 350,000 homes" (or selling), when at least 100 MW.
  4. Switched off: "395 MW switched off" with the plain reason, when the total is at least 100 MW.
- The facts show at every width (stacked above the card on phones and tablets). The full summary sentence stays in the markup with `id="power-summary"`, because the flow's `aria-labelledby` points to it; it is visually hidden but still read by screen readers.
- The stale "as of" note on the heading stays.
- **The power card's chips stay** (my call): they sit under both the flow and the map and carry the temperature and demand note that appears nowhere else. Facts 2 and 3 overlap two chips; that repetition is inside one section and accepted.

### 6. This year on the grid

Unchanged content. Four tiles across from 40rem, two on phones. The "See the full patterns" link moves up beside the section's intro line.

### 7. How we get this data, and what this can't tell you

From 64rem: side by side (journey wider, about 1.6 : 1). The journey component is unchanged; its horizontal layout already starts at 64rem and must still fit its narrower column (check at 64rem and 72rem). "What this can't tell you" keeps its full list.

### `/me`

Same structure. Hero left: verdict, the solar line and today's cost line, then the answer sentence. No plan chip (the plan is fixed). The "I charged the BYD now" button sits under the ribbon as today. Hero right: the same "grid right now" card. Then the appliance cards (heating folded in), then its own sections (savings, accuracy, battery), then the power section (facts and card). No stand-alone heating section. `/me` does **not** gain the detail chart, the year tiles, the journey or "What this can't tell you" (it has none of them today; my call, so it stays a lean personal page). Its checklist test covers what `/me` shows today.

## Testing and checks

- Unit tests (node:test) for each new piece: the answer sentence (good now; okay now; good run lasting past 24 h; cost vs emissions wording; typical times; no slots), the plan chip text, the snapshot card (full, no picture, no live), the shared-numbers rule, the heating card content, the facts list (each fact's threshold and order), and the chart switch markup (three charts, buttons, default tab per plan type).
- Page tests: `/` and `/me` still contain every piece of information they contain today (a checklist test on rendered HTML), the attribution line, `id="main"`, no `style=` attributes.
- Visual check in a browser at 320, 390, 768, 1024, 1280, 1440 and 1920 px, light and dark, with and without JavaScript; no horizontal scroll at any width.
- Memory: web server RSS on the Pi after deploy, compared with before (no more than about 2 MB growth).
- After the build: code-simplifier, web-design-guidelines, /code-review, then /security-review before deploy (CLAUDE.md).

## Left to the builder

- Exact spacing, type sizes and break points within the ranges above, guided by the mockup and WattsWeekly's tokens.
- How `adviceText()` is split into a lead and a rest (keeping the wording).
- Markup and class names, and how the chart switch shares code with the power-card switch in `grid.js`.
- The legend's "other" grouping in the snapshot bar.
