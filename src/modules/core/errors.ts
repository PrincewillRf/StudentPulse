/**
 * Maps database/action errors to safe, user-facing messages.
 *
 * The abuse rate-limit triggers (supabase/migrations/0021_abuse_rate_limits.sql)
 * raise SQLSTATE P0001 with a message containing "too quickly". Because P0001
 * is also used by other business-rule exceptions, detection keys off the
 * message text rather than the code alone.
 *
 * Returns a friendly message for a rate-limit rejection, or null for any other
 * error so callers can keep their own contextual fallback.
 */
export function getRateLimitMessage(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const message =
    "message" in error && typeof (error as { message?: unknown }).message === "string"
      ? ((error as { message: string }).message ?? "").toLowerCase()
      : "";

  if (message.includes("too quickly")) {
    return "You're doing that too quickly. Please wait a few minutes and try again.";
  }
  return null;
}
