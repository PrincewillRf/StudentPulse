import { NextResponse } from "next/server";
import { sanitizeReturnPath } from "@/modules/core/redirect";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";

/**
 * Handles Supabase email verification and password-reset callback links.
 * Sanitizes the "next" redirect target to prevent open-redirect attacks.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const nextPath = sanitizeReturnPath(url.searchParams.get("next"));

  if (code) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(new URL(nextPath, url.origin));
      }
    }
  }

  return NextResponse.redirect(new URL("/login", url.origin));
}
