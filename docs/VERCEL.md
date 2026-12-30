# Deploy Meridian FX on Vercel (free .vercel.app domain)

The same codebase runs three ways: Docker/Render (long-running server),
local dev, and Vercel. On Vercel it works both as static React + Fastify
serverless function (`api/index.js`, framework preset **Other**) and as a
**Container** deployment from the root `Dockerfile` (framework preset
Container — this is what the live fxnewsignal project uses). In container
mode the server listens on `$PORT`, does NOT ingest on boot or on an
in-container schedule (every instance doing so saturated Supabase's
session pooler), and serves `/config.js` with the public Supabase URL + publishable key from
runtime env so login works without VITE_* build args. Server secrets are
never exposed there. On Vercel the free Hobby plan gives a free
`<project>.vercel.app` domain; a custom domain can be attached later.

## Limits to know (Hobby/free)

- Vercel Cron on Hobby runs at most **once per day** (`vercel.json` sets
  06:00 UTC daily). Official data therefore refreshes daily, not hourly.
  The admin panel "Refresh official data now" button works any time.
- Serverless functions time out (60s configured); ingestion of all
  providers normally finishes well inside that.
- AdSense generally requires a custom domain you own; a `.vercel.app`
  subdomain usually cannot be approved. Add a custom domain before
  applying.

## Steps

1. Vercel dashboard -> **Add New -> Project** -> import the GitHub repo
   (`Hamzakhan3435/fxnew`). Framework preset: **Other**. Root directory:
   repository root. Build/output settings come from `vercel.json`; do not
   override them.
2. Before deploying, add **Environment Variables** (Production). Copy
   values from Supabase/Cloudinary dashboards; never commit them.

   Server (secret where marked):
   - `DATABASE_URL` (secret) — Supabase -> Connect -> **Transaction pooler**
     connection string (port **6543**, `aws-<index>-<region>.pooler.supabase.com`),
     with your database password filled in. Transaction mode is what
     Supabase recommends for many short-lived serverless/container
     clients; the app is compatible (one connection per instance, no
     prepared statements, transaction-scoped ingestion lock). The
     Session pooler (port 5432) also works but saturates at ~15 clients
     when many instances spawn (observed live as XX000 /
     DATABASE_UNAVAILABLE). Never use the direct `db.<ref>.supabase.co`
     host (IPv6-only on free tier).
   - `SUPABASE_URL` — `https://<project-ref>.supabase.co`
   - `SUPABASE_ANON_KEY` — Supabase -> Settings -> API Keys -> anon public
   - `SUPABASE_SERVICE_ROLE_KEY` (secret) — service_role key, server only
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
     `CLOUDINARY_API_SECRET` (secret)
   - `CRON_SECRET` (secret) — any long random string you invent; Vercel
     Cron sends it as a Bearer token to `/api/v1/cron/ingest`
   - `SITE_URL` — `https://<project>.vercel.app` (update after first deploy)
   - `CORS_ORIGIN` — same as SITE_URL
   - `CLIENT_DIST_PATH` — `client/dist`
   - `INGESTION_USER_AGENT` — e.g. `MeridianFX/1.0 (contact: you@example.com)`
   - Optional: `BLS_API_KEY`, `BEA_API_KEY` (both free registrations)

   Client (public, baked into the build):
   - `VITE_SUPABASE_URL` — same as SUPABASE_URL
   - `VITE_SUPABASE_ANON_KEY` — same anon key

3. **Deploy.** Open `https://<project>.vercel.app` and check
   `/api/v1/health` returns `"database":"ok"`.
4. First data load: sign up on the site, grant yourself admin in the
   Supabase SQL Editor (see README), sign in again, then use the admin
   panel **Refresh official data now**. After that, Vercel Cron refreshes
   daily.
5. Supabase Auth: add the site URL under Authentication -> URL
   Configuration (Site URL + redirect URLs) so email confirmation links
   point at the live domain.
6. Custom domain later: Vercel project -> Settings -> Domains -> add the
   domain (bought from Vercel or elsewhere), then update `SITE_URL`,
   `CORS_ORIGIN` and Supabase Auth URLs, and redeploy.

Note: the live fxnewsignal project deploys as a Container from the root
`Dockerfile` — do not delete it. Login config is served at runtime via
`/config.js`, so the container does not depend on `VITE_*` build args.
