import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { z } from "zod";
import {
  currencySchema, filterEvents, impactSchema, isValidAdScriptUrl, parseAdNetwork, sessionSchema,
  type AlertPreferenceDTO, type EventDTO, type IndicatorDTO, type NewsDTO
} from "@meridian/shared";
import { cloudinaryConfigured, config, priceFeedConfigured } from "./config.js";
import { query, queryOne } from "./db.js";
import { TtlCache } from "./cache.js";
import { bearerToken, ensureProfile, isAdmin, verifyToken, type AuthUser } from "./auth.js";
import { allProviders } from "./providers.js";
import { PgIngestionRepository, ingestionStatus, runAllIngestion, upcomingEventsSummary } from "./ingestion.js";
import { signUpload } from "./cloudinary.js";
import { registerAdminRoutes } from "./admin.js";
import { getDailySignals } from "./signals.js";

export const cache = new TtlCache(config.CACHE_TTL_SECONDS * 1000);
export const repository = new PgIngestionRepository();
export const providers = allProviders();

const multi = <T extends z.ZodTypeAny>(schema: T) =>
  z.union([schema, z.array(schema), z.string()]).optional().transform((value) => {
    if (value === undefined) return [] as z.infer<T>[];
    const raw = Array.isArray(value)
      ? value.flatMap((v: unknown) => String(v).split(","))
      : String(value).split(",");
    return raw.map((v: string) => v.trim()).filter(Boolean)
      .map((v: string) => schema.parse(v)) as z.infer<T>[];
  });

const eventsQuerySchema = z.object({
  currency: multi(currencySchema),
  impact: multi(impactSchema),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  session: sessionSchema.optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(100)
});

const adminEventSchema = z.object({
  indicatorSlug: z.string().max(120).nullable().optional(),
  title: z.string().min(1).max(300),
  currency: currencySchema,
  impact: impactSchema,
  scheduledAt: z.string().datetime(),
  referencePeriod: z.string().max(50).nullable().optional(),
  actual: z.number().finite().nullable().optional(),
  forecast: z.number().finite().nullable().optional(),
  forecastSource: z.string().max(200).nullable().optional(),
  previous: z.number().finite().nullable().optional(),
  unit: z.string().max(30).default(""),
  sourceName: z.string().min(1).max(200),
  sourceUrl: z.string().url().nullable().optional()
});

const adminNewsSchema = z.object({
  title: z.string().min(1).max(500),
  summary: z.string().max(2000).default(""),
  body: z.string().max(50000).default(""),
  sourceName: z.string().min(1).max(200),
  sourceUrl: z.string().url().nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  cloudinaryPublicId: z.string().max(300).nullable().optional(),
  currencies: z.array(currencySchema).max(9).default([]),
  status: z.enum(["draft", "published"]).default("published"),
  publishedAt: z.string().datetime()
});

const alertBodySchema = z.object({
  enabled: z.boolean(),
  minutesBefore: z.number().int().min(1).max(1440),
  impacts: z.array(impactSchema).max(3),
  currencies: z.array(currencySchema).max(9)
});

function fail(reply: FastifyReply, status: number, code: string, message: string, details?: unknown) {
  return reply.code(status).send({ error: { code, message, ...(details ? { details } : {}) } });
}

interface EventRow {
  id: string; title: string; description: string | null; currency_code: string;
  impact: string; scheduled_at: Date; reference_period: string | null;
  actual: string | null; forecast: string | null; forecast_source: string | null;
  previous: string | null; unit: string; related_pair: string | null;
  price_reaction_pips: string | null; status: string; source_name: string;
  source_url: string | null; indicator_slug: string | null;
}

const EVENT_SELECT = `
  select e.id, e.title, i.description, e.currency_code, e.impact, e.scheduled_at,
         e.reference_period, e.actual, e.forecast, e.forecast_source, e.previous,
         e.unit, i.related_pair, e.price_reaction_pips, e.status, e.source_name,
         e.source_url, i.slug as indicator_slug
  from public.events e
  left join public.indicators i on i.id = e.indicator_id`;

const num = (value: string | null): number | null => (value === null ? null : Number(value));

function toEventDTO(row: EventRow): EventDTO {
  return {
    id: row.id, title: row.title, description: row.description ?? "",
    currency: row.currency_code as EventDTO["currency"],
    impact: row.impact as EventDTO["impact"],
    scheduledAt: new Date(row.scheduled_at).toISOString(),
    referencePeriod: row.reference_period,
    actual: num(row.actual), forecast: num(row.forecast),
    forecastSource: row.forecast_source, previous: num(row.previous),
    unit: row.unit, relatedPair: row.related_pair ?? "",
    // Reaction pips are only exposed when a licensed price feed is configured.
    priceReactionPips: priceFeedConfigured ? num(row.price_reaction_pips) : null,
    status: row.status as EventDTO["status"],
    sourceName: row.source_name, sourceUrl: row.source_url,
    indicatorSlug: row.indicator_slug
  };
}

interface NewsRow {
  id: string; title: string; summary: string; body: string; source_name: string;
  source_url: string | null; image_url: string | null; currencies: string[];
  published_at: Date;
}

function toNewsDTO(row: NewsRow): NewsDTO {
  return {
    id: row.id, title: row.title, summary: row.summary, body: row.body,
    sourceName: row.source_name, sourceUrl: row.source_url, imageUrl: row.image_url,
    currencies: row.currencies, publishedAt: new Date(row.published_at).toISOString()
  };
}

async function currentUser(request: FastifyRequest): Promise<AuthUser | null> {
  return verifyToken(bearerToken(request.headers.authorization));
}

