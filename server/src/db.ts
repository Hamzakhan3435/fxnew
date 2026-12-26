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
  max: process.env.VERCEL ? 2 : 10,
  ssl: config.DATABASE_URL.includes("supabase.co") || config.DATABASE_URL.includes("sslmode=require")
    ? { rejectUnauthorized: false }
    : undefined
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await pool.query<T>(text, params as never[]);
  return result.rows;
}

export async function queryOne<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}
