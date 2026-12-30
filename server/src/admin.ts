import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { currencySchema, impactSchema } from "@meridian/shared";
import { cloudinaryConfigured, config, priceFeedConfigured } from "./config.js";
import { query, queryOne } from "./db.js";
import { ingestionStatus } from "./ingestion.js";
import type { AuthUser } from "./auth.js";

/**
 * Admin A-to-Z read/management APIs. Every route is registered behind the
 * caller's requireAdmin check (server-side role verification). Responses
 * contain real stored data only: counts come from the database, missing
 * values are null, and configuration is reported as booleans — secret
 * values (DATABASE_URL, service-role key, Cloudinary secret, cron secret)
 * are never included.
 */

export interface AdminContext {
  requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<AuthUser | null>;
  clearCache: () => void;
  providerNames: string[];
  ads: () => {
    adsEnabled: boolean;
    adNetwork: string;
    zonesConfigured: Record<string, boolean>;
    adsenseConfigured: boolean;
  };
}

/** Strip credentials/query strings/long tokens from provider error text. */
export function sanitizeMessage(message: string | null | undefined): string {
  if (!message) return "";
  return message
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s/@]+(?::[^\s/@]*)?@/gi, "https://")
    .replace(/([?&][a-z0-9_-]*(?:key|token|secret|password|auth)[a-z0-9_-]*=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[redacted]")
    .slice(0, 300);
}

const csvCell = (value: unknown): string => {
  let text = value === null || value === undefined ? "" : String(value);
  // Neutralise spreadsheet formula injection from stored text fields.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\n") + "\n";
}

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25)
});
const adminEventsQuery = pageSchema.extend({
  search: z.string().max(100).optional(),
  currency: currencySchema.optional(),
  impact: impactSchema.optional(),
  status: z.enum(["scheduled", "released", "cancelled"]).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional()
});
const adminNewsQuery = pageSchema.extend({
  search: z.string().max(100).optional(),
  source: z.string().max(200).optional(),
  currency: currencySchema.optional(),
  status: z.enum(["draft", "published"]).optional()
});
const bulkDeleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200)
});
const indicatorSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  name: z.string().min(1).max(300),
  currency: currencySchema,
  impact: impactSchema,
  unit: z.string().max(30).default(""),
  frequency: z.string().min(1).max(50).default("Monthly"),
  relatedPair: z.string().max(30).default(""),
  description: z.string().min(1).max(5000),
  whyItMatters: z.string().min(1).max(5000),
  sourceName: z.string().min(1).max(200),
  sourceUrl: z.string().url()
});
const roleSchema = z.object({ role: z.enum(["user", "admin"]) });

const numOrNull = (value: string | null): number | null => (value === null ? null : Number(value));
const isoOrNull = (value: Date | string | null): string | null =>
  value === null ? null : new Date(value).toISOString();

function fail(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message } });
}

