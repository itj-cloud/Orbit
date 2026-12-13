import "server-only";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "../env";
import { serverEnv } from "../env.server";

/**
 * Supabase client with the service key. Bypasses row-level security, so it is only for server jobs
 * that act for no signed-in person (the email worker). Never use it to answer a person's request.
 * Returns null when the key isn't set on this server.
 */
export function createAdminClient(): SupabaseClient | null {
  const key = serverEnv().SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createSupabaseClient(publicEnv().NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
