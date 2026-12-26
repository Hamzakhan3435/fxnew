import { createClient } from "@supabase/supabase-js";

// Runtime config served by the API server at /config.js (public values only:
// Supabase URL + publishable/anon key). This makes login work on container
// deployments where VITE_* build-time variables are not available. Local dev
// can still use VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
const runtime = typeof window !== "undefined" ? window.__MERIDIAN_CONFIG__ : undefined;
const url = runtime?.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL;
const anonKey = runtime?.supabaseAnonKey ?? import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anonKey);
export const supabase = supabaseConfigured
  ? createClient(url as string, anonKey as string)
  : null;

export async function accessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
