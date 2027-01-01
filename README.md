# Meridian FX — Forex Economic Calendar & Market News (launch build)

Original-branding economic calendar. No scraping of Forex Factory, Investing.com,
or any site whose terms forbid it. **No mock or fake data in production**: missing
values show "—", empty calendars show an empty state, and test fixtures live in tests only.

## Assumptions (agreed 2026-12-25)

- No paid data provider. Only free official sources and free APIs are used.
- Consensus **Forecast is not a launch must-have**: it shows "—" unless an editor
  enters a manual forecast in the admin panel (always labeled "Manual forecast (admin)").
- Currencies: USD, EUR, GBP, JPY, AUD, NZD, CAD, CHF, CNY.
- Supabase for PostgreSQL + Auth + RLS (SQL migrations via Supabase CLI, no Prisma).
  Cloudinary for all image storage (signed server-side uploads; no Supabase Storage).
- Price-reaction (pips) chart stays hidden until a licensed price feed is configured
  (`PRICE_FEED_PROVIDER`); it is never estimated.
- News is original editorial content or official central-bank press headlines with
  source + link. Full third-party articles are never republished.
- BLS monthly releases are assumed to cover the month before the release date when
  matching Actual values (the BLS calendar feed carries no reference month).

## Data sources, coverage, cost, limits

