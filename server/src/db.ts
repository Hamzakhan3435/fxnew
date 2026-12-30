import pg from "pg";
import { config } from "./config.js";

/**
 * Direct Postgres access to the Supabase database. This connection uses the
 * database role from DATABASE_URL (server-only secret) and therefore bypasses
 * RLS; every route enforces authentication/authorization before using it.
 * RLS policies in the migration protect direct Data API (anon/authenticated)
 * access from browsers.
 */
const poolOptions = {
  connectionString: config.DATABASE_URL,
  // Fail fast and release session-pooler slots quickly. Many short-lived
  // Vercel container instances share Supabase's small session pool; a
  // 10s idle client in every instance kept slots occupied long after the
  // request that opened them had finished (live XX000 saturation).
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 2_000,
  ssl: config.DATABASE_URL.includes("supabase.co") || config.DATABASE_URL.includes("sslmode=require")
    ? { rejectUnauthorized: false }
    : undefined
};

// One connection per instance: the Supabase session pooler allows only
// pool_size 15 clients total, and serverless hosting runs many instances
// at once. With max 2 each instance grabbed two session clients and
// visitor pages errored with EMAXCONNSESSION/XX000 (observed live
// 2026-12-28). Queries queue briefly inside the instance instead.
export const pool = new pg.Pool({ ...poolOptions, max: 1 });

// Ingestion's advisory lock needs its own connection, otherwise holding
// the lock would starve the single query connection. Only an instance
// attempting ingestion ever opens this second connection, and the lock
// client is destroyed on release (see ingestion.ts) so its pooler slot
// is freed immediately instead of idling.
export const lockPool = new pg.Pool({ ...poolOptions, max: 1, idleTimeoutMillis: 1_000 });

/**
 * Transient database failures worth one more attempt: Supabase pooler
 * saturation (XX000 / 53300, observed live while several container instances
 * share the session pooler), server starting up (57P03), and dropped
 * connections. Permanent errors (bad password 28P01, missing table 42P01,
 * constraint violations) are never retried.
 */
const TRANSIENT_DB_CODES = new Set([
  "XX000", "53300", "57P03", "08000", "08001", "08004", "08006",
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE"
]);

export function isTransientDbError(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code === "string" && TRANSIENT_DB_CODES.has(code)) return true;
  const message = error instanceof Error ? error.message : "";
  return /connection terminated|terminating connection|server closed the connection/i.test(message);
}

// Pooler-saturation errors are transient, but retrying them immediately
// only adds more clients to an already-full pool. Public reads fall back
// to the last real cached payload / CDN stale copy instead; the next
// visitor request retries naturally once slots free up.
const SATURATION_DB_CODES = new Set(["XX000", "53300"]);

export function isRetryableDbError(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code === "string" && SATURATION_DB_CODES.has(code)) return false;
  return isTransientDbError(error);
}

/** Only plain reads are retried; writes are never replayed automatically. */
export function isReadQuery(text: string): boolean {
  if (!/^\s*(select|with)\b/i.test(text)) return false;
  return !/\b(insert|update|delete|merge)\b/i.test(text);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function retryTransient<T>(
  run: () => Promise<T>,
  attempts = 3,
  delaysMs: number[] = [250, 750]
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (!isRetryableDbError(error) || attempt === attempts - 1) throw error;
      const base = delaysMs[Math.min(attempt, delaysMs.length - 1)] ?? 500;
      await sleep(base + Math.floor(Math.random() * 150));
    }
  }
  throw lastError;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const run = async () => (await pool.query<T>(text, params as never[])).rows;
  // A single dropped connection previously surfaced to visitors as
  // "Internal server error" on individual homepage cards/news pages while
  // neighbouring requests succeeded. Retrying reads briefly rides that
  // out — but saturation errors (XX000/53300) are never retried, because
  // under EMAXCONNSESSION every retry is another client fighting for the
  // same 15 session-pooler slots.
  return isReadQuery(text) ? retryTransient(run, 2, [600]) : run();
}

export async function queryOne<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}
