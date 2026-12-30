import {
  providerPayloadSchema,
  type ProviderEvent,
  type ProviderNews,
  type ProviderObservation,
  type ProviderPayload
} from "@meridian/shared";
import { lockPool, query, queryOne } from "./db.js";
import { config } from "./config.js";
import type { EconomicDataProvider } from "./providers.js";
import type { TtlCache } from "./cache.js";

export interface IngestionRepository {
  upsertEvent(event: ProviderEvent): Promise<void>;
  upsertObservation(observation: ProviderObservation): Promise<void>;
  upsertNews(item: ProviderNews): Promise<void>;
  /** Optional bulk paths: one query per chunk instead of per record.
   * Per-record upserts to a remote pooler took minutes and ingestion never
   * finished inside a container request/background window. */
  upsertEvents?(events: ProviderEvent[]): Promise<void>;
  upsertObservations?(observations: ProviderObservation[]): Promise<void>;
  upsertNewsItems?(items: ProviderNews[]): Promise<void>;
  refreshActuals(): Promise<void>;
  log(provider: string, status: "SUCCESS" | "FAILED" | "SKIPPED", message: string, records: number, startedAt: Date): Promise<void>;
}

export class PgIngestionRepository implements IngestionRepository {
  async upsertEvent(event: ProviderEvent): Promise<void> {
    await query(
      `insert into public.events
         (external_uid, indicator_id, title, currency_code, impact, scheduled_at,
          reference_period, actual, forecast, forecast_source, previous, unit,
          status, source_name, source_url)
       values ($1, (select id from public.indicators where slug = $2), $3, $4, $5, $6,
               $7, $8, $9, $10, $11, $12,
               case when $6::timestamptz <= now() and $8::numeric is not null then 'released' else 'scheduled' end,
               $13, $14)
       on conflict (external_uid) do update set
         title = excluded.title,
         scheduled_at = excluded.scheduled_at,
         reference_period = coalesce(excluded.reference_period, public.events.reference_period),
         actual = coalesce(excluded.actual, public.events.actual),
         -- never overwrite an admin-entered forecast with a provider null
         forecast = coalesce(public.events.forecast, excluded.forecast),
         forecast_source = coalesce(public.events.forecast_source, excluded.forecast_source),
         previous = coalesce(excluded.previous, public.events.previous),
         source_name = excluded.source_name,
         source_url = excluded.source_url`,
      [
        event.externalUid, event.indicatorSlug, event.title, event.currency, event.impact,
        event.scheduledAt, event.referencePeriod, event.actual, event.forecast,
        event.forecastSource, event.previous, event.unit, event.sourceName, event.sourceUrl
      ]
    );
  }

  async upsertObservation(observation: ProviderObservation): Promise<void> {
    await query(
      `insert into public.indicator_observations
         (indicator_id, period, period_start, value, source_name, source_url, retrieved_at)
       select id, $2, $3, $4, $5, $6, now() from public.indicators where slug = $1
       on conflict (indicator_id, period) do update set
         value = excluded.value, source_name = excluded.source_name,
         source_url = excluded.source_url, retrieved_at = now()`,
      [observation.indicatorSlug, observation.period, observation.periodStart,
       observation.value, observation.sourceName, observation.sourceUrl]
    );
  }

  async upsertNews(item: ProviderNews): Promise<void> {
    await query(
      `insert into public.news_items
         (external_uid, title, summary, source_name, source_url, currencies, status, published_at)
       values ($1, $2, $3, $4, $5, $6, 'published', $7)
       on conflict (external_uid) do update set
         title = excluded.title, summary = excluded.summary,
         source_name = excluded.source_name, source_url = excluded.source_url`,
      [item.externalUid, item.title, item.summary, item.sourceName, item.sourceUrl,
       item.currencies, item.publishedAt]
    );
  }


