import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { getSupabasePublicEnv } from "./config";

/**
 * Server-side Supabase client for Server Components, Server Actions,
 * and Route Handlers. Uses the public anon key with user session cookies
 * so Postgres RLS policies always enforce the caller's permissions.
 */
export async function createSupabaseServerClient() {
  const env = getSupabasePublicEnv();
  if (!env) return null;

  // Mark request-time IO so Next.js 16 Cache Components never flags Date.now()
  // inside Supabase Auth's JWT/cookie handling during prerender.
  await io();
  const cookieStore = await cookies();

  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server Components cannot mutate cookies directly; middleware/actions handle writes.
        }
      },
    },
  });
}