export async function buildApp() {
  const app = Fastify({ logger: config.NODE_ENV !== "test", trustProxy: true });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.CORS_ORIGIN.split(",").map((v) => v.trim()) });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  // NOTE: ingestion is deliberately NOT triggered by visitor traffic.
  // On serverless hosting every cold instance has its own throttle state,
  // so traffic-triggered ingestion meant many instances simultaneously
  // holding pooler connections (advisory lock + provider writes for up to
  // the provider timeout), exhausting the Supabase session pooler
  // (EMAXCONNSESSION pool_size 15) and erroring visitor pages. Ingestion
  // runs via Vercel Cron (/api/v1/cron/ingest, daily), the container
  // scheduler, and admin Refresh.

  app.setErrorHandler((error, _request, reply) => {
    const maybeZod = error as { name?: string; issues?: unknown };
    if (error instanceof z.ZodError || (maybeZod.name === "ZodError" && Array.isArray(maybeZod.issues))) {
      return fail(reply, 400, "VALIDATION_ERROR", "Invalid request parameters", maybeZod.issues);
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    app.log.error(error);
    return fail(reply, status, status === 429 ? "RATE_LIMITED" : "INTERNAL_ERROR",
      status === 500 ? "Internal server error" : error.message);
  });

  // Public read endpoints: fresh cache first; on database failure serve the
  // last real payload for this instance instead of "Internal server error"
  // (pooler saturation is transient and neighbouring requests often work).
  const inflight = new Map<string, Promise<unknown>>();
  const cachedPublic = async <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const fresh = cache.get<T>(key);
    if (fresh) return fresh;
    const pending = inflight.get(key) as Promise<T> | undefined;
    if (pending) return pending;
    const promise = (async () => {
      try {
        const value = await load();
        cache.set(key, value);
        return value;
      } catch (error) {
        const stale = cache.getStale<T>(key);
        if (stale) return stale;
        throw error;
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, promise);
    return promise;
  };

  // Let the CDN absorb repeat public reads: homepage fires ~12 API
  // requests, and each origin hit is a serverless instance competing for
  // the 15-client session pooler. 30s shared cache + stale-while-
  // revalidate keeps data effectively current for daily official data.
  app.addHook("onSend", async (request, reply) => {
    if (request.method !== "GET" || reply.statusCode !== 200) return;
    if (/^\/api\/v1\/(events|news|indicators|central-bank-rates)(\/|\?|$)/.test(request.url)) {
      reply.header("cache-control", "public, s-maxage=30, stale-while-revalidate=300");
    }
  });

  app.get("/api/v1/health", async (_request, reply) => {
    try {
      // Via query() so a transient pooler failure is retried before health
      // reports the database unavailable.
      await query("select 1");
      const status = await ingestionStatus(providers.map((p) => p.name)).catch(() => []);
      const upcoming = await upcomingEventsSummary(30).catch(() => null);
      return {
        status: "ok", database: "ok", timestamp: new Date().toISOString(),
        priceFeedConfigured, cloudinaryConfigured,
        ingestion: status,
        stale: status.some((s) => s.stale),
        upcomingEvents: upcoming?.upcomingEvents ?? null,
        nextEventAt: upcoming?.nextEventAt ?? null,
        warning: upcoming?.warning ?? null
      };
    } catch (error) {
      // Sanitized diagnostic only (pg error code such as 28P01 = password
      // authentication failed, ENOTFOUND = bad host). Never env values.
      const code = (error as { code?: string }).code;
      return reply.code(503).send({
        error: { code: "DATABASE_UNAVAILABLE", message: "Database is unavailable" },
        database: "unavailable",
        ...(code ? { dbErrorCode: String(code).slice(0, 20) } : {})
      });
    }
  });

  // Public runtime config: ONLY the Supabase URL and publishable (anon) key,
  // which are designed to be public. This lets container deployments (where
  // VITE_* build args are unavailable) configure login from runtime env.
  // Server secrets (service-role key, DATABASE_URL, Cloudinary secret) are
  // never included here.
  const publicConfig = () => ({
    supabaseUrl: config.SUPABASE_URL ?? null,
    supabaseAnonKey: config.SUPABASE_ANON_KEY ?? null,
    // AdSense publisher/slot IDs are public by design (they appear in page
    // source and ads.txt); serving them at runtime lets ads be enabled from
    // host env vars without a client rebuild.
    adsEnabled: config.VITE_ADS_ENABLED === "true",
    adNetwork: parseAdNetwork(config.VITE_AD_NETWORK),
    adsenseClientId: config.VITE_ADSENSE_CLIENT_ID ?? null,
    adsenseSlots: {
      header: config.VITE_ADSENSE_SLOT_HEADER ?? null,
      sidebar: config.VITE_ADSENSE_SLOT_SIDEBAR ?? null,
      infeed: config.VITE_ADSENSE_SLOT_INFEED ?? null,
      mobile: config.VITE_ADSENSE_SLOT_MOBILE ?? null
    },
    // Adsterra zone script URLs from the owner's approved account. Only
    // well-formed https .js URLs are ever served to the client; anything
    // else is dropped to null so a bad env value cannot inject a script.
    adsterraZones: {
      header: isValidAdScriptUrl(config.VITE_ADSTERRA_HEADER) ? config.VITE_ADSTERRA_HEADER : null,
      sidebar: isValidAdScriptUrl(config.VITE_ADSTERRA_SIDEBAR) ? config.VITE_ADSTERRA_SIDEBAR : null,
      infeed: isValidAdScriptUrl(config.VITE_ADSTERRA_INFEED) ? config.VITE_ADSTERRA_INFEED : null,
      mobile: isValidAdScriptUrl(config.VITE_ADSTERRA_MOBILE) ? config.VITE_ADSTERRA_MOBILE : null,
      native: isValidAdScriptUrl(config.VITE_ADSTERRA_NATIVE) ? config.VITE_ADSTERRA_NATIVE : null
    },
    adsterraNativeContainer: config.VITE_ADSTERRA_NATIVE_CONTAINER ?? null
  });
  app.get("/api/v1/public-config", async (_request, reply) =>
    reply.header("cache-control", "no-store").send({ data: publicConfig() }));
  app.get("/config.js", async (_request, reply) =>
    reply.header("cache-control", "no-store").type("application/javascript")
      .send(`window.__MERIDIAN_CONFIG__ = ${JSON.stringify(publicConfig())};`));

  app.get("/api/v1/events", async (request) => {
    const queryParams = eventsQuerySchema.parse(request.query);
    const cacheKey = `events:${JSON.stringify(queryParams)}`;
    const cached = cache.get<object>(cacheKey);
    if (cached) return cached;
    try {
    const conditions: string[] = ["e.status <> 'cancelled'"];
    const params: unknown[] = [];
    const add = (condition: string, value: unknown) => {
      params.push(value);
      conditions.push(condition.replace("?", `$${params.length}`));
    };
    if (queryParams.currency.length) add("e.currency_code = any(?)", queryParams.currency);
    if (queryParams.impact.length) add("e.impact = any(?)", queryParams.impact);
    if (queryParams.from) add("e.scheduled_at >= ?", queryParams.from);
    if (queryParams.to) add("e.scheduled_at <= ?", queryParams.to);
    if (queryParams.search) add("e.title ilike ?", `%${queryParams.search}%`);
    const rows = await query<EventRow>(
      `${EVENT_SELECT} where ${conditions.join(" and ")} order by e.scheduled_at asc limit 2000`,
      params
    );
    const filtered = filterEvents(rows.map(toEventDTO), {
      currencies: queryParams.currency, impacts: queryParams.impact,
      from: queryParams.from, to: queryParams.to,
      session: queryParams.session, search: queryParams.search
    });
    const total = filtered.length;
    const start = (queryParams.page - 1) * queryParams.pageSize;
    const ingestion = await cachedPublic("ingestion-status", () => ingestionStatus())
      .catch(() => [] as Awaited<ReturnType<typeof ingestionStatus>>);
    const result = {
      data: filtered.slice(start, start + queryParams.pageSize),
      pagination: {
        page: queryParams.page, pageSize: queryParams.pageSize, total,
        totalPages: Math.max(1, Math.ceil(total / queryParams.pageSize))
      },
      ingestion,
      stale: ingestion.some((s) => s.stale)
    };
    cache.set(cacheKey, result);
    return result;
    } catch (error) {
      const stale = cache.getStale<object>(cacheKey);
      if (stale) return stale;
      throw error;
    }
  });

  app.get("/api/v1/events/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const row = await queryOne<EventRow>(`${EVENT_SELECT} where e.id = $1`, [id]);
    if (!row) return fail(reply, 404, "NOT_FOUND", "Event not found");
    return { data: toEventDTO(row) };
  });

  app.get("/api/v1/events/:id/history", async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const event = await queryOne<{ indicator_id: string | null; related_pair: string | null }>(
      `select e.indicator_id, i.related_pair from public.events e
       left join public.indicators i on i.id = e.indicator_id where e.id = $1`, [id]
    );
    if (!event) return fail(reply, 404, "NOT_FOUND", "Event not found");
    if (!event.indicator_id) return { data: [], relatedPair: "", priceFeedConfigured };
    const observations = await query<{ period: string; period_start: string; value: string }>(
      `select period, period_start::text as period_start, value from public.indicator_observations
       where indicator_id = $1 order by period_start asc limit 120`,
      [event.indicator_id]
    );
    const forecasts = await query<{ reference_period: string; forecast: string | null; price_reaction_pips: string | null }>(
      `select reference_period, forecast, price_reaction_pips from public.events
       where indicator_id = $1 and reference_period is not null`,
      [event.indicator_id]
    );
    const byPeriod = new Map(forecasts.map((f) => [f.reference_period, f]));
    return {
      data: observations.map((o) => ({
        period: o.period,
        periodStart: String(o.period_start).slice(0, 10),
        value: Number(o.value),
        forecast: num(byPeriod.get(o.period)?.forecast ?? null),
        priceReactionPips: priceFeedConfigured
          ? num(byPeriod.get(o.period)?.price_reaction_pips ?? null) : null
      })),
      relatedPair: event.related_pair ?? "",
      priceFeedConfigured
    };
  });

  type IndicatorRow = {
    slug: string; name: string; currency_code: string; impact: string; unit: string;
    frequency: string; related_pair: string; description: string; why_it_matters: string;
    source_name: string; source_url: string;
  };
  const indicatorColumns = `slug, name, currency_code, impact, unit, frequency, related_pair,
               description, why_it_matters, source_name, source_url`;
  const toIndicatorDTO = (row: IndicatorRow): IndicatorDTO => ({
    slug: row.slug, name: row.name, currency: row.currency_code as IndicatorDTO["currency"],
    impact: row.impact as IndicatorDTO["impact"], unit: row.unit, frequency: row.frequency,
    relatedPair: row.related_pair, description: row.description,
    whyItMatters: row.why_it_matters, sourceName: row.source_name, sourceUrl: row.source_url
  });

  app.get("/api/v1/indicators", async () =>
    cachedPublic("indicators", async () => {
      const rows = await query<IndicatorRow>(
        `select ${indicatorColumns} from public.indicators order by currency_code, name`);
      return { data: rows.map(toIndicatorDTO) };
    }));

  app.get("/api/v1/indicators/:slug", async (request, reply) => {
    const { slug } = z.object({ slug: z.string().max(120) }).parse(request.params);
    const row = await queryOne<IndicatorRow>(
      `select ${indicatorColumns} from public.indicators where slug = $1`, [slug]);
    if (!row) return fail(reply, 404, "NOT_FOUND", "Indicator not found");
    return { data: toIndicatorDTO(row) };
  });


  app.get("/api/v1/indicators/:slug/history", async (request, reply) => {
    const { slug } = z.object({ slug: z.string().max(120) }).parse(request.params);
    // One query instead of two: homepage renders six of these cards in
    // parallel, and every extra query competes for the small pooler budget.
    const result = await cachedPublic(`indicator-history:${slug}`, async () => {
      const rows = await query<{
        slug: string; name: string; currency_code: string; unit: string; source_name: string;
        period: string | null; period_start: string | null; value: string | null;
      }>(
        `select i.slug, i.name, i.currency_code, i.unit, i.source_name,
                o.period, o.period_start::text as period_start, o.value::text as value
         from public.indicators i
         left join public.indicator_observations o on o.indicator_id = i.id
         where i.slug = $1 order by o.period_start asc limit 240`, [slug]);
      const indicator = rows[0];
      if (!indicator) return null;
      return {
        data: rows
          .filter((row) => row.period !== null && row.period_start !== null && row.value !== null)
          .map((row) => ({
            period: row.period as string,
            periodStart: String(row.period_start).slice(0, 10),
            value: Number(row.value), forecast: null, priceReactionPips: null
          })),
        indicator: {
          slug: indicator.slug, name: indicator.name,
          currency: indicator.currency_code, unit: indicator.unit,
          sourceName: indicator.source_name
        }
      };
    });
    if (!result) return fail(reply, 404, "NOT_FOUND", "Indicator not found");
    return result;
  });

  app.get("/api/v1/news", async (request) => {
    const queryParams = z.object({
      currency: currencySchema.optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20)
    }).parse(request.query);
    return cachedPublic(`news:${JSON.stringify(queryParams)}`, async () => {
      const where = queryParams.currency
        ? "where status = 'published' and $1 = any(currencies)" : "where status = 'published'";
      const params = queryParams.currency ? [queryParams.currency] : [];
      // Single query with window count instead of a second count query.
      const rows = await query<NewsRow & { total_count: string }>(
        `select id, title, summary, body, source_name, source_url, image_url, currencies, published_at,
                count(*) over ()::text as total_count
         from public.news_items ${where} order by published_at desc limit $${params.length + 1} offset $${params.length + 2}`,
        [...params, queryParams.pageSize, (queryParams.page - 1) * queryParams.pageSize]
      );
      return {
        data: rows.map(toNewsDTO),
        pagination: {
          page: queryParams.page, pageSize: queryParams.pageSize,
          total: Number(rows[0]?.total_count ?? 0)
        }
      };
    });
  });

  // Daily educational bias from ECB reference rates + Fed H.10 (see
  // signals.ts for licences/methodology). Empty data stays empty.
  app.get("/api/v1/signals", async () => {
    const { signals, strength, errors, at } = await getDailySignals(config.INGESTION_USER_AGENT);
    return {
      data: signals,
      currencyStrength: strength,
      generatedAt: new Date(at).toISOString(),
      errors,
      disclaimer: "Educational rule-based bias from daily reference rates, not financial advice. "
        + "Reference rates are not live tradable prices. No profit is promised or implied."
    };
  });

  // Central-bank policy-rate board from stored official observations.
  app.get("/api/v1/central-bank-rates", async () => {
    const slugs = ["us-federal-funds-rate", "eu-deposit-facility-rate", "gb-bank-rate",
      "jp-policy-rate", "au-cash-rate", "nz-ocr", "ca-policy-rate", "ch-policy-rate"];
    const rows = await query<{
      slug: string; name: string; currency_code: string; source_name: string;
      value: string | null; period: string | null; previous_value: string | null;
    }>(
      `select i.slug, i.name, i.currency_code, i.source_name,
              latest.value::text as value, latest.period,
              prev.value::text as previous_value
       from public.indicators i
       left join lateral (
         select value, period from public.indicator_observations
         where indicator_id = i.id order by period_start desc limit 1
       ) latest on true
       left join lateral (
         select value from public.indicator_observations
         where indicator_id = i.id order by period_start desc offset 1 limit 1
       ) prev on true
       where i.slug = any($1)`, [slugs]
    ).catch(() => []);
    const bySlug = new Map(rows.map((r) => [r.slug, r]));
    return {
      data: slugs.map((slug) => {
        const row = bySlug.get(slug);
        return {
          slug,
          name: row?.name ?? slug,
          currency: row?.currency_code ?? slug.slice(0, 2).toUpperCase(),
          rate: row?.value != null ? Number(row.value) : null,
          previousRate: row?.previous_value != null ? Number(row.previous_value) : null,
          period: row?.period ?? null,
          sourceName: row?.source_name ?? ""
        };
      })
    };
  });

  // ---------------------------------------------------------- Authenticated
  app.get("/api/v1/me", async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return fail(reply, 401, "UNAUTHORIZED", "Sign in required");
    await ensureProfile(user).catch(() => undefined);
    return { data: user };
  });

  app.get("/api/v1/watchlist", async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return fail(reply, 401, "UNAUTHORIZED", "Sign in required");
    const rows = await query<EventRow>(
      `${EVENT_SELECT} join public.watchlist_items w on w.event_id = e.id
       where w.user_id = $1 order by e.scheduled_at asc`, [user.id]
    );
    return { data: rows.map(toEventDTO) };
  });

  app.post("/api/v1/watchlist", async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return fail(reply, 401, "UNAUTHORIZED", "Sign in required");
    const body = z.object({ eventId: z.string().uuid() }).parse(request.body);
    const event = await queryOne("select id from public.events where id = $1", [body.eventId]);
    if (!event) return fail(reply, 404, "NOT_FOUND", "Event not found");
    await query(
      "insert into public.watchlist_items (user_id, event_id) values ($1, $2) on conflict do nothing",
      [user.id, body.eventId]
    );
    return reply.code(201).send({ data: body });
  });

  app.delete("/api/v1/watchlist", async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return fail(reply, 401, "UNAUTHORIZED", "Sign in required");
    const body = z.object({ eventId: z.string().uuid() }).parse(request.body);
    await query("delete from public.watchlist_items where user_id = $1 and event_id = $2",
      [user.id, body.eventId]);
    return reply.code(204).send();
  });

  app.get("/api/v1/alerts", async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return fail(reply, 401, "UNAUTHORIZED", "Sign in required");
    const row = await queryOne<{ enabled: boolean; minutes_before: number; impacts: string[]; currencies: string[] }>(
      "select enabled, minutes_before, impacts, currencies from public.alert_preferences where user_id = $1",
      [user.id]
    );
    const data: AlertPreferenceDTO = row
      ? {
          enabled: row.enabled, minutesBefore: row.minutes_before,
          impacts: row.impacts as AlertPreferenceDTO["impacts"],
          currencies: row.currencies as AlertPreferenceDTO["currencies"]
        }
      : { enabled: false, minutesBefore: 15, impacts: ["HIGH"], currencies: [] };
    return { data };
  });

  app.put("/api/v1/alerts", async (request, reply) => {
    const user = await currentUser(request);
    if (!user) return fail(reply, 401, "UNAUTHORIZED", "Sign in required");
    const body = alertBodySchema.parse(request.body);
    await query(
      `insert into public.alert_preferences (user_id, enabled, minutes_before, impacts, currencies, updated_at)
       values ($1, $2, $3, $4, $5, now())
       on conflict (user_id) do update set enabled = excluded.enabled,
         minutes_before = excluded.minutes_before, impacts = excluded.impacts,
         currencies = excluded.currencies, updated_at = now()`,
      [user.id, body.enabled, body.minutesBefore, body.impacts, body.currencies]
    );
    return { data: body };
  });

  // ------------------------------------------------------------------ Admin
  async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<AuthUser | null> {
    const user = await currentUser(request);
    if (!user) {
      fail(reply, 401, "UNAUTHORIZED", "Sign in required");
      return null;
    }
    if (!isAdmin(user)) {
      fail(reply, 403, "FORBIDDEN", "Admin role required");
      return null;
    }
    return user;
  }

  // Admin A-to-Z: overview, ingestion, managers, users, system (admin.ts).
  registerAdminRoutes(app, {
    requireAdmin,
    clearCache: () => cache.clear(),
    providerNames: providers.map((p) => p.name),
    ads: () => {
      const pub = publicConfig();
      return {
        adsEnabled: pub.adsEnabled,
        adNetwork: pub.adNetwork,
        zonesConfigured: Object.fromEntries(
          Object.entries(pub.adsterraZones).map(([key, value]) => [key, value !== null])
        ),
        adsenseConfigured: pub.adsenseClientId !== null
      };
    }
  });

  app.post("/api/v1/admin/events", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const body = adminEventSchema.parse(request.body);
    const row = await queryOne<{ id: string }>(
      `insert into public.events
         (external_uid, indicator_id, title, currency_code, impact, scheduled_at,
          reference_period, actual, forecast, forecast_source, previous, unit,
          status, source_name, source_url, created_by)
       values ('manual:' || gen_random_uuid()::text,
               (select id from public.indicators where slug = $1),
               $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
               case when $7::numeric is not null then 'released' else 'scheduled' end,
               $12, $13, $14)
       returning id`,
      [body.indicatorSlug ?? null, body.title, body.currency, body.impact, body.scheduledAt,
       body.referencePeriod ?? null, body.actual ?? null, body.forecast ?? null,
       body.forecastSource ?? (body.forecast != null ? "Manual forecast (admin)" : null),
       body.previous ?? null, body.unit, body.sourceName, body.sourceUrl ?? null, user.id]
    );
    cache.clear();
    return reply.code(201).send({ data: { id: row?.id } });
  });

  app.put("/api/v1/admin/events/:id", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = adminEventSchema.parse(request.body);
    const row = await queryOne<{ id: string }>(
      `update public.events set
         indicator_id = (select id from public.indicators where slug = $2),
         title = $3, currency_code = $4, impact = $5, scheduled_at = $6,
         reference_period = $7, actual = $8, forecast = $9,
         forecast_source = $10, previous = $11, unit = $12,
         status = case when $8::numeric is not null then 'released' else 'scheduled' end,
         source_name = $13, source_url = $14
       where id = $1 returning id`,
      [id, body.indicatorSlug ?? null, body.title, body.currency, body.impact, body.scheduledAt,
       body.referencePeriod ?? null, body.actual ?? null, body.forecast ?? null,
       body.forecastSource ?? (body.forecast != null ? "Manual forecast (admin)" : null),
       body.previous ?? null, body.unit, body.sourceName, body.sourceUrl ?? null]
    );
    if (!row) return fail(reply, 404, "NOT_FOUND", "Event not found");
    cache.clear();
    return { data: { id: row.id } };
  });

  app.delete("/api/v1/admin/events/:id", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await query("delete from public.events where id = $1", [id]);
    cache.clear();
    return reply.code(204).send();
  });

  app.post("/api/v1/admin/news", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const body = adminNewsSchema.parse(request.body);
    const row = await queryOne<{ id: string }>(
      `insert into public.news_items
         (external_uid, title, summary, body, source_name, source_url, image_url,
          cloudinary_public_id, currencies, status, published_at, created_by)
       values ('manual:' || gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       returning id`,
      [body.title, body.summary, body.body, body.sourceName, body.sourceUrl ?? null,
       body.imageUrl ?? null, body.cloudinaryPublicId ?? null, body.currencies,
       body.status, body.publishedAt, user.id]
    );
    cache.clear();
    return reply.code(201).send({ data: { id: row?.id } });
  });

  app.put("/api/v1/admin/news/:id", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = adminNewsSchema.parse(request.body);
    const row = await queryOne<{ id: string }>(
      `update public.news_items set title = $2, summary = $3, body = $4, source_name = $5,
         source_url = $6, image_url = $7, cloudinary_public_id = $8, currencies = $9,
         status = $10, published_at = $11
       where id = $1 returning id`,
      [id, body.title, body.summary, body.body, body.sourceName, body.sourceUrl ?? null,
       body.imageUrl ?? null, body.cloudinaryPublicId ?? null, body.currencies,
       body.status, body.publishedAt]
    );
    if (!row) return fail(reply, 404, "NOT_FOUND", "News item not found");
    cache.clear();
    return { data: { id: row.id } };
  });

  app.delete("/api/v1/admin/news/:id", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await query("delete from public.news_items where id = $1", [id]);
    cache.clear();
    return reply.code(204).send();
  });

  app.post("/api/v1/admin/uploads/sign", async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    if (!cloudinaryConfigured) {
      return fail(reply, 503, "NOT_CONFIGURED", "Cloudinary is not configured on the server");
    }
    const body = z.object({
      contentType: z.string().max(100),
      sizeBytes: z.number().int().positive()
    }).parse(request.body);
    try {
      return { data: signUpload(body) };
    } catch (error) {
      return fail(reply, 400, "VALIDATION_ERROR", error instanceof Error ? error.message : "Invalid upload");
    }
  });

  app.post("/api/v1/admin/refresh", {
    config: { rateLimit: { max: 5, timeWindow: "1 minute" } }
  }, async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    const results = await runAllIngestion(providers, repository, cache);
    return { data: results };
  });

  // Vercel Cron (or any scheduler) triggers ingestion. Vercel sends
  // Authorization: Bearer $CRON_SECRET when CRON_SECRET is set.
  app.get("/api/v1/cron/ingest", async (request, reply) => {
    if (!config.CRON_SECRET) return fail(reply, 503, "CRON_NOT_CONFIGURED", "CRON_SECRET is not set");
    if (request.headers.authorization !== `Bearer ${config.CRON_SECRET}`) {
      return fail(reply, 401, "UNAUTHORIZED", "Invalid cron secret");
    }
    const results = await runAllIngestion(providers, repository, cache);
    return { data: results };
  });

  // ------------------------------------------------------- SEO / static app
  const clientDist = resolve(process.cwd(), config.CLIENT_DIST_PATH);
  const indexHtmlPath = resolve(clientDist, "index.html");
  const escapeHtml = (text: string) => text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const siteBase = () => config.SITE_URL.replace(/\/$/, "");

  // Dynamic robots.txt so the Sitemap line is an absolute URL on whatever
  // domain SITE_URL points at (a relative Sitemap line is ignored).
  app.get("/robots.txt", async (_request, reply) => reply.type("text/plain").send(
    `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\n\nSitemap: ${siteBase()}/sitemap.xml\n`
  ));

  // RSS feed of published news (official headlines + original articles,
  // always with source). Lets readers/aggregators follow the site without
  // any account or third-party posting.
  app.get("/feed.xml", async (_request, reply) => {
    const base = siteBase();
    const rows = await query<NewsRow>(
      `select id, title, summary, body, source_name, source_url, image_url, currencies, published_at
       from public.news_items where status = 'published' order by published_at desc limit 50`
    ).catch(() => [] as NewsRow[]);
    const items = rows.map((row) => {
      const link = row.source_url || `${base}/news`;
      const description = [row.summary, `Source: ${row.source_name}`].filter(Boolean).join(" — ");
      return "    <item>\n"
        + `      <title>${escapeHtml(row.title)}</title>\n`
        + `      <link>${escapeHtml(link)}</link>\n`
        + `      <guid isPermaLink="false">${escapeHtml(row.id)}</guid>\n`
        + `      <pubDate>${new Date(row.published_at).toUTCString()}</pubDate>\n`
        + `      <description>${escapeHtml(description)}</description>\n`
        + "    </item>";
    }).join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n`
      + `<rss version="2.0"><channel>\n`
      + `  <title>Meridian FX — Market News</title>\n`
      + `  <link>${base}/news</link>\n`
      + `  <description>Official central-bank headlines and original Meridian FX articles, always with source and link.</description>\n`
      + `  <language>en</language>\n`
      + (items ? `${items}\n` : "")
      + `</channel></rss>\n`;
    return reply.header("cache-control", "public, max-age=900")
      .type("application/rss+xml").send(xml);
  });

  app.get("/sitemap.xml", async (_request, reply) => {
    const base = siteBase();
    const today = new Date().toISOString().slice(0, 10);
    const urls: Array<{ path: string; lastmod?: string; changefreq?: string }> = [
      { path: "/", lastmod: today, changefreq: "daily" },
      { path: "/news", lastmod: today, changefreq: "daily" },
      { path: "/signals", lastmod: today, changefreq: "daily" },
      { path: "/markets", lastmod: today, changefreq: "daily" },
      { path: "/indicators", changefreq: "weekly" },
      { path: "/learn", changefreq: "weekly" },
      { path: "/about" }, { path: "/privacy" }, { path: "/terms" },
      { path: "/contact" }, { path: "/disclaimer" }
    ];
    const indicators = await query<{ slug: string }>("select slug from public.indicators").catch(() => []);
    const events = await query<{ id: string; scheduled_at: string }>(
      "select id, scheduled_at from public.events where status <> 'cancelled' order by scheduled_at desc limit 500"
    ).catch(() => []);
    for (const i of indicators) urls.push({ path: `/indicators/${i.slug}`, changefreq: "weekly" });
    for (const e of events) urls.push({ path: `/events/${e.id}`, lastmod: String(e.scheduled_at).slice(0, 10) });
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
      + urls.map((u) => `  <url><loc>${base}${u.path}</loc>`
        + (u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : "")
        + (u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : "")
        + `</url>`).join("\n")
      + "\n</urlset>\n";
    return reply.type("application/xml").send(xml);
  });

  if (existsSync(clientDist)) {
    await app.register(fastifyStatic, { root: clientDist, wildcard: false, index: false });

    const renderShell = (title: string, description: string, bodyHtml: string, jsonLd?: object, path = "/") => {
      const base = siteBase();
      const canonical = `${base}${path}`;
      let html = readFileSync(indexHtmlPath, "utf8");
      html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
      html = html.replace(
        /<meta name="description" content="[^"]*" \/>/,
        `<meta name="description" content="${escapeHtml(description)}" />`
      );
      // Replace the static OG tags from index.html with page-specific ones.
      html = html.replace(/<meta property="og:[^"]*" content="[^"]*" \/>\n?/g, "");
      const head = `<link rel="canonical" href="${escapeHtml(canonical)}" />`
        + `<meta property="og:title" content="${escapeHtml(title)}" />`
        + `<meta property="og:description" content="${escapeHtml(description)}" />`
        + `<meta property="og:type" content="website" />`
        + `<meta property="og:url" content="${escapeHtml(canonical)}" />`
        + `<meta property="og:image" content="${base}/og-image.svg" />`
        + `<meta name="twitter:title" content="${escapeHtml(title)}" />`
        + `<meta name="twitter:description" content="${escapeHtml(description)}" />`
        + `<link rel="alternate" type="application/rss+xml" title="Meridian FX Market News" href="${base}/feed.xml" />`
        + (config.GOOGLE_SITE_VERIFICATION
          ? `<meta name="google-site-verification" content="${escapeHtml(config.GOOGLE_SITE_VERIFICATION)}" />` : "")
        + (jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : "");
      html = html.replace("</head>", `${head}</head>`);
      html = html.replace('<div id="root"></div>', `<div id="root"></div><noscript>${bodyHtml}</noscript>`);
      return html;
    };

    // Server-rendered (prerendered shell + content) indexable event pages.
    app.get("/events/:id", async (request, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const row = await queryOne<EventRow>(`${EVENT_SELECT} where e.id = $1`, [id]).catch(() => null);
      if (!row) return reply.type("text/html").send(renderShell(
        "Event not found — Meridian FX", "This economic event could not be found.",
        "<h1>Event not found</h1>"));
      const event = toEventDTO(row);
      const title = `${event.currency} ${event.title} — Meridian FX`;
      const description = `${event.title} (${event.currency}, ${event.impact.toLowerCase()} impact) `
        + `scheduled ${event.scheduledAt}. Actual, forecast and previous values with source attribution.`;
      const body = `<h1>${escapeHtml(event.currency)} ${escapeHtml(event.title)}</h1>`
        + `<p>${escapeHtml(event.description)}</p>`
        + `<p>Scheduled (UTC): ${escapeHtml(event.scheduledAt)}</p>`
        + `<p>Actual: ${event.actual ?? "—"} · Forecast: ${event.forecast ?? "—"} · Previous: ${event.previous ?? "—"}</p>`
        + `<p>Source: ${escapeHtml(event.sourceName)}</p>`;
      return reply.type("text/html").send(renderShell(title, description, body, {
        "@context": "https://schema.org", "@type": "Event", name: event.title,
        startDate: event.scheduledAt
      }, `/events/${event.id}`));
    });

    app.get("/indicators/:slug", async (request, reply) => {
      const { slug } = z.object({ slug: z.string().max(120) }).parse(request.params);
      const row = await queryOne<{
        name: string; currency_code: string; description: string; why_it_matters: string; source_name: string;
      }>("select name, currency_code, description, why_it_matters, source_name from public.indicators where slug = $1",
        [slug]).catch(() => null);
      if (!row) return reply.type("text/html").send(renderShell(
        "Indicator not found — Meridian FX", "This indicator could not be found.",
        "<h1>Indicator not found</h1>"));
      const title = `${row.currency_code} ${row.name} — Meridian FX`;
      const body = `<h1>${escapeHtml(row.currency_code)} ${escapeHtml(row.name)}</h1>`
        + `<p>${escapeHtml(row.description)}</p><p>${escapeHtml(row.why_it_matters)}</p>`
        + `<p>Source: ${escapeHtml(row.source_name)}</p>`;
      return reply.type("text/html").send(renderShell(title, row.description, body, undefined, `/indicators/${slug}`));
    });

    // Indexable shells for the content sections (meta/OG + noscript summary).
    const sectionPages: Record<string, { title: string; description: string; body: string }> = {
      "/": {
        title: "Meridian FX — Forex Economic Calendar & Market News",
        description: "Forex economic calendar with actual, forecast and previous values from official sources, daily educational signals, currency strength, central-bank rates and market news for USD, EUR, GBP, JPY, AUD, NZD, CAD, CHF and CNY.",
        body: "<h1>Meridian FX — Forex Economic Calendar</h1><p>High-impact economic events with actual, forecast and previous values, attributed to official sources (BLS, Eurostat, ECB, Bank of England, Bank of Canada, BIS). Daily educational signals, market overview and original guides. Missing values show as — and are never invented.</p>"
      },
      "/news": {
        title: "Market News — Meridian FX",
        description: "Public forex market news from official central-bank and statistical releases, plus original Meridian FX articles, always with source and link.",
        body: "<h1>Market News</h1><p>Public forex market news from official central-bank and statistical releases, plus original Meridian FX articles, always with source attribution and a link to the original release. Subscribe via the RSS feed at /feed.xml.</p>"
      },
      "/indicators": {
        title: "Economic Indicators — Meridian FX",
        description: "Original explanations of 31 forex economic indicators across 9 currencies: what they measure, why they matter, and their official source.",
        body: "<h1>Economic Indicators</h1><p>What each indicator measures, why traders watch it, and which official source publishes it.</p>"
      },
      "/signals": {
        title: "Daily Signals — Educational Market Bias — Meridian FX",
        description: "Transparent rule-based daily bias for the US dollar index and major forex pairs from ECB reference rates and the Federal Reserve H.10 index. Educational, not financial advice.",
        body: "<h1>Daily Signals</h1><p>Mechanical trend, momentum and RSI bias from official daily reference rates (ECB and Federal Reserve Board H.10), with methodology, invalidation and sources. Educational only, not financial advice.</p>"
      },
      "/markets": {
        title: "Market Overview — Currency Strength & Central Bank Rates — Meridian FX",
        description: "Currency strength from ECB reference rates and the central-bank policy-rate board from official sources.",
        body: "<h1>Market Overview</h1><p>Currency strength over the last five ECB fixings and central-bank policy rates from official sources. Missing values show as — and are never invented.</p>"
      },
      "/learn": {
        title: "Learn — Forex Guides & FAQ — Meridian FX",
        description: "Original public guides: reading the economic calendar, moving averages, RSI, central bank rates, order flow, ICT/SMC market structure (BOS, CHoCH, fake breaks) and risk basics.",
        body: "<h1>Learn</h1><p>Original plain-English public forex guides and FAQ by Meridian FX, covering the economic calendar, moving averages, RSI and momentum, central-bank rates, order flow, ICT/SMC market structure (BOS, CHoCH and fake breaks), and risk basics. Educational only — not financial advice.</p>"
      }
    };
    for (const [path, page] of Object.entries(sectionPages)) {
      app.get(path, async (_request, reply) =>
        reply.header("cache-control", "no-cache").type("text/html").send(renderShell(page.title, page.description, page.body,
          path === "/" ? { "@context": "https://schema.org", "@type": "WebSite", name: "Meridian FX", url: `${siteBase()}/` } : undefined, path)));
    }

    app.get("/*", async (request, reply) => {
      if (request.url.startsWith("/api/")) return fail(reply, 404, "NOT_FOUND", "Route not found");
      return reply.type("text/html").send(readFileSync(indexHtmlPath, "utf8"));
    });
  } else {
    app.setNotFoundHandler((_request, reply) => fail(reply, 404, "NOT_FOUND", "Route not found"));
  }

  return app;
}

let ingestionInFlight = false;
let lastIngestionTrigger = 0;
/**
 * Start ingestion if not already running and not triggered recently.
 * Container instances can freeze between requests, so timers/background
 * boot work alone may never progress; real traffic keeps the instance
 * awake while ingestion runs. Throttled + in-flight guarded.
 */
export function maybeTriggerIngestion(log: (message: string) => void, force = false): void {
  const throttleMs = Math.max(5, config.INGESTION_INTERVAL_MINUTES) * 60 * 1000;
  if (ingestionInFlight) return;
  if (!force && Date.now() - lastIngestionTrigger < throttleMs) return;
  ingestionInFlight = true;
  lastIngestionTrigger = Date.now();
  void runAllIngestion(providers, repository, cache)
    .then((results) => {
      for (const result of results) log(`Ingestion ${result.provider}: ${result.status} (${result.recordsProcessed})`);
    })
    .catch((error: unknown) => log(`Ingestion run failed: ${error instanceof Error ? error.message : "unknown"}`))
    .finally(() => { ingestionInFlight = false; });
}

export function startScheduler(log: (message: string) => void): NodeJS.Timeout {
  const run = () => maybeTriggerIngestion(log, true);
  const timer = setInterval(run, config.INGESTION_INTERVAL_MINUTES * 60 * 1000);
  timer.unref();
  return timer;
}