  async upsertEvents(events: ProviderEvent[]): Promise<void> {
    for (let i = 0; i < events.length; i += 50) {
      const chunk = events.slice(i, i + 50);
      const params: unknown[] = [];
      const rows = chunk.map((event) => {
        const base = params.length;
        params.push(event.externalUid, event.indicatorSlug, event.title, event.currency,
          event.impact, event.scheduledAt, event.referencePeriod, event.actual,
          event.forecast, event.forecastSource, event.previous, event.unit,
          event.sourceName, event.sourceUrl);
        const ph = (n: number) => `$${base + n}`;
        return `(${ph(1)}, (select id from public.indicators where slug = ${ph(2)}), ${ph(3)}, ${ph(4)}, ${ph(5)}, ${ph(6)}, ${ph(7)}, ${ph(8)}, ${ph(9)}, ${ph(10)}, ${ph(11)}, ${ph(12)}, case when ${ph(6)}::timestamptz <= now() and ${ph(8)}::numeric is not null then 'released' else 'scheduled' end, ${ph(13)}, ${ph(14)})`;
      });
      await query(
        `insert into public.events
           (external_uid, indicator_id, title, currency_code, impact, scheduled_at,
            reference_period, actual, forecast, forecast_source, previous, unit,
            status, source_name, source_url)
         values ${rows.join(",")}
         on conflict (external_uid) do update set
           title = excluded.title, scheduled_at = excluded.scheduled_at,
           reference_period = coalesce(excluded.reference_period, public.events.reference_period),
           actual = coalesce(excluded.actual, public.events.actual),
           forecast = coalesce(public.events.forecast, excluded.forecast),
           forecast_source = coalesce(public.events.forecast_source, excluded.forecast_source),
           previous = coalesce(excluded.previous, public.events.previous),
           source_name = excluded.source_name, source_url = excluded.source_url`,
        params
      );
    }
  }

  async upsertObservations(observations: ProviderObservation[]): Promise<void> {
    for (let i = 0; i < observations.length; i += 100) {
      const chunk = observations.slice(i, i + 100);
      const params: unknown[] = [];
      const rows = chunk.map((o) => {
        const base = params.length;
        params.push(o.indicatorSlug, o.period, o.periodStart, o.value, o.sourceName, o.sourceUrl);
        const ph = (n: number) => `$${base + n}`;
        return `(${ph(1)}, ${ph(2)}, ${ph(3)}, ${ph(4)}, ${ph(5)}, ${ph(6)})`;
      });
      await query(
        `insert into public.indicator_observations
           (indicator_id, period, period_start, value, source_name, source_url, retrieved_at)
         select i.id, v.period, v.period_start::date, v.value::numeric, v.source_name, v.source_url, now()
         from (values ${rows.join(",")}) as v(slug, period, period_start, value, source_name, source_url)
         join public.indicators i on i.slug = v.slug
         on conflict (indicator_id, period) do update set
           value = excluded.value, source_name = excluded.source_name,
           source_url = excluded.source_url, retrieved_at = now()`,
        params
      );
    }
  }

  async upsertNewsItems(items: ProviderNews[]): Promise<void> {
    for (let i = 0; i < items.length; i += 50) {
      const chunk = items.slice(i, i + 50);
      const params: unknown[] = [];
      const rows = chunk.map((item) => {
        const base = params.length;
        params.push(item.externalUid, item.title, item.summary, item.sourceName,
          item.sourceUrl, item.currencies, item.publishedAt);
        const ph = (n: number) => `$${base + n}`;
        return `(${ph(1)}, ${ph(2)}, ${ph(3)}, ${ph(4)}, ${ph(5)}, ${ph(6)}, 'published', ${ph(7)})`;
      });
      await query(
        `insert into public.news_items
           (external_uid, title, summary, source_name, source_url, currencies, status, published_at)
         values ${rows.join(",")}
         on conflict (external_uid) do update set
           title = excluded.title, summary = excluded.summary,
           source_name = excluded.source_name, source_url = excluded.source_url`,
        params
      );
    }
  }

  /** Fill Actual/Previous on calendar events from official observations. */
  async refreshActuals(): Promise<void> {
    await query(
      `update public.events e set actual = o.value, status = 'released'
       from public.indicator_observations o
       where o.indicator_id = e.indicator_id
         and e.reference_period is not null
         and o.period = e.reference_period
         and e.actual is null`
    );
    await query(
      `update public.events e set previous = prior.value
       from public.indicator_observations prior
       where prior.indicator_id = e.indicator_id
         and e.reference_period is not null
         and prior.period_start = (
           select max(o2.period_start) from public.indicator_observations o2
           where o2.indicator_id = e.indicator_id and o2.period < e.reference_period
         )
         and e.previous is null`
    );
    await query(
      `update public.events e set previous = latest.value
       from (
         select distinct on (indicator_id) indicator_id, value
         from public.indicator_observations
         order by indicator_id, period_start desc
       ) latest
       where latest.indicator_id = e.indicator_id
         and e.scheduled_at > now()
         and e.actual is null`
    );
  }

  async log(provider: string, status: "SUCCESS" | "FAILED" | "SKIPPED", message: string, records: number, startedAt: Date): Promise<void> {
    await query(
      `insert into public.ingestion_logs (provider, status, message, records_processed, started_at, finished_at)
       values ($1, $2, $3, $4, $5, now())`,
      [provider, status, message.slice(0, 1000), records, startedAt.toISOString()]
    );
  }
}

