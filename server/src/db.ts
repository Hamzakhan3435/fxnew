import pg from "pg";
import { config } from "./config.js";

/**
 * Direct Postgres access to the Supabase database. This connection uses the
 * database role from DATABASE_URL (server-only secret) and therefore bypasses
 * RLS; every route enforces authentication/authorization before using it.
 * RLS policies in the migration protect direct Data API (anon/authenticated)
 * access from browsers.
 */
export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  // Small pool: Supabase session-pooler connections are limited, and several
  // container instances may run at once. A large pool exhausts the pooler
  // (XX000) during parallel ingestion.
  max: 2,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 10_000,
  ssl: config.DATABASE_URL.includes("supabase.co") || config.DATABASE_URL.includes("sslmode=require")
    ? { rejectUnauthorized: false }
    : undefined
});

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
      if (!isTransientDbError(error) || attempt === attempts - 1) throw error;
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
  // A single transient pooler failure previously surfaced to visitors as
  // "Internal server error" on individual homepage cards/news pages while
  // neighbouring requests succeeded. Retrying reads briefly rides it out.
  // One retry only: under pooler saturation (EMAXCONNSESSION, pool_size 15
  // in session mode) aggressive retries add to the congestion.
  return isReadQuery(text) ? retryTransient(run, 2, [600]) : run();
}

export async function queryOne<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}
