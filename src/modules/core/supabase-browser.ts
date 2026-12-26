import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicEnv } from "./config";

/**
 * Browser-side Supabase client.
 * Returns null when .env.local has not been configured yet so the app
 * can still render safely in guest/preview mode.
 */
export function createSupabaseBrowserClient() {
  const env = getSupabasePublicEnv();
  if (!env) return null;
  return createBrowserClient(env.url, env.anonKey);
}