export interface IngestionResult {
  provider: string;
  status: "SUCCESS" | "FAILED" | "SKIPPED";
  recordsProcessed: number;
  message: string;
}

/** Fetch -> validate -> normalize (adapter DTOs) -> deduplicated upsert -> log. */
export async function runIngestion(
  provider: EconomicDataProvider,
  repository: IngestionRepository,
  cache?: TtlCache,
  skipRefreshActuals = false
): Promise<IngestionResult> {
  const startedAt = new Date();
  try {
    const raw = await provider.fetchPayload();
    if (raw === null) {
      const message = "Not configured (missing free API key); skipped without fake data";
      await repository.log(provider.name, "SKIPPED", message, 0, startedAt);
      return { provider: provider.name, status: "SKIPPED", recordsProcessed: 0, message };
    }
    const payload: ProviderPayload = providerPayloadSchema.parse(raw);
    if (repository.upsertEvents) await repository.upsertEvents(payload.events);
    else for (const event of payload.events) await repository.upsertEvent(event);
    if (repository.upsertObservations) await repository.upsertObservations(payload.observations);
    else for (const observation of payload.observations) await repository.upsertObservation(observation);
    if (repository.upsertNewsItems) await repository.upsertNewsItems(payload.news);
    else for (const item of payload.news) await repository.upsertNews(item);
    if (!skipRefreshActuals) await repository.refreshActuals();
    const records = payload.events.length + payload.observations.length + payload.news.length;
    // Provider warnings (e.g. schedule feed with zero upcoming releases)
    // must never be swallowed behind a plain SUCCESS.
    const message = payload.warnings.length
      ? `Ingestion completed with warnings: ${payload.warnings.join("; ")}`
      : "Ingestion completed";
    await repository.log(provider.name, "SUCCESS", message, records, startedAt);
    cache?.expireAll();
    return { provider: provider.name, status: "SUCCESS", recordsProcessed: records, message };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown ingestion error";
    await repository.log(provider.name, "FAILED", message, 0, startedAt).catch(() => undefined);
    return {
      provider: provider.name, status: "FAILED", recordsProcessed: 0,
      message: `Provider failed; serving last stored data. ${message}`
    };
  }
}

const PROVIDER_TIMEOUT_MS = 120_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface IngestionLockClient {
  query: <T extends Record<string, unknown>>(text: string) => Promise<{ rows: T[] }>;
  release: (destroy?: boolean) => void;
}

export interface IngestionLock {
  locked: boolean;
  release: () => Promise<void>;
}

/**
 * Cross-instance ingestion lock that is safe in BOTH Supabase pooler
 * modes. The previous session-level pg_try_advisory_lock only works in
 * session mode (port 5432): in transaction mode (port 6543, the mode
 * Supabase recommends for many short-lived serverless/container clients)
 * session state does not survive between transactions, so the lock could
 * be lost or left held by a pooled backend. A transaction-scoped lock
 * (pg_try_advisory_xact_lock) held inside one explicit transaction works
 * in both modes: the pooler pins one backend for the transaction, and
 * rollback releases the lock. The client is destroyed on release so its
 * pooler slot frees immediately instead of idling in the local pool.
 */
export async function acquireIngestionLock(
  connect: () => Promise<IngestionLockClient> =
    () => lockPool.connect() as unknown as Promise<IngestionLockClient>
): Promise<IngestionLock> {
  const client = await connect();
  let released = false;
  const release = async (): Promise<void> => {
    if (released) return;
    released = true;
    await client.query("rollback").catch(() => undefined);
    client.release(true);
  };
  try {
    await client.query("begin");
    const lock = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_xact_lock(727272) as locked");
    if (!lock.rows[0]?.locked) {
      await release();
      return { locked: false, release: async () => undefined };
    }
    return { locked: true, release };
  } catch (error) {
    await release();
    throw error;
  }
}

