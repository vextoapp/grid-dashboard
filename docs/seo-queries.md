# SEO and AI visibility: test questions and monthly check

How we tell whether grid.wattsweekly.com and wattsweekly.com are being found and quoted. No targets yet. The first
month sets the baseline.

## The 10 test questions

When to run things:

1. When is the best time to run my dishwasher in Sydney?
2. What time of day is electricity cheapest in NSW?
3. When should I charge my electric car to use the least coal power?
4. Is it cheaper to run the washing machine at midday or at night in NSW?
5. When is the grid cleanest in NSW, and when is it dirtiest?

How it works:

6. Why are electricity prices negative in NSW?
7. Why is the NSW grid greener in the middle of the day?
8. What is the NEM and how does the wholesale electricity price get set?
9. Why do solar and wind get switched off in NSW?
10. What is the difference between a flat, time-of-use and wholesale electricity plan?

## Monthly routine

Do this once a month. It takes about half an hour.

1. Ask each of the 10 questions in ChatGPT, Perplexity and Google. Use a fresh chat each time.
2. For each answer, record the date, the engine, whether grid.wattsweekly.com or wattsweekly.com was cited (yes or
   no), and which page.
3. Open Google Search Console (Domain property for wattsweekly.com). Note impressions and clicks for the "when to
   run" and "how it works" queries.
4. On the Pi, run `npm run guide-facts`. Run it on the Pi itself, because the database holds personal data and must
   not be copied off. If a figure quoted in a guide has moved noticeably, update the guide and its `lastUpdated`
   date. Nothing updates guides automatically.
5. Check that AI crawlers can still reach both sites. Each line should print `200`:

   ```bash
   for bot in GPTBot OAI-SearchBot ClaudeBot PerplexityBot Google-Extended Googlebot; do
     for url in https://grid.wattsweekly.com/ https://wattsweekly.com/; do
       echo "$bot $url $(curl -s -o /dev/null -w '%{http_code}' -A "$bot" "$url")"
     done
   done
   ```

   If any line is not `200`, check Cloudflare's AI-crawler settings. They must stay as they are.

## Search Console (one-time setup)

1. Mohammad adds one Domain property for `wattsweekly.com` in Search Console. Google gives a DNS TXT record.
2. Mohammad adds that record in Cloudflare DNS for `wattsweekly.com`, then clicks Verify.
3. Submit `https://grid.wattsweekly.com/sitemap.xml` and `https://wattsweekly.com/sitemap.xml` under Sitemaps.

## Results

| Date | Engine | Question (number) | Cited (yes/no) | Page | Notes |
|---|---|---|---|---|---|
|  |  |  |  |  |  |
