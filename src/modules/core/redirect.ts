/**
 * Sanitizes post-login redirect paths to prevent open-redirect attacks.
 * Allows only relative in-app paths starting with a single "/".
 */
export function sanitizeReturnPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/";

  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return "/";
  // Block protocol-relative URLs like "//evil.com" and backslash tricks like "/\evil.com".
  if (trimmed.startsWith("//") || trimmed.includes("\\")) return "/";
  // Block ASCII control characters (CR/LF/tab/null) to avoid header injection.
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return "/";

  try {
    // Parse against a dummy same-origin base and ensure origin never shifts.
    const parsed = new URL(trimmed, "https://studentpulse.local");
    if (parsed.origin !== "https://studentpulse.local") return "/";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

/**
 * Builds a login or sign-up link that returns the user to their current screen.
 */
export function buildAuthLink(
  target: "/login" | "/signup",
  returnTo: string | null | undefined
): string {
  const safePath = sanitizeReturnPath(returnTo);
  if (safePath === "/") return target;
  return `${target}?next=${encodeURIComponent(safePath)}`;
}
