import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Content Security Policy.
 *
 * The app loads no third-party scripts, fonts or iframes (system fonts only).
 * Runtime network access is limited to the app origin and Supabase; images may
 * be user-supplied https URLs (Places photos). Inline styles/scripts are
 * required by Next.js/Tailwind's injected bootstrap, so those are allowed while
 * arbitrary external script hosts are not. Dev additionally permits eval/HMR
 * websockets and skips upgrade-insecure-requests over http://localhost.
 *
 * frame-ancestors is only set in production so embedded preview environments
 * (which load the dev server in an iframe) keep working; this mirrors the
 * production-only X-Frame-Options below.
 */
function buildContentSecurityPolicy(): string {
  const scriptSrc = ["'self'", "'unsafe-inline'"];
  if (isDev) scriptSrc.push("'unsafe-eval'");

  const connectSrc = [
    "'self'",
    "https://*.supabase.co",
    "wss://*.supabase.co",
  ];
  if (isDev) connectSrc.push("ws://localhost:*", "http://localhost:*");

  const directives: Array<[string, ...string[]]> = [
    ["default-src", "'self'"],
    ["base-uri", "'self'"],
    ["object-src", "'none'"],
    ["frame-src", "'none'"],
    // blob:/data: for local image previews; explicit Supabase Storage plus
    // https: for user-supplied place/photo URLs (arbitrary https hosts).
    ["img-src", "'self'", "data:", "blob:", "https://*.supabase.co", "https:"],
    ["font-src", "'self'", "data:"],
    ["manifest-src", "'self'"],
    ["worker-src", "'self'"],
    ["style-src", "'self'", "'unsafe-inline'"],
    ["script-src", ...scriptSrc],
    ["connect-src", ...connectSrc],
    ["form-action", "'self'"],
  ];

  // Clickjacking protection only in production (dev previews may be embedded).
  if (!isDev) directives.push(["frame-ancestors", "'none'"]);
  if (!isDev) directives.push(["upgrade-insecure-requests"]);

  return directives
    .map(([name, ...values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

const securityHeaders = [
  // Prevent browsers from guessing MIME types (reduces XSS risk).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Block other sites from embedding StudentPulse in an iframe in production (clickjacking guard).
  // Omitted in development so embedded preview environments can render the app.
  ...(isDev ? [] : [{ key: "X-Frame-Options", value: "DENY" }]),
  // Send only the origin when navigating to external sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Restrict powerful browser APIs we do not use.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  // Defence-in-depth against XSS/data injection and unauthorised origins.
  {
    key: "Content-Security-Policy",
    value: buildContentSecurityPolicy(),
  },
  // Force HTTPS on repeat visits (production only; ignored on http://localhost).
  ...(isDev
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]),
];

const nextConfig: NextConfig = {
  // Required for standalone Node.js container deployments.
  output: "standalone",
  // Hide the X-Powered-By: Next.js header.
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // The worker script must be revalidated so updates/cache fixes land
        // promptly instead of being held back by HTTP caching.
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
