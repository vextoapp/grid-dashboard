# Search and AI visibility for the grid page and its guides

Status: ready for approval, 8 December 2026. Spans two repos: `grid-dashboard` (grid.wattsweekly.com) and
`WattsWeekly` (wattsweekly.com).

## Why

Canberra and NSW households search for two kinds of thing:

1. **When to run appliances.** "Best time to run dishwasher NSW", "when is electricity cheapest Canberra", "charge EV
   off-peak Ausgrid", "is the grid green right now".
2. **How energy works.** Where NSW power comes from, why prices go negative at midday, what curtailed solar means,
   whether a time-of-use plan is worth it.

grid.wattsweekly.com answers the first question well, and shows most of the second in its charts. But search engines
and AI answer tools (ChatGPT, Perplexity, Google's AI answers) can't tell. The title is "Grid right now", there's no
sitemap or structured data, and the facts sit in charts and tooltips rather than sentences. wattsweekly.com has 11
guides, all about solar hardware, and none about the grid or timing.

The goal is for these households to find the grid page and WattsWeekly guides in search, and for AI tools to quote and
link them when they answer these questions.

## Success

- **Google Search Console**: impressions and clicks for the "when to run" and "how it works" queries, checked
  monthly. One Domain property for `wattsweekly.com` covers both hosts with a single DNS TXT record; adding it in
  Cloudflare is Mohammad's step.
- **AI citations:** once a month, ask ChatGPT, Perplexity and Google a fixed list of about 10 questions (kept in
  `docs/seo-queries.md` in grid-dashboard) and note whether either site is cited.
- No target numbers yet: there's no baseline. The first month sets it.

## Goals

- grid.wattsweekly.com stays the dedicated live grid page and tool. It becomes easy to find and easy to quote.
- Four new guides on wattsweekly.com cover the grid and timing, each linking to the live page and showing live numbers.
- Lasting facts (patterns over the year) are written as plain sentences that an AI tool can quote with a source.

## Non-goals

- No explainer pages on grid.wattsweekly.com. The writing lives on wattsweekly.com (decided: approach A).
- No `llms.txt`. No major engine has said it reads one; revisit if that changes.
- No FAQ structured data. Google shows FAQ rich results only for government and health sites. Questions and answers
  still appear as visible text where they help.
- No paid tools, no link building, no new runtime dependencies.
- No change to the private host. `grid.vexto.app` stays `noindex` and behind Cloudflare Access.

## Anti-goals (a failure even if it works)

- Keyword-stuffed copy. Every sentence must read naturally to a person first.
- Live "right now" claims written into lasting text. Anything that changes every 5 minutes stays clearly live, with
  its time. Lasting text uses patterns with an "averaged over" period and an "as of" date.
- Breaking the grid server's limits: no runtime dependencies, web server under 40 MB private memory, CSP unchanged in
  spirit.
- Dropping the data attribution: `Data: Open Electricity (CC BY-NC 4.0), AEMO, Open-Meteo` stays on every public
  surface, including guides that quote figures.

## Constraints

- grid-dashboard: Node built-ins only, server-rendered HTML strings, erasable TypeScript, CSP
  `script-src 'self'; style-src 'self'`. JSON-LD as `<script type="application/ld+json">` is a data block that
  browsers don't execute, so CSP doesn't block it. Keep it to a few hundred bytes per page.
- Pages on the public host are cached at the edge for 60 seconds. Plan parameters (`?plan=`, `?dist=`) all share the
  canonical `https://grid.wattsweekly.com/`.
- WattsWeekly: TanStack Start on Cloudflare Pages. Guides are markdown files in `src/content/guides/`, registered in
  `src/lib/guides.ts` (title, metaTitle, description, tags, dates). Guide pages already output Article and
  BreadcrumbList JSON-LD, a canonical address and a sitemap entry. Markdown renders with `react-markdown`, so a guide
  body can't embed components.
- A sitemap may only list addresses on its own host, so each host gets its own.
- AI crawlers can reach both hosts today. Checked 8 December 2026: GPTBot, OAI-SearchBot, ClaudeBot,
  PerplexityBot, Google-Extended and Googlebot all get `200` for `https://grid.wattsweekly.com/`. The grid host's
  robots.txt (Cloudflare's managed file) has comments only and no rules or content signals, and
  `wattsweekly.com/robots.txt` disallows only `/admin` and `/auth`. Cloudflare's AI-crawler settings must stay as they
  are; re-check this before launch and in each monthly measurement.
- Deploys need Mohammad's go-ahead: the grid site to the Pi, WattsWeekly to Cloudflare Pages.
- Open Electricity data is CC BY-NC 4.0. Guides that quote figures from the grid's data carry the attribution line.
  WattsWeekly is non-commercial (confirmed by Mohammad, 8 December 2026: no sponsors, affiliates or paid tiers), so
  quoting derived figures in guides is within the licence. If that ever changes, guide figures must move to AEMO-only
  data. The `Dataset` on `/patterns` names Watts Weekly as creator of the averages and credits Open Electricity and
  AEMO through `isBasedOn`.

## Approaches considered

- **A. Guides on wattsweekly.com, live numbers from the grid site (chosen).** Explainers sit where WattsWeekly's
  writing and search reputation already are; the grid site stays a tool and gets technical fixes. Costs changes in two
  repos and guide drafts that Mohammad reviews.
- **B. Explainer pages on grid.wattsweekly.com.** One repo and always-current data, but it splits search reputation
  across two domains and turns the tool into a content site.
- **C. Technical fixes only.** Quickest, but serves only the "when" audience.

A was chosen because search engines and AI tools trust a site with a body of writing on one topic more than a small
tool site, and the live numbers make the guides worth citing over generic articles.

## Design

### Part 1: grid.wattsweekly.com

1. **Titles and descriptions** written for the searches above:
   - `/`: title "When to run appliances in Canberra and NSW: live grid | Watts Weekly". The description names the
     appliances, cheapest and greenest times, and that it updates every 5 minutes.
   - `/patterns`: title "When is NSW and Canberra electricity cheapest and greenest? | Watts Weekly". The description
     says it's averaged over the last 90 days.
   - The visible `h1` on `/` stays the live verdict. The title carries the search words; the page keeps its voice.
2. **Plain-sentence patterns on `/patterns`.** A short section below the heatmap, computed from the same 90-day data
   and server-rendered, that answers in sentences:
   - the cleanest hours on weekdays and weekends (a run of hours, not a single hour), with the average g CO₂/kWh;
   - the dirtiest hours (evening peak), with the average;
   - the cheapest wholesale hours;
   - a one-line answer for each appliance type ("Dishwasher, washing machine: middle of the day; EV: midday if you're
     home, otherwise after midnight"), wording settled by the builder from the data;
   - "Averaged over the last 90 days, as of {date}" and the attribution.

   The existing "Is Canberra 100% renewable?" section stays.
3. **A lasting-facts line on `/`.** One sentence under the answer area, linking to `/patterns`, e.g. "Usually
   cleanest 11 am to 2 pm, dirtiest 6 pm to 9 pm (last 90 days)." It's computed from the same cached patterns, so it
   costs no extra database pass per request.
4. **Structured data (JSON-LD)**, one small block per page:
   - `/`: `WebApplication` (name, description, url, `applicationCategory: "UtilitiesApplication"`, free `offers`,
     publisher Watts Weekly with url, `areaServed` NSW and ACT).
   - `/patterns`: `Dataset` (name, description, `temporalCoverage` of the last 90 days, `spatialCoverage` NSW,
     `license` CC BY-NC 4.0 URL, `creator` Watts Weekly, `isBasedOn` Open Electricity and AEMO).
5. **Link previews.** `og:title`, `og:description`, `og:url`, `og:type`, `og:image`, `twitter:card` on `/` and
   `/patterns`. One static share image (1200×630 PNG in `public/`, made once, in the WattsWeekly look). No per-request
   image generation (memory).
6. **Sitemap and robots.** The app serves `/sitemap.xml` (two entries, `/` and `/patterns`; `lastmod` = newest grid
   data for `/`, newest pattern refresh for `/patterns`) and its own `/robots.txt` with a `Sitemap:` line. Cloudflare's
   managed robots.txt currently answers `/robots.txt`. The builder confirms whether Cloudflare merges the app's file or
   replaces it; if it replaces it, the sitemap is submitted in Search Console instead and noted in the README.
7. **`/embed` stays `noindex`** (already). Plan-parameter pages keep the canonical `/`.

### Part 2: wattsweekly.com

1. **Four guides** in `src/content/guides/`, registered in `src/lib/guides.ts`, in the existing guide style (heading,
   byline line, sections, plain Australian English):
   1. "When is electricity cheapest and greenest in NSW and the ACT?": the everyday "when to run it" answer, by
      appliance, using the year's patterns.
   2. "Where does NSW's power come from?": coal, rooftop solar, big solar and wind farms, hydro, batteries, and trade
      with Queensland and Victoria; how the mix changes over a day.
   3. "Why electricity prices go negative at midday (and what curtailed solar means)".
   4. "Time-of-use vs flat plans: when timing your appliances saves money": when shifting saves money, when it only
      saves emissions, and how solar feed-in changes the answer.

   Each guide:
   - opens with a two- or three-sentence direct answer to its title question (the part an AI tool quotes);
   - uses figures from the grid's data with "averaged over" and "as of" wording, and the attribution line;
   - links to grid.wattsweekly.com (and `/patterns` where relevant) with descriptive link text, and to the other
     three guides;
   - has tags that include "Grid" (and existing tags where they fit).
2. **Live card on grid guides.** A `liveGrid?: boolean` field in the guide registry. When set, the guide page splits
   the markdown at the first `##` heading and shows the existing `grid-now-card` component between the opening answer
   and the rest. The four new guides set it. The card is an iframe of the `noindex` embed, so it's for readers only;
   the figures search engines and AI tools can read are the lasting ones written into the guide text.
3. **Where the figures come from.**
   - Grid figures come from the grid database, which holds half-hourly data from 2 December 2025, so a full year.
     Guides use the last 365 days ("over the past year, as of {date}"); `/patterns` keeps its 90 days.
   - A small script in grid-dashboard (`npm run guide-facts`) prints the figures the guides use: cleanest and
     dirtiest hours, cheapest hours, share by fuel by time of day, negative-price hours, curtailment, interconnector
     trade. It runs read-only on the Pi. Drafting uses it, and it's rerun to refresh the figures (see Part 3).
   - Facts the grid doesn't hold (tariff structures, feed-in tariffs, how the market works) come from official public
     sources (AER, AEMO, IPART, ACT and NSW government), linked in the text with a "reviewed {date}" line, as the
     existing rebate guide does. Guide 4 explains plan types with published network time-of-use windows and
     illustrative cents-per-kWh examples labelled as examples. It never uses Mohammad's own rates.
4. **Drafting and review.** Claude drafts each guide from these figures and sources, in the style of WattsWeekly's
   existing guides. Mohammad reviews and edits before it's merged. Nothing is published unreviewed.

### Part 3: measurement

- `docs/seo-queries.md` in grid-dashboard lists the ~10 test questions, with a table for monthly results (date,
  engine, cited or not, which page).
- Search Console Domain property for `wattsweekly.com` (Mohammad, in Cloudflare DNS), with both sitemaps submitted.
- The monthly check also reruns `npm run guide-facts`. When a guide's figures have moved noticeably, the guide is
  updated and its `lastUpdated` date changed. Refreshing is manual; nothing rewrites guides automatically.

## Order

1. Grid site technical fixes (Part 1, items 1, 4–7). Small and independent; ships first.
2. Grid patterns sentences and the lasting-facts line (Part 1, items 2–3).
3. Guides, one PR in WattsWeekly with all four plus the `liveGrid` flag, after Mohammad's review of the drafts.
4. Measurement doc and Search Console setup.

## Left to the builder

- Exact copy for titles, descriptions and pattern sentences, within the wording rules above.
- How "cleanest run of hours" is computed (for example, the contiguous hours within 10% of the day's minimum).
- The share image's design, in the existing WattsWeekly look.
- Test coverage, following each repo's existing patterns.
