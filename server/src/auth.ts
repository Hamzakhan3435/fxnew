import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { config } from "./config.js";
import { queryOne } from "./db.js";

export interface AuthUser {
  id: string;
  email: string | null;
  role: "user" | "admin";
}

let serviceClient: SupabaseClient | null = null;

function getServiceClient(): SupabaseClient {
  if (!serviceClient) {
    const key = config.SUPABASE_SERVICE_ROLE_KEY ?? config.SUPABASE_ANON_KEY;
    if (!config.SUPABASE_URL) throw new Error("SUPABASE_URL is not configured");
    if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) is not configured");
    serviceClient = createClient(config.SUPABASE_URL, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return serviceClient;
}

/** Role resolution: app_metadata.role wins, then the profiles table. */
export function resolveRole(user: Pick<User, "app_metadata">, profileRole: string | null): "user" | "admin" {
  if (user.app_metadata?.role === "admin" || profileRole === "admin") return "admin";
  return "user";
}

export function isAdmin(user: AuthUser | null): boolean {
  return user?.role === "admin";
}

/**
 * Verify a Supabase access token with the Auth server (getUser revalidates
 * the JWT and reflects revocation). Returns null for missing/invalid tokens.
 */
export async function verifyToken(token: string | null): Promise<AuthUser | null> {
  if (!token) return null;
  let client: SupabaseClient;
  try { client = getServiceClient(); } catch { return null; }
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  const profile = await queryOne<{ role: string }>(
    "select role from public.profiles where id = $1",
    [data.user.id]
  ).catch(() => null);
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    role: resolveRole(data.user, profile?.role ?? null)
  };
}

export function bearerToken(authorization: string | undefined): string | null {
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice("Bearer ".length).trim();
  return token || null;
}

export async function ensureProfile(user: AuthUser): Promise<void> {
  await queryOne(
    `insert into public.profiles (id, email, role) values ($1, $2, $3)
     on conflict (id) do update set email = excluded.email`,
    [user.id, user.email, user.role]
  );
}
