# Traffic & ads plan (legitimate autopilot)

Meridian FX grows only with real visitors. No bot, incentivized, bought or
click-fraud traffic is used or allowed — ad networks ban it and forfeit
earnings (Adsterra Terms §6–§7), and it destroys trust in a data site.
Traffic is **not guaranteed**; expect weeks to months of compounding, not
overnight results.

## What already runs automatically ("autopilot")

- **Data freshness:** ingestion runs via the daily Vercel Cron endpoint
  (cross-instance locked) only — no boot, interval or traffic-triggered
  ingestion, which saturated the Supabase pooler; the admin "Refresh
  official data now" button works anytime. Daily Signals
  recompute from ECB/Fed fixings on every request (cached), so the page is
  fresh every business day without manual work.
- **SEO shells:** home, news, indicators, signals, markets, learn, event and
  indicator pages are server-rendered with title/description, canonical,
  Open Graph/Twitter tags, JSON-LD (WebSite/Event) and a noscript summary.
- **Sitemap:** dynamic `/sitemap.xml` with `lastmod`/`changefreq` for daily
  sections, all indicators and recent events. `/robots.txt` points at it
  with an absolute URL.
- **RSS:** `/feed.xml` publishes the latest news (source-attributed) for
  readers and aggregators; linked from the footer, news page and page head.
- **Sharing:** WhatsApp/Telegram/X/Facebook share buttons + copy-link on
  signals, markets, learn, news and event pages. Sharing is always manual
  and organic — nothing auto-posts to third-party platforms.
- **Speed/responsive:** reserved ad space (no layout shift), lazy images,
  mobile/tablet/laptop layouts verified at 360/768/1280px.

## Ads: Adsterra (primary) and AdSense (kept intact)

One network runs at a time, chosen by env. Ads stay **off** until the owner
has an approved account and enters her own codes; no codes ship in the repo.
Only in-page **display banner + native** placements are supported — no
popunder/social-bar overlays, by design, because surprise tabs and
notification look-alikes damage trust on a data tool.

Adsterra facts (official sources, checked 2026-12-26):

- No minimum traffic requirement; free subdomains (Blogger/WordPress) are
  accepted in principle — `*.vercel.app` is not named, so approval is
  plausible but **not guaranteed**. Approval is discretionary; sites with
  "extremely limited audiences" can be refused (Terms §4.2). A custom domain
  improves credibility and is still recommended.
- 18+, one account, privacy policy + cookie consent required (both already
  on the site). KYC documents may be requested.
- Formats: popunder, social bar, native banners, display banners
  (160×300, 160×600, 300×250, 320×50, 728×90, 468×60), smartlink.
  **Recommended here: native + display banners only, "BOOST CPM" off**,
  category filters on. Don't reuse the same zone code twice on one page.
- Payments NET15, twice monthly (1st/16th). Minimums: Paxum/WebMoney $5,
  PayPal (Hyperwallet) $25, Local Bank Transfer $25 (Pakistan/PKR supported,
  $7 + FX fee, KYC required), crypto $100, Payoneer $100, wire $1,000.
  Methods vary by account/country — check the Payout information page.
- Prohibited: bots, proxies, incentivized or fraudulent clicks/impressions,
  framing, auto-spawning browsers. Consequences include termination without
  notice and forfeiture of the whole balance.
- Finance/forex is an active Adsterra vertical; publisher terms ban
  get-rich-quick/Ponzi content, so never promise profits anywhere on site.

Sources: https://adsterra.com/monetize-traffic/ ·
https://adsterra.com/blog/set-up-publishers-dashboard/ ·
https://help-publishers.adsterra.com/en/articles/5385757-receiving-and-tracking-payouts ·
https://help-publishers.adsterra.com/en/articles/6579471-countries-supporting-local-bank-transfer ·
publisher Terms via https://beta.publishers.adsterra.com/api/legal-documents/4

### Enabling Adsterra (owner steps)

1. Sign up as a publisher at adsterra.com, confirm email, add the website
   (bare domain without `https://`, category Other if no finance/news option), wait for approval.
2. Create zones matching the site's placements: header 728×90, sidebar
   300×250, in-feed 468×60, mobile 320×50, plus one native banner.
   Leave "BOOST CPM" off; enable category filters.
3. For each zone, copy the **script URL** from its code (the `src=` link; newer codes end in `/<number>/<key>` with no `invoke.js`
   URL). For the native banner also note the container element id if the
   code includes one.
4. In Vercel → project → Settings → Environment Variables (Production) set:
   `VITE_ADS_ENABLED=true`, `VITE_AD_NETWORK=adsterra`,
   `VITE_ADSTERRA_HEADER`, `VITE_ADSTERRA_SIDEBAR`, `VITE_ADSTERRA_INFEED`,
   `VITE_ADSTERRA_MOBILE`, `VITE_ADSTERRA_NATIVE` (each = that zone's
   script URL), and `VITE_ADSTERRA_NATIVE_CONTAINER` if applicable.
   These are public values (visible in page source), but enter them in
   Vercel yourself rather than sending them around.
5. Redeploy. Ads then load only after a visitor accepts cookies.

To use AdSense instead: `VITE_AD_NETWORK=adsense` (or unset) plus
`VITE_ADSENSE_CLIENT_ID` and `VITE_ADSENSE_SLOT_*`, and replace the
`ads.txt` placeholder with the real publisher ID. AdSense approval
generally needs a custom domain.

## Getting visitors (owner routine)

1. **Custom domain first** (price approved by the owner before purchase):
   it unlocks AdSense, Search Console domain property, and credibility for
   every ad network and social share. Point `SITE_URL`/`CORS_ORIGIN` at it
   and update Supabase Auth URLs.
2. **Google Search Console:** add a URL-prefix property for the exact site
   URL; verify with the HTML meta tag — set the token as
   `GOOGLE_SITE_VERIFICATION` in Vercel env and redeploy (the tag is
   injected automatically), then submit `/sitemap.xml` in the Sitemaps
   report. https://support.google.com/webmasters/answer/9008080
3. **Content cadence:** publish 1–2 original Learn guides or admin news
   articles per week (admin panel, Cloudinary image). Original, sourced,
   no copied text, no profit promises. Each guide targets one real question
   traders search ("what is non-farm payrolls", "CPI m/m explained").
4. **Daily sharing (5 minutes):** share the signals page link with the day's
   bias in your own Facebook/WhatsApp/Telegram forex groups where group
   rules allow links. Answer questions, don't spam the same link repeatedly,
   never pay for clicks or members.
5. **Event-day posts:** on NFP/CPI/FOMC days, share the event page before
   and after the release; high-impact events are when calendar traffic peaks.
6. **Measure:** Search Console impressions/clicks weekly; watch which guides
   and events get traffic and write more like them. Ignore vanity metrics.

## Realistic expectations

- Weeks 1–4: indexing, first long-tail search visits, group shares.
- Months 2–6: steady growth if content + sharing stay consistent; event
  days spike. Revenue follows traffic and geography — with small traffic,
  expect small earnings (possibly below payout minimums at first).
- Anything promising instant traffic or guaranteed income is a scam or a
  policy violation. Slow, real growth is the only kind that keeps the ad
  account alive.