| Source | Cost | What is ingested | Limits / notes |
| --- | --- | --- | --- |
| BLS Public Data API + release calendar (.ics) | Free; optional free registration key raises limits (500 queries/day vs 25 keyless) | CPI m/m, Core CPI m/m (computed from official SA index), Non-Farm Payrolls change, Unemployment Rate; CPI/Employment/PPI release schedule | US only. No consensus forecast. Calendar .ics feed lists releases only through the current calendar year, so upcoming releases are also read from the official published schedule pages (`bls.gov/schedule/<year>/home.htm`, current + next year, explicit reference months); identify traffic via `INGESTION_USER_AGENT` per BLS usage policy. If no BLS releases are upcoming in 30 days the provider logs a warning instead of a silent SUCCESS. |
| BEA API | Free; requires free registered UserID (`BEA_API_KEY`) | Real GDP q/q, PCE Price Index (NIPA tables) | US only; skipped (logged SKIPPED) until the free key is set. No forecast. |
| Eurostat dissemination API | Free, no key | Euro-area unemployment, GDP q/q | Commercial reuse authorised with source acknowledgement (shown on every event). Euro-area composition codes change over time (EA20/EA21). No forecast, no release schedule feed. |
| ECB Data Portal (SDMX-CSV) | Free, no key | Deposit Facility Rate, HICP y/y | Reuse with attribution. HICP series was discontinued/replaced after Dec 2025 amid Eurostat methodology changes — stale-data warning surfaces this instead of inventing values. |
| Official central-bank meeting calendars 2027 (Fed FOMC revised schedule 2026-11-12, ECB Governing Council, Bank of England MPC, Bank of Canada, Bank of Japan MPM, RBA Monetary Policy Board, RBNZ OCR, SNB quarterly assessments) | Free | Scheduled policy-decision events (USD/EUR/GBP/CAD/JPY/AUD/NZD/CHF) with official date/time and source link; Actual/Forecast stay "—" until published | Maintained in code (`MEETING_SCHEDULES_2027` in `server/src/providers.ts`; USD/EUR/GBP/CAD verified 2026-12-27, JPY/AUD/NZD/CHF verified 2027-01-01 from each bank's official calendar) because no machine-readable feed exists; update yearly. Fed Oct 2027 strategy meeting excluded (no policy decision). Bank of Japan publishes no fixed release time, so its events are titled "(Tentative)" at an indicative 12:00 Tokyo. RBNZ moves to 8 OCR decisions/year from 2027. Health warns when no events are scheduled in the next 30 days (`upcomingEvents`, `warning`). |
| Official press RSS/Atom (Federal Reserve, ECB, Bank of Canada, Reserve Bank of Australia, Reserve Bank of New Zealand, BLS Employment Situation + CPI) | Free | Headline + the feed's short official summary (≤500 chars) + original link, currency-tagged, newest 12 per feed, deduplicated by link | Only feeds whose terms allow commercial public display with attribution (verified 2026-12-30: Fed/BLS public domain with credit; ECB reuse with acknowledgement; Bank of Canada freely use/copy/distribute with attribution; RBA most website material CC BY 4.0; RBNZ reproduce with source/copyright acknowledgement, automated access via `RBNZ-Automated-Agent/...` user-agent, ≤120 req/hour). No article republication or paraphrasing. Bank of England, Bank of Japan and Swiss National Bank press material is deliberately NOT ingested: their terms limit reuse to non-commercial purposes / require prior permission for commercial use. One feed failing logs a warning; stored news keeps serving. |
| Bank of England IADB (series IUDBEDR) | Free, no key | Official Bank Rate (GBP), collapsed to rate-change observations | Daily series; attribution shown on every observation. No forecast, no release schedule feed. |
| Bank of Canada Valet API (series V39079) | Free, no key, no registration | Policy interest rate / target for the overnight rate (CAD), collapsed to rate-change observations | Attribution to the Bank of Canada required by its terms; cache daily data. No forecast. |
| Bank for International Settlements, central bank policy rates (WS_CBPOL bulk CSV) | Free, no key | BoJ policy rate (JPY), RBA cash rate target (AUD), RBNZ Official Cash Rate (NZD), SNB policy rate (CHF), collapsed to rate-change observations | BIS statistics terms permit unrestricted use provided the BIS is cited as source, no endorsement is implied, and users of a commercial product are not charged extra for the statistics; WS_CBPOL documentation also requires quoting the national source, so both are shown on every observation. Daily data are released around mid-week and can lag the national announcement by days (verified 2026-12-26: bulk file last modified 2026-12-22; latest observations JP/CH 2026-12-21, NZ 2026-12-18, AU 2026-12-17). The BIS SDMX API returned HTTP 503 that day, so the official bulk file is used instead. No forecast, no release schedule feed. |
| ECB euro foreign exchange reference rates (90-day XML) | Free, no key | Daily reference fixings for USD/GBP/JPY/AUD/NZD/CAD/CHF/CNY etc.; cross rates + currency strength + daily signals | ESCB reuse policy: free reuse including commercial use provided the source is quoted ("Source: ECB statistics") and modifications are stated — cross rates/signals are labelled Meridian FX calculations. One fixing per TARGET working day (~16:00 CET); reference rates are for information only, not transaction prices. Cached server-side 6h. |
| Federal Reserve Board H.10 (Nominal Broad Dollar Index, JRXWTFB_N.B) | Free, no key | USD broad index daily history for the USD-index signal | Board website content is public domain; cite the Board as source. Downloaded as the official H.10 data package; cached 6h. This is the Fed broad index (Jan 1997 = 100), not ICE DXY. FRED's CSV of the same series is deliberately not ingested (FRED terms restrict storing/caching). |
| BTC / order-book / order-flow | — | Hidden | Researched 2026-12-26: Kraken, Binance, CoinGecko free, Coinbase and Bitstamp free terms do NOT allow commercial public display without written permission or a paid licence. The section stays hidden until a licensed feed exists (same rule as price-reaction pips). |
| CNY (+ JPY/AUD/NZD/CHF/GBP/CAD beyond policy rates) | — | Indicator catalog + admin-entered events/forecasts/news | No verified free official calendar API is wired for these yet; the adapter interface (`EconomicDataProvider`) is ready and the admin panel covers launch. Values are never invented. The BIS China series is the 1-year Loan Prime Rate, not a PBoC policy-rate indicator in the catalog, so it is not wired or relabeled as one; CNY PMI/CPI/GDP stay admin-entered. |

Ingestion: daily Vercel Cron (`/api/v1/cron/ingest`) + manual admin refresh
only — no boot ingestion and no in-container scheduler, because every
container instance running one saturated Supabase's session pooler.
Retries with backoff, Zod validation, UTC storage, deduplicated upsert by external UID /
(indicator, period), TTL cache with invalidation, per-provider logs, stale-data
warning in API (`stale`, `ingestion[]`) and UI when a source fails or ages out
(`STALE_AFTER_HOURS`). On provider failure the last stored official data keeps serving.

## Stack

React 19 + TypeScript (strict) + Vite 6 + Tailwind 4 + TanStack Query 5 +
React Router 7 + Recharts 2 · Node 22 LTS + Fastify 5 + Zod · Supabase
(PostgreSQL, Auth, RLS) · Cloudinary · npm workspaces `client` / `server` / `shared`.

## Folder tree

```text
meridian-fx/
├── .github/workflows/ci.yml     # Postgres service: migrations+seed, lint, typecheck, test, build
├── deploy/Dockerfile            # multi-stage (Render/Docker); kept out of root so Vercel uses vercel.json
├── docker-compose.yml           # local Postgres only (full stack: supabase start)
├── supabase/
│   ├── config.toml
│   ├── migrations/20261225000000_init.sql   # schema + RLS + grants
│   └── seed.sql                 # currencies + 31 indicator explanations (no fake events/news)
├── client/                      # .env.example, public/{robots.txt,ads.txt,…}, src/{App,Calendar,Pages,ExtraPages,components,api,supabase,utils}
├── server/                      # .env.example, src/{app,auth,providers,ingestion,cloudinary,config,db,cache,index} + tests
└── shared/                      # DTOs, Zod schemas, DST session utils, filters
```

## Setup and run

Prerequisites: Node 22+, Supabase CLI, Docker (for local Supabase), a Cloudinary account (free tier is enough to start).

```bash
npm install

# 1) Local Supabase (Postgres + Auth + API) and schema
supabase start
supabase db reset        # applies migrations + seed.sql locally
# For a hosted project instead:
#   supabase link --project-ref <your-project-ref>
#   supabase db push     # applies migrations; then run supabase/seed.sql in the SQL editor

# 2) Environment (never commit real values, never paste secrets in chat)
cp server/.env.example server/.env    # DATABASE_URL, SUPABASE_URL/keys, Cloudinary, optional BLS/BEA free keys
cp client/.env.example client/.env    # VITE_SUPABASE_URL + anon key, AdSense, analytics

# 3) Develop
npm run dev              # API :4000 + client :5173
npm run dev:server       # backend only
npm run dev:client       # frontend only

# 4) Verify
npm run lint && npm run typecheck && npm test && npm run build

# 5) Production (single Fastify service: API + built React + SEO shells + sitemap)
npm start                # PORT env, default 4000
```

Make yourself admin after signing up (Supabase SQL editor):

```sql
update auth.users
set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'
where email = 'you@example.com';
-- then sign out and back in so the JWT carries the role
```

Admin panel: `/admin` with tabs — Overview (real counts, next event, latest
news, ads/database status), Data & Ingestion (provider status + recent logs,
manual refresh), Events (search/filter/pagination, add/edit/delete, bulk
delete, CSV export, manual forecasts labeled), News (search/filter by
source/currency/status, publish/edit/delete incl. drafts, Cloudinary signed
image upload, bulk delete, CSV/JSON export), Indicators (latest observation,
add/edit/delete), Users (registered accounts, email-confirmed/last sign-in,
role change with self-demote protection), and System (read-only configured/
not-configured checks — secret values are never shown — plus SEO links).
Admin role is enforced on the server from the verified Supabase JWT
(`app_metadata.role`) or `profiles.role` on every admin route.

## API (`/api/v1`)

`GET events` (currency[], impact[], from, to, session, search, pagination) ·
`GET events/:id` · `GET events/:id/history` · `GET indicators[/:slug]` · `GET indicators/:slug/history` ·
`GET news` · `GET/POST/DELETE watchlist` (auth) · `GET/PUT alerts` (auth) ·
`GET me` · `POST/PUT/DELETE admin/events[/:id]` · `POST/PUT/DELETE admin/news[/:id]` ·
`GET admin/overview|ingestion|events|news|indicators|users|system` (admin) ·
`GET admin/events/export.csv` · `GET admin/news/export?format=csv|json` ·
`POST admin/events/bulk-delete` · `POST admin/news/bulk-delete` ·
`POST/PUT/DELETE admin/indicators[/:slug]` · `PUT admin/users/:id/role` ·
`POST admin/uploads/sign` · `POST admin/refresh` (admin, rate-limited) · `GET health` ·
`GET signals` (daily educational bias + currency strength) · `GET central-bank-rates` ·
`GET public-config` + `/config.js` (Supabase URL + publishable key only, for container login).

Supabase JWTs are verified server-side (`auth.getUser`); admin role is enforced on
every admin route. Zod validation, consistent `{error:{code,message}}` responses,
CORS, Helmet headers, global + admin rate limits. RLS is enabled on every table;
anon/authenticated Data API access is read-only for published content and own-rows
only for watchlist/alerts/profiles. Service role key, Cloudinary secret and provider
keys exist only in server environment variables.

## Daily signals (educational, rule-based)

`/signals` shows a mechanical daily bias for the Fed H.10 broad dollar index and
EUR/USD, GBP/USD, USD/JPY, AUD/USD, NZD/USD, USD/CAD, USD/CHF, USD/CNY from ECB
reference fixings. Exact rule: close vs SMA10 (±25), close vs SMA20 (±25),
SMA10 vs SMA20 (±15), 10-session momentum capped ±20, RSI(14) ±10 with extremes
(>75/<25) faded ∓15. Score ≥ +25 BULLISH, ≤ −25 BEARISH, else NEUTRAL. Each card
shows inputs, reasons, 20-session range, invalidation and source. Educational
only, not financial advice, no profit promise, no entry/SL/TP is fabricated.
`/markets` adds currency strength (5-fixings vs EUR) and the policy-rate board;
`/learn` holds original guides + FAQ.

## Ads, SEO, revenue readiness

- AdSlot components (header, desktop sidebar, in-feed, mobile, native) for
  one network at a time: Adsterra (`VITE_AD_NETWORK=adsterra` +
  `VITE_ADSTERRA_*` zone script URLs) or AdSense (`VITE_ADSENSE_CLIENT_ID`,
  `VITE_ADSENSE_SLOT_*`), gated by `VITE_ADS_ENABLED`. Values are read at
  runtime from `/config.js` (public values only), so on Vercel/container
  deployments set them as Production env vars and redeploy; no client rebuild
  or Docker build args needed. Reserved space (no layout shift), in-page
  banner/native only (no popunder/social-bar overlays), no script when
  disabled, before cookie consent, or without the owner's own approved codes
  — no ad codes ship in this repo. `ads.txt` ships as a placeholder to
  replace with your AdSense publisher ID. **Ad approval and earnings are not
  guaranteed**; visitors in some regions require a Google-certified consent
  platform — enable one in AdSense where required (the built-in banner is
  not a certified CMP). See `docs/TRAFFIC.md` for the full ads + legitimate
  traffic plan (Search Console, RSS `/feed.xml`, share buttons, content
  cadence). No bot/incentivized/bought traffic — ad networks ban it.
- Original explanatory content for all 31 indicators (`/indicators/:slug`) supports
  approval and SEO. Home, news, indicators, signals, markets, learn, event and
  indicator pages are server-rendered shells with meta tags, canonical, Open
  Graph/Twitter cards and JSON-LD; dynamic `/sitemap.xml` (with lastmod),
  `/robots.txt`, RSS `/feed.xml`, optional Search Console verification via
  `GOOGLE_SITE_VERIFICATION` env, optional Plausible analytics
  (`VITE_PLAUSIBLE_DOMAIN`, no cookies).
- Privacy Policy, Terms, About, Contact and financial risk disclaimer pages included.

## Deployment (Render + Supabase + Cloudinary)

Publishing needs your accounts and approval before deploying or spending money.
Indicative costs (confirm current pricing): Render web service ~US$7/mo,
Supabase free tier to start (Pro ~US$25/mo when you outgrow it), Cloudinary free
tier to start, domain ~US$10–15/yr, AdSense free to apply. BLS/BEA keys are free.

1. Create a Supabase project; run `supabase link --project-ref <ref>` then
   `supabase db push`; run `supabase/seed.sql` in the SQL editor.
2. In Supabase Auth settings (Authentication → URL Configuration) set Site URL
   to your live domain (e.g. `https://fxnewsignal.vercel.app`) and add
   Redirect URL `https://fxnewsignal.vercel.app/**`. Without this, email
   confirmation links redirect to the default `http://localhost:3000` and fail.
   The app also passes `emailRedirectTo` on sign-up/resend and shows hash-link
   errors on `/auth` with a resend option.
   Access model (owner request 2026-12-30): the homepage calendar is a free
   live demo with real official data, and News and Learn guides are public
   for indexing and ad impressions. Signals, Markets, Indicators, event
   pages, Watchlist and Admin first show sign-in / create-account, then open
   the requested page after login. Legal/static pages stay public.
   Sign-up confirms by email link; the auth screen also accepts the 6-digit
   email code (`verifyOtp` type `signup`) when the
   Supabase "Confirm signup" email template includes `{{ .Token }}`
   (Authentication -> Email Templates -> Confirm signup; add a line such as
   "Your confirmation code is {{ .Token }}"). Without that template line the
   email contains only the link, which also confirms the account. SMS codes
   are not enabled: they need a paid SMS provider account.
3. Create a Cloudinary account; note cloud name/API key/secret (server env only).
4. Register free BLS and BEA API keys (optional but recommended).
5. Push this repo to GitHub; create a Render **Web Service** (Docker runtime).
   Set build args for public `VITE_*` values and server env vars:
   `DATABASE_URL` (Supabase connection string), `SUPABASE_URL`,
   `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDINARY_*`,
   `BLS_API_KEY`, `BEA_API_KEY`, `CORS_ORIGIN`, `SITE_URL`, `INGESTION_USER_AGENT`
   with a real contact address. Health check path: `/api/v1/health`.
6. Scheduled jobs: ingestion does not run inside the service (boot/scheduler
   ingestion saturated the Supabase pooler when many instances spawned).
   Use the daily Vercel Cron, or an external scheduler calling
   `/api/v1/cron/ingest` with the `CRON_SECRET` Bearer token; the admin
   Refresh button works anytime. Backups: enable Supabase PITR/backups on
   Pro, or schedule `supabase db dump` exports.
7. Add your custom domain in Render, create the DNS records shown, wait for
   automatic HTTPS. Replace `ads.txt` publisher ID, enable AdSense env vars,
   redeploy, then apply in AdSense and submit `/sitemap.xml` in Search Console.
8. Sign up on the site, grant yourself admin (SQL above), verify `/admin`,
   data refresh, watchlist/alerts, and that Forecast shows "—" where no
   licensed/manual forecast exists.