export async function runAllIngestion(
  providers: EconomicDataProvider[],
  repository: IngestionRepository,
  cache?: TtlCache,
  options: { allowUnguarded?: boolean; acquireLock?: () => Promise<IngestionLock> } = {}
): Promise<IngestionResult[]> {
  // Providers run in parallel: a slow or hanging source must not starve the
  // others (news previously never loaded because it was last in a
  // sequential queue behind a hanging provider).
  // Cross-instance single-flight: many container instances can receive
  // traffic at once, and simultaneous ingestion exhausts the Supabase
  // session pooler (EMAXCONNSESSION, pool_size 15). Only the instance that
  // holds the advisory lock ingests; others skip this round.
  let lock: IngestionLock | null = null;
  try {
    lock = await (options.acquireLock ?? acquireIngestionLock)();
    if (!lock.locked) {
      // Another instance is ingesting. Skip EVERY provider this round —
      // previously "lightweight" schedule providers still wrote to the
      // database from every contending instance, multiplying pooler
      // pressure exactly when the pool was already busy. The lock holder
      // runs the full provider set, schedules included.
      return providers.map((provider) => ({
        provider: provider.name, status: "SKIPPED" as const, recordsProcessed: 0,
        message: "Another instance is already ingesting"
      }));
    }
  } catch {
    lock = null;
    if (!options.allowUnguarded) {
      // The lock connection itself failed — almost always pooler
      // saturation. Proceeding unguarded here made every instance ingest
      // at once and deepened the saturation (live 2026-12-30: health 503
      // for minutes after a deploy). Skip this round instead; stored
      // official data keeps serving and cron/admin will retry.
      return providers.map((provider) => ({
        provider: provider.name, status: "SKIPPED" as const, recordsProcessed: 0,
        message: "Ingestion lock unavailable (database busy); skipped this round"
      }));
    }
  }
  try {
  const queue = [...providers];
  const runOne = async (provider: EconomicDataProvider): Promise<IngestionResult> => {
      try {
        return await withTimeout(
          runIngestion(provider, repository, cache, true), PROVIDER_TIMEOUT_MS, provider.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown ingestion error";
        await repository.log(provider.name, "FAILED", message, 0, new Date()).catch(() => undefined);
        return {
          provider: provider.name, status: "FAILED" as const, recordsProcessed: 0,
          message: `Provider failed; serving last stored data. ${message}`
        };
      }
  };
  const results: IngestionResult[] = [];
  // Cap concurrency at 2 so parallel ingestion cannot exhaust the
  // Supabase session pooler while still preventing provider starvation.
  const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
    for (let provider = queue.shift(); provider; provider = queue.shift()) {
      results.push(await runOne(provider));
    }
  });
  await Promise.allSettled(workers);
  // One Actual/Previous refresh for the whole run instead of per provider.
  await repository.refreshActuals().catch(() => undefined);
  cache?.expireAll();
  return results;
  } finally {
    // Rollback releases the transaction-scoped advisory lock and the
    // client is destroyed, freeing its pooler slot immediately.
    await lock?.release();
  }
}

export async function ingestionStatus(knownProviders: string[] = []): Promise<Array<{
  provider: string; status: string; finishedAt: string | null; stale: boolean; message: string;
}>> {
  const rows = await query<{ provider: string; status: string; message: string; finished_at: Date | null }>(
    `select distinct on (provider) provider, status, message, finished_at
     from public.ingestion_logs order by provider, started_at desc`
  );
  const staleMs = config.STALE_AFTER_HOURS * 60 * 60 * 1000;
  const byProvider = new Map(rows.map((row) => [row.provider, {
    provider: row.provider,
    status: row.status,
    message: row.message,
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    stale: row.status === "FAILED"
      || !row.finished_at
      || Date.now() - new Date(row.finished_at).getTime() > staleMs
  }]));
  // Providers that have never completed a run are shown explicitly instead
  // of silently missing from health/admin.
  for (const name of knownProviders) {
    if (!byProvider.has(name)) {
      byProvider.set(name, {
        provider: name, status: "NOT_RUN", finishedAt: null, stale: true,
        message: "No completed ingestion run recorded yet"
      });
    }
  }
  return [...byProvider.values()].sort((a, b) => a.provider.localeCompare(b.provider));
}

export async function countEvents(): Promise<number> {
  const row = await queryOne<{ count: string }>("select count(*)::text as count from public.events");
  return Number(row?.count ?? 0);
}

/** Upcoming calendar coverage for health/daily checks. */
export async function upcomingEventsSummary(days = 30): Promise<{
  upcomingEvents: number; nextEventAt: string | null; warning: string | null;
}> {
  const row = await queryOne<{ count: string; next_at: Date | null }>(
    `select count(*)::text as count, min(scheduled_at) as next_at
     from public.events
     where status <> 'cancelled' and scheduled_at >= now()
       and scheduled_at <= now() + ($1 || ' days')::interval`,
    [String(days)]
  );
  const upcomingEvents = Number(row?.count ?? 0);
  return {
    upcomingEvents,
    nextEventAt: row?.next_at ? new Date(row.next_at).toISOString() : null,
    warning: upcomingEvents === 0
      ? `NO_UPCOMING_EVENTS: no calendar events scheduled in the next ${days} days`
      : null
  };
}
