import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { sanitizeReturnPath } from "@/modules/core/redirect";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "email",
  "magiclink",
  "recovery",
  "invite",
  "email_change",
]);

/**
 * Handles Supabase email verification and password-reset callback links.
 * Supports both PKCE (`?code=`) and token-hash (`?token_hash=&type=`) links,
 * recovers gracefully when an email scanner or second click already confirmed
 * the account (active session), and sanitizes `next` to block open redirects.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type");
  const errorCode = url.searchParams.get("error_code");
  const nextPath = sanitizeReturnPath(url.searchParams.get("next"));

  const supabase = await createSupabaseServerClient();

  const redirectIfAlreadySignedIn = async (): Promise<NextResponse | null> => {
    if (!supabase) return null;
    try {
      const { data } = await supabase.auth.getUser();
      if (data.user) {
        return NextResponse.redirect(new URL(nextPath, url.origin));
      }
    } catch {
      // Fall through to safe login error redirect.
    }
    return null;
  };

  if (code && supabase) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(nextPath, url.origin));
    }
    const existing = await redirectIfAlreadySignedIn();
    if (existing) return existing;

    const flag =
      error.code === "otp_expired" || errorCode === "otp_expired"
        ? "expired"
        : "link_used_or_invalid";
    return NextResponse.redirect(new URL(`/login?authError=${flag}`, url.origin));
  }

  if (tokenHash && rawType && ALLOWED_OTP_TYPES.has(rawType as EmailOtpType) && supabase) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: rawType as EmailOtpType,
    });
    if (!error) {
      return NextResponse.redirect(new URL(nextPath, url.origin));
    }
    const existing = await redirectIfAlreadySignedIn();
    if (existing) return existing;

    const flag =
      error.code === "otp_expired" || errorCode === "otp_expired"
        ? "expired"
        : "link_used_or_invalid";
    return NextResponse.redirect(new URL(`/login?authError=${flag}`, url.origin));
  }

  // Map known Supabase link errors to a safe static flag — never reflect raw
  // query-string error descriptions back into the UI.
  if (errorCode === "otp_expired") {
    const existing = await redirectIfAlreadySignedIn();
    if (existing) return existing;
    return NextResponse.redirect(new URL("/login?authError=expired", url.origin));
  }

  if (errorCode) {
    const existing = await redirectIfAlreadySignedIn();
    if (existing) return existing;
    return NextResponse.redirect(new URL("/login?authError=invalid", url.origin));
  }

  // If the user hits /auth/callback with no params while already signed in, send them onward.
  const existing = await redirectIfAlreadySignedIn();
  if (existing) return existing;

  return NextResponse.redirect(new URL("/login", url.origin));
}