export function registerAdminRoutes(app: FastifyInstance, ctx: AdminContext): void {
  const mutating = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

  // ------------------------------------------------------------- Overview
  app.get("/api/v1/admin/overview", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const counts = await queryOne<Record<string, string>>(
      `select
         (select count(*) from public.events)::text as events_total,
         (select count(*) from public.events
           where status <> 'cancelled' and scheduled_at >= now())::text as events_upcoming,
         (select count(*) from public.events
           where status <> 'cancelled' and scheduled_at >= now()
             and scheduled_at <= now() + interval '7 days')::text as events_next_7_days,
         (select count(*) from public.news_items)::text as news_total,
         (select count(*) from public.news_items where status = 'published')::text as news_published,
         (select count(*) from public.news_items where status = 'draft')::text as news_drafts,
         (select count(*) from public.indicators)::text as indicators_total,
         (select count(*) from public.currencies)::text as currencies_total,
         (select count(*) from public.indicator_observations)::text as observations_total,
         (select count(*) from auth.users)::text as users_total,
         (select count(*) from public.profiles)::text as profiles_total,
         (select count(*) from public.profiles where role = 'admin')::text as admins_total,
         (select count(*) from public.watchlist_items)::text as watchlist_total,
         (select count(*) from public.alert_preferences where enabled)::text as alerts_enabled`
    );
    const nextEvent = await queryOne<{
      id: string; title: string; currency_code: string; impact: string; scheduled_at: Date;
    }>(
      `select id, title, currency_code, impact, scheduled_at from public.events
       where status <> 'cancelled' and scheduled_at >= now()
       order by scheduled_at asc limit 1`
    );
    const latestNews = await queryOne<{
      id: string; title: string; source_name: string; published_at: Date;
    }>(
      `select id, title, source_name, published_at from public.news_items
       where status = 'published' order by published_at desc limit 1`
    );
    const newsBySource = await query<{ source_name: string; count: string }>(
      `select source_name, count(*)::text as count from public.news_items
       group by source_name order by count(*) desc, source_name asc limit 20`
    );
    const ingestion = await ingestionStatus(ctx.providerNames).catch(() => []);
    const n = (key: string) => Number(counts?.[key] ?? 0);
    return {
      data: {
        generatedAt: new Date().toISOString(),
        database: "ok",
        stale: ingestion.some((s) => s.stale),
        events: {
          total: n("events_total"), upcoming: n("events_upcoming"),
          next7Days: n("events_next_7_days"),
          next: nextEvent ? {
            id: nextEvent.id, title: nextEvent.title, currency: nextEvent.currency_code,
            impact: nextEvent.impact, scheduledAt: isoOrNull(nextEvent.scheduled_at)
          } : null
        },
        news: {
          total: n("news_total"), published: n("news_published"), drafts: n("news_drafts"),
          latest: latestNews ? {
            id: latestNews.id, title: latestNews.title, sourceName: latestNews.source_name,
            publishedAt: isoOrNull(latestNews.published_at)
          } : null,
          bySource: newsBySource.map((row) => ({ sourceName: row.source_name, count: Number(row.count) }))
        },
        indicators: { total: n("indicators_total"), observations: n("observations_total") },
        currencies: { total: n("currencies_total") },
        users: { total: n("users_total"), profiles: n("profiles_total"), admins: n("admins_total") },
        engagement: { watchlistItems: n("watchlist_total"), alertsEnabled: n("alerts_enabled") },
        ingestion: ingestion.map((s) => ({ ...s, message: sanitizeMessage(s.message) })),
        ads: ctx.ads()
      }
    };
  });

  // ------------------------------------------------------------ Ingestion
  app.get("/api/v1/admin/ingestion", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const { limit } = z.object({
      limit: z.coerce.number().int().min(1).max(200).default(50)
    }).parse(request.query);
    const providers = await ingestionStatus(ctx.providerNames).catch(() => []);
    const logs = await query<{
      id: string; provider: string; status: string; message: string;
      records_processed: number; started_at: Date; finished_at: Date | null;
    }>(
      `select id, provider, status, message, records_processed, started_at, finished_at
       from public.ingestion_logs order by started_at desc limit $1`, [limit]
    );
    return {
      data: {
        stale: providers.some((s) => s.stale),
        providers: providers.map((s) => ({ ...s, message: sanitizeMessage(s.message) })),
        logs: logs.map((log) => ({
          id: log.id, provider: log.provider, status: log.status,
          message: sanitizeMessage(log.message),
          recordsProcessed: log.records_processed,
          startedAt: isoOrNull(log.started_at), finishedAt: isoOrNull(log.finished_at)
        }))
      }
    };
  });

  // --------------------------------------------------------------- Events
  const eventFilters = (q: z.infer<typeof adminEventsQuery>) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const add = (condition: string, value: unknown) => {
      params.push(value);
      conditions.push(condition.replace("?", `$${params.length}`));
    };
    if (q.search) add("e.title ilike ?", `%${q.search}%`);
    if (q.currency) add("e.currency_code = ?", q.currency);
    if (q.impact) add("e.impact = ?", q.impact);
    if (q.status) add("e.status = ?", q.status);
    if (q.from) add("e.scheduled_at >= ?", q.from);
    if (q.to) add("e.scheduled_at <= ?", q.to);
    return { where: conditions.length ? `where ${conditions.join(" and ")}` : "", params };
  };
  const ADMIN_EVENT_SELECT = `
    select e.id, e.title, e.currency_code, e.impact, e.scheduled_at, e.reference_period,
           e.actual, e.forecast, e.forecast_source, e.previous, e.unit, e.status,
           e.source_name, e.source_url, i.slug as indicator_slug, e.external_uid,
           e.created_at, e.updated_at
    from public.events e left join public.indicators i on i.id = e.indicator_id`;
  type AdminEventRow = {
    id: string; title: string; currency_code: string; impact: string; scheduled_at: Date;
    reference_period: string | null; actual: string | null; forecast: string | null;
    forecast_source: string | null; previous: string | null; unit: string; status: string;
    source_name: string; source_url: string | null; indicator_slug: string | null;
    external_uid: string; created_at: Date; updated_at: Date;
  };
  const toAdminEvent = (row: AdminEventRow) => ({
    id: row.id, title: row.title, currency: row.currency_code, impact: row.impact,
    scheduledAt: isoOrNull(row.scheduled_at), referencePeriod: row.reference_period,
    actual: numOrNull(row.actual), forecast: numOrNull(row.forecast),
    forecastSource: row.forecast_source, previous: numOrNull(row.previous),
    unit: row.unit, status: row.status, sourceName: row.source_name,
    sourceUrl: row.source_url, indicatorSlug: row.indicator_slug,
    origin: row.external_uid.startsWith("manual:") ? "manual" : "official",
    createdAt: isoOrNull(row.created_at), updatedAt: isoOrNull(row.updated_at)
  });

  app.get("/api/v1/admin/events", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const q = adminEventsQuery.parse(request.query);
    const { where, params } = eventFilters(q);
    const rows = await query<AdminEventRow & { total_count: string }>(
      `${ADMIN_EVENT_SELECT.replace("select e.id,", "select count(*) over ()::text as total_count, e.id,")}
       ${where} order by e.scheduled_at desc
       limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize]
    );
    const total = Number(rows[0]?.total_count ?? 0);
    return {
      data: rows.map(toAdminEvent),
      pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) }
    };
  });

  app.get("/api/v1/admin/events/export.csv", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const q = adminEventsQuery.omit({ page: true, pageSize: true }).parse(request.query);
    const { where, params } = eventFilters({ ...q, page: 1, pageSize: 25 });
    const rows = await query<AdminEventRow>(
      `${ADMIN_EVENT_SELECT} ${where} order by e.scheduled_at asc limit 5000`, params);
    const csv = toCsv(
      ["id", "scheduled_at", "currency", "impact", "title", "reference_period", "actual",
       "forecast", "forecast_source", "previous", "unit", "status", "source_name", "source_url", "indicator_slug"],
      rows.map((row) => {
        const e = toAdminEvent(row);
        return [e.id, e.scheduledAt, e.currency, e.impact, e.title, e.referencePeriod, e.actual,
          e.forecast, e.forecastSource, e.previous, e.unit, e.status, e.sourceName, e.sourceUrl, e.indicatorSlug];
      })
    );
    return reply.header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="meridian-events.csv"').send(csv);
  });

  app.post("/api/v1/admin/events/bulk-delete", mutating, async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const body = bulkDeleteSchema.parse(request.body);
    const rows = await query<{ id: string }>(
      "delete from public.events where id = any($1::uuid[]) returning id", [body.ids]);
    ctx.clearCache();
    return { data: { deleted: rows.length } };
  });

  // ----------------------------------------------------------------- News
  const newsFilters = (q: z.infer<typeof adminNewsQuery>) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const add = (condition: string, value: unknown) => {
      params.push(value);
      conditions.push(condition.replace("?", `$${params.length}`));
    };
    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(`(title ilike $${params.length} or summary ilike $${params.length})`);
    }
    if (q.source) add("source_name = ?", q.source);
    if (q.currency) add("? = any(currencies)", q.currency);
    if (q.status) add("status = ?", q.status);
    return { where: conditions.length ? `where ${conditions.join(" and ")}` : "", params };
  };
  type AdminNewsRow = {
    id: string; title: string; summary: string; body: string; source_name: string;
    source_url: string | null; image_url: string | null; cloudinary_public_id: string | null;
    currencies: string[]; status: string; published_at: Date; external_uid: string;
    created_at: Date; updated_at: Date;
  };
  const ADMIN_NEWS_COLUMNS = `id, title, summary, body, source_name, source_url, image_url,
    cloudinary_public_id, currencies, status, published_at, external_uid, created_at, updated_at`;
  const toAdminNews = (row: AdminNewsRow) => ({
    id: row.id, title: row.title, summary: row.summary, body: row.body,
    sourceName: row.source_name, sourceUrl: row.source_url, imageUrl: row.image_url,
    cloudinaryPublicId: row.cloudinary_public_id, currencies: row.currencies,
    status: row.status, publishedAt: isoOrNull(row.published_at),
    origin: row.external_uid.startsWith("manual:") ? "manual" : "official",
    createdAt: isoOrNull(row.created_at), updatedAt: isoOrNull(row.updated_at)
  });

  app.get("/api/v1/admin/news", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const q = adminNewsQuery.parse(request.query);
    const { where, params } = newsFilters(q);
    const rows = await query<AdminNewsRow & { total_count: string }>(
      `select count(*) over ()::text as total_count, ${ADMIN_NEWS_COLUMNS}
       from public.news_items ${where} order by published_at desc
       limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize]
    );
    const sources = await query<{ source_name: string }>(
      "select distinct source_name from public.news_items order by source_name asc");
    const total = Number(rows[0]?.total_count ?? 0);
    return {
      data: rows.map(toAdminNews),
      sources: sources.map((s) => s.source_name),
      pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) }
    };
  });

  app.get("/api/v1/admin/news/export", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const q = adminNewsQuery.omit({ page: true, pageSize: true })
      .extend({ format: z.enum(["csv", "json"]).default("csv") }).parse(request.query);
    const { where, params } = newsFilters({ ...q, page: 1, pageSize: 25 });
    const rows = await query<AdminNewsRow>(
      `select ${ADMIN_NEWS_COLUMNS} from public.news_items ${where}
       order by published_at desc limit 5000`, params);
    const items = rows.map(toAdminNews);
    if (q.format === "json") {
      return reply.header("content-disposition", 'attachment; filename="meridian-news.json"')
        .send({ data: items });
    }
    const csv = toCsv(
      ["id", "published_at", "title", "summary", "source_name", "source_url", "currencies", "status"],
      items.map((item) => [item.id, item.publishedAt, item.title, item.summary, item.sourceName,
        item.sourceUrl, item.currencies.join(" "), item.status])
    );
    return reply.header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="meridian-news.csv"').send(csv);
  });

  app.post("/api/v1/admin/news/bulk-delete", mutating, async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const body = bulkDeleteSchema.parse(request.body);
    const rows = await query<{ id: string }>(
      "delete from public.news_items where id = any($1::uuid[]) returning id", [body.ids]);
    ctx.clearCache();
    return { data: { deleted: rows.length } };
  });

  // ----------------------------------------------------------- Indicators
  type AdminIndicatorRow = {
    id: string; slug: string; name: string; currency_code: string; impact: string;
    unit: string; frequency: string; related_pair: string; description: string;
    why_it_matters: string; source_name: string; source_url: string; provider: string;
    observations_count: string; events_count: string;
    latest_period: string | null; latest_value: string | null; latest_retrieved_at: Date | null;
    updated_at: Date;
  };
  const toAdminIndicator = (row: AdminIndicatorRow) => ({
    id: row.id, slug: row.slug, name: row.name, currency: row.currency_code,
    impact: row.impact, unit: row.unit, frequency: row.frequency,
    relatedPair: row.related_pair, description: row.description,
    whyItMatters: row.why_it_matters, sourceName: row.source_name,
    sourceUrl: row.source_url, provider: row.provider,
    observationsCount: Number(row.observations_count), eventsCount: Number(row.events_count),
    latestPeriod: row.latest_period, latestValue: numOrNull(row.latest_value),
    latestRetrievedAt: isoOrNull(row.latest_retrieved_at), updatedAt: isoOrNull(row.updated_at)
  });
  const INDICATOR_ADMIN_SELECT = `
    select i.id, i.slug, i.name, i.currency_code, i.impact, i.unit, i.frequency,
           i.related_pair, i.description, i.why_it_matters, i.source_name, i.source_url,
           i.provider, i.updated_at,
           (select count(*) from public.indicator_observations o where o.indicator_id = i.id)::text
             as observations_count,
           (select count(*) from public.events e where e.indicator_id = i.id)::text as events_count,
           latest.period as latest_period, latest.value::text as latest_value,
           latest.retrieved_at as latest_retrieved_at
    from public.indicators i
    left join lateral (
      select period, value, retrieved_at from public.indicator_observations
      where indicator_id = i.id order by period_start desc limit 1
    ) latest on true`;

  app.get("/api/v1/admin/indicators", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const q = z.object({
      search: z.string().max(100).optional(), currency: currencySchema.optional()
    }).parse(request.query);
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (q.search) { params.push(`%${q.search}%`); conditions.push(`i.name ilike $${params.length}`); }
    if (q.currency) { params.push(q.currency); conditions.push(`i.currency_code = $${params.length}`); }
    const rows = await query<AdminIndicatorRow>(
      `${INDICATOR_ADMIN_SELECT} ${conditions.length ? `where ${conditions.join(" and ")}` : ""}
       order by i.currency_code, i.name`, params);
    return { data: rows.map(toAdminIndicator) };
  });

  app.post("/api/v1/admin/indicators", mutating, async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const body = indicatorSchema.parse(request.body);
    const existing = await queryOne("select id from public.indicators where slug = $1", [body.slug]);
    if (existing) return fail(reply, 409, "CONFLICT", "An indicator with this slug already exists");
    const row = await queryOne<{ slug: string }>(
      `insert into public.indicators
         (slug, name, currency_code, impact, unit, frequency, related_pair,
          description, why_it_matters, source_name, source_url, provider)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'manual') returning slug`,
      [body.slug, body.name, body.currency, body.impact, body.unit, body.frequency,
       body.relatedPair, body.description, body.whyItMatters, body.sourceName, body.sourceUrl]
    );
    ctx.clearCache();
    return reply.code(201).send({ data: { slug: row?.slug } });
  });

  app.put("/api/v1/admin/indicators/:slug", mutating, async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const { slug } = z.object({ slug: z.string().max(120) }).parse(request.params);
    const body = indicatorSchema.omit({ slug: true }).parse(request.body);
    const row = await queryOne<{ slug: string }>(
      `update public.indicators set name = $2, currency_code = $3, impact = $4, unit = $5,
         frequency = $6, related_pair = $7, description = $8, why_it_matters = $9,
         source_name = $10, source_url = $11
       where slug = $1 returning slug`,
      [slug, body.name, body.currency, body.impact, body.unit, body.frequency,
       body.relatedPair, body.description, body.whyItMatters, body.sourceName, body.sourceUrl]
    );
    if (!row) return fail(reply, 404, "NOT_FOUND", "Indicator not found");
    ctx.clearCache();
    return { data: { slug: row.slug } };
  });

  app.delete("/api/v1/admin/indicators/:slug", mutating, async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const { slug } = z.object({ slug: z.string().max(120) }).parse(request.params);
    const rows = await query<{ slug: string }>(
      "delete from public.indicators where slug = $1 returning slug", [slug]);
    if (!rows.length) return fail(reply, 404, "NOT_FOUND", "Indicator not found");
    ctx.clearCache();
    return reply.code(204).send();
  });

  // ---------------------------------------------------------------- Users
  app.get("/api/v1/admin/users", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const q = pageSchema.extend({ search: z.string().max(100).optional() }).parse(request.query);
    const params: unknown[] = [];
    let where = "";
    if (q.search) { params.push(`%${q.search}%`); where = `where u.email ilike $${params.length}`; }
    // auth.users is read through the server's direct database connection
    // (admin-only route). Only identity/role/status fields are selected —
    // never password hashes or tokens.
    const rows = await query<{
      id: string; email: string | null; display_name: string | null;
      profile_role: string | null; app_role: string | null;
      email_confirmed_at: Date | null; last_sign_in_at: Date | null;
      created_at: Date; watchlist_count: string; total_count: string;
    }>(
      `select count(*) over ()::text as total_count, u.id, u.email, p.display_name,
              p.role as profile_role, u.raw_app_meta_data->>'role' as app_role,
              u.email_confirmed_at, u.last_sign_in_at, u.created_at,
              (select count(*) from public.watchlist_items w where w.user_id = u.id)::text
                as watchlist_count
       from auth.users u left join public.profiles p on p.id = u.id
       ${where} order by u.created_at desc
       limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize]
    );
    const total = Number(rows[0]?.total_count ?? 0);
    return {
      data: rows.map((row) => ({
        id: row.id, email: row.email, displayName: row.display_name,
        role: row.app_role === "admin" || row.profile_role === "admin" ? "admin" : "user",
        emailConfirmed: row.email_confirmed_at !== null,
        lastSignInAt: isoOrNull(row.last_sign_in_at),
        createdAt: isoOrNull(row.created_at),
        watchlistCount: Number(row.watchlist_count)
      })),
      pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) }
    };
  });

  app.put("/api/v1/admin/users/:id/role", mutating, async (request, reply) => {
    const admin = await ctx.requireAdmin(request, reply);
    if (!admin) return reply;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = roleSchema.parse(request.body);
    if (id === admin.id && body.role !== "admin") {
      return fail(reply, 400, "SELF_DEMOTE", "You cannot remove your own admin role");
    }
    const target = await queryOne<{ id: string; email: string | null }>(
      "select id, email from auth.users where id = $1", [id]);
    if (!target) return fail(reply, 404, "NOT_FOUND", "User not found");
    // Keep both role sources in step: profiles.role and app_metadata.role
    // (resolveRole accepts either). Takes effect on the user's next token
    // verification; they may need to sign in again for UI state.
    await query(
      `insert into public.profiles (id, email, role) values ($1, $2, $3)
       on conflict (id) do update set role = excluded.role, email = excluded.email`,
      [id, target.email, body.role]
    );
    await query(
      `update auth.users
       set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
             || jsonb_build_object('role', $2::text)
       where id = $1`,
      [id, body.role]
    );
    return { data: { id, role: body.role } };
  });

  // --------------------------------------------------------------- System
  app.get("/api/v1/admin/system", async (request, reply) => {
    if (!await ctx.requireAdmin(request, reply)) return reply;
    const clientDist = resolve(process.cwd(), config.CLIENT_DIST_PATH);
    const verificationFile = "googledaf9faac405c6443.html";
    let database: string = "ok";
    try { await query("select 1"); } catch { database = "unavailable"; }
    return {
      data: {
        siteUrl: config.SITE_URL,
        nodeEnv: config.NODE_ENV,
        database,
        priceFeedConfigured,
        cloudinaryConfigured,
        // Configured/not-configured booleans only — values never leave server.
        configured: {
          databaseUrl: Boolean(config.DATABASE_URL),
          supabaseUrl: Boolean(config.SUPABASE_URL),
          supabaseAnonKey: Boolean(config.SUPABASE_ANON_KEY),
          supabaseServiceRoleKey: Boolean(config.SUPABASE_SERVICE_ROLE_KEY),
          cloudinary: cloudinaryConfigured,
          cronSecret: Boolean(config.CRON_SECRET),
          beaApiKey: Boolean(config.BEA_API_KEY),
          blsApiKey: Boolean(config.BLS_API_KEY),
          googleSiteVerificationMeta: Boolean(config.GOOGLE_SITE_VERIFICATION)
        },
        ingestion: {
          intervalMinutes: config.INGESTION_INTERVAL_MINUTES,
          staleAfterHours: config.STALE_AFTER_HOURS,
          providers: ctx.providerNames
        },
        ads: ctx.ads(),
        seo: {
          sitemap: "/sitemap.xml", robots: "/robots.txt", feed: "/feed.xml",
          searchConsoleVerificationFile: verificationFile,
          searchConsoleVerificationFilePresent: existsSync(resolve(clientDist, verificationFile))
        },
        version: process.env.npm_package_version ?? null,
        commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? null
      }
    };
  });
}
