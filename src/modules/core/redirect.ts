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

export const DEFAULT_PRODUCTION_ORIGIN = "https://studentpulse-sooty.vercel.app";

/**
 * Parses a candidate URL or host string and returns its normalized origin
 * (scheme + host + optional port) or null if invalid.
 */
function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\/[^/\s\\?#]+$/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Builds the allowlist of trusted origins for emailed auth links so arbitrary
 * `Origin` / `X-Forwarded-Host` / `Host` headers can never poison reset or
 * confirmation links.
 */
export function getAllowedOrigins(env: {
  siteUrl?: string;
  vercelUrl?: string;
  nodeEnv?: string;
} = {}): string[] {
  const allowed = new Set<string>([DEFAULT_PRODUCTION_ORIGIN]);

  const configuredSite = normalizeOrigin(env.siteUrl);
  if (configuredSite) allowed.add(configuredSite);

  if (env.vercelUrl) {
    const rawVercel = env.vercelUrl.trim().replace(/^https?:\/\//i, "");
    const normalizedVercel = normalizeOrigin(`https://${rawVercel}`);
    if (normalizedVercel) allowed.add(normalizedVercel);
  }

  const isDev = env.nodeEnv !== "production";
  if (isDev) {
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }

  return Array.from(allowed);
}

/**
 * Pure origin selector: checks candidate request headers against the trusted
 * allowlist, falling back to the configured site URL or official origin.
 */
export function selectTrustedOrigin(
  input: {
    originHeader?: string | null;
    forwardedHost?: string | null;
    host?: string | null;
    forwardedProto?: string | null;
  },
  env: {
    siteUrl?: string;
    vercelUrl?: string;
    nodeEnv?: string;
  } = {}
): string {
  const isDev = env.nodeEnv !== "production";
  const allowlist = new Set(getAllowedOrigins(env));

  const fallback =
    normalizeOrigin(env.siteUrl) ??
    (isDev ? "http://localhost:3000" : DEFAULT_PRODUCTION_ORIGIN);

  const candidates: Array<string | null> = [];
  if (input.originHeader) {
    candidates.push(normalizeOrigin(input.originHeader));
  }

  const rawProto = (input.forwardedProto ?? "").split(",")[0]?.trim().toLowerCase();
  const safeProto = rawProto === "http" && isDev ? "http" : "https";

  const rawForwardedHost = (input.forwardedHost ?? "").split(",")[0]?.trim();
  if (rawForwardedHost) {
    candidates.push(normalizeOrigin(`${safeProto}://${rawForwardedHost}`));
    if (isDev && safeProto === "https") {
      candidates.push(normalizeOrigin(`http://${rawForwardedHost}`));
    }
  }

  const rawHost = (input.host ?? "").split(",")[0]?.trim();
  if (rawHost) {
    candidates.push(normalizeOrigin(`${safeProto}://${rawHost}`));
    if (isDev && safeProto === "https") {
      candidates.push(normalizeOrigin(`http://${rawHost}`));
    }
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (allowlist.has(candidate)) return candidate;
    // In local development, allow any localhost/127.0.0.1 port (e.g. 3001).
    if (isDev && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(candidate)) {
      return candidate;
    }
  }

  return fallback;
}

/**
 * Resolves a validated, trusted origin from Next.js request headers for
 * emailed auth callback links.
 */
export function resolveTrustedOrigin(headerStore: {
  get(name: string): string | null;
}): string {
  return selectTrustedOrigin(
    {
      originHeader: headerStore.get("origin"),
      forwardedHost: headerStore.get("x-forwarded-host"),
      host: headerStore.get("host"),
      forwardedProto: headerStore.get("x-forwarded-proto"),
    },
    {
      siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
      vercelUrl: process.env.VERCEL_URL,
      nodeEnv: process.env.NODE_ENV,
    }
  );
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
