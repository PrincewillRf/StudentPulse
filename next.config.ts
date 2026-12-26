import type { NextConfig } from "next";

const securityHeaders = [
  // Prevent browsers from guessing MIME types (reduces XSS risk).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Block other sites from embedding StudentPulse in an iframe (clickjacking guard).
  { key: "X-Frame-Options", value: "DENY" },
  // Send only the origin when navigating to external sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Restrict powerful browser APIs we do not use.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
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
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
