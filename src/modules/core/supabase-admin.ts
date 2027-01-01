import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client backed by the secret service-role key.
 *
 * SECURITY RULES
 * --------------
 * - Never import this module from a Client Component, a hook, or any file that
 *   also ships to the browser. The key has no `NEXT_PUBLIC_` prefix, so it is
 *   never inlined into a client bundle; the runtime window guard is a backstop.
 * - The service role BYPASSES RLS. Every caller must first authenticate the
 *   acting user (via the normal cookie client) and must never trust a user id
 *   supplied by the client for a destructive operation.
 * - Prefer the RLS-enforcing `createSupabaseServerClient()` for all ordinary
 *   reads/writes. Use this only for operations the database cannot perform as
 *   the logged-in user (for example Supabase Auth admin deletion).
 *
 * Returns `null` when the secret is not configured so optional admin features
 * can degrade safely instead of crashing the app.
 */

let cachedClient: SupabaseClient | null | undefined;

export function getSupabaseAdminClient(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error(
      "supabase-admin is server-only and must never be imported in the browser."
    );
  }

  if (cachedClient !== undefined) return cachedClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (
    !url ||
    !serviceRoleKey ||
    serviceRoleKey.includes("your-dev-service-role-key")
  ) {
    cachedClient = null;
    return null;
  }

  cachedClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return cachedClient;
}

/**
 * Full `auth.users` erasure is destructive and, because content tables use
 * `ON DELETE CASCADE` to `auth.users`, is only safe AFTER retained content has
 * been reassigned to a retention sentinel (see migration
 * `0022_account_identity_erasure.sql`).
 *
 * The destructive path is therefore gated by THREE environment values so it
 * can never fire by accident:
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - ACCOUNT_ERASURE_ENABLED=true
 *   - ACCOUNT_ERASURE_SENTINEL_USER_ID=<uuid of the "Deleted student" auth user>
 */
export function getAccountErasureConfig(): {
  enabled: boolean;
  sentinelUserId: string | null;
} {
  const enabled =
    process.env.ACCOUNT_ERASURE_ENABLED?.trim().toLowerCase() === "true";
  const sentinelUserId =
    process.env.ACCOUNT_ERASURE_SENTINEL_USER_ID?.trim() || null;

  return { enabled, sentinelUserId };
}
