import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 Proxy (formerly middleware).
 *
 * Single responsibility: keep the Supabase Auth session fresh. It refreshes an
 * expired access token and writes the rotated auth cookies back to the response
 * using the canonical @supabase/ssr cookie dance.
 *
 * It intentionally performs NO redirects and NO authorisation decisions:
 *   - guests can read public content exactly as before;
 *   - every Server Action / page / RPC still authenticates and authorises via
 *     the RLS-enforcing cookie client and database policies.
 * Keeping this proxy refresh-only means a proxy/cookie issue can never lock
 * anyone out of the app.
 *
 * Note: this file is intentionally self-contained (it reads env directly)
 * because Proxy may be bundled separately from the application graph.
 */

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

function hasValidEnv(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_URL.includes("your-dev-project-ref") &&
      !SUPABASE_ANON_KEY.includes("your-dev-anon-public-key")
  );
}

export async function proxy(request: NextRequest) {
  // Always start from a pass-through response that forwards request headers.
  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  // In local preview without Supabase configured there is nothing to refresh.
  if (!hasValidEnv()) return response;

  const supabase = createServerClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        // Reflect cookies on the incoming request for downstream server code...
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        // ...and on the outgoing response so the browser stores them.
        response = NextResponse.next({
          request: { headers: request.headers },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // getUser() validates the token with the Auth server and triggers a refresh
  // (persisted via setAll) when the access token has expired. Never let an Auth
  // outage/network error throw out of the proxy and 500 every route — the page
  // and RLS layer still enforce access.
  try {
    await supabase.auth.getUser();
  } catch {
    // Keep the pass-through response with any cookies already set.
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Run on all app routes and Server Action POSTs, but skip static assets,
     * image optimisation, the auth callback (it manages its own code exchange
     * cookies), and common static files.
     */
    "/((?!_next/static|_next/image|auth/callback|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf)$).*)",
  ],
};
