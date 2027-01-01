/*
 * StudentPulse service worker (GAP-06).
 *
 * Deliberately minimal and privacy-first:
 * - Precache ONLY public assets (/offline, manifest, icons).
 * - Cache-first ONLY for hashed same-origin /_next/static assets.
 * - Navigations are network-first and fall back to the cached /offline page.
 *   Navigation HTML is NEVER stored (it can be personalised for the signed-in
 *   user and shared devices must not leak it to the next visitor).
 * - Everything else bypasses the worker entirely: non-GET requests, cross-origin
 *   requests (Supabase REST/Storage/Realtime), RSC payloads, API routes and the
 *   auth callback. Server Actions are POSTs, so they are never intercepted.
 *
 * Keep CACHE_NAME / OFFLINE_URL / PRECACHE_URLS in sync with
 * src/modules/core/pwa.ts (asserted by pwa.test.ts).
 */

const CACHE_NAME = "studentpulse-v1";
const CACHE_PREFIX = "studentpulse-";
const OFFLINE_URL = "/offline";
const PRECACHE_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheableStatic(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    PRECACHE_URLS.includes(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only ever handle safe, idempotent reads.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Same-origin only. Supabase (REST/Auth/Storage/Realtime) is cross-origin and
  // always goes straight to the network with the caller's credentials.
  if (url.origin !== self.location.origin) return;

  // Never intercept API routes, the auth callback, or RSC data payloads
  // (client navigation/flight data can contain signed-in user content).
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    request.headers.has("RSC") ||
    url.searchParams.has("_rsc")
  ) {
    return;
  }

  // Range requests (media seeking) must not be served from a whole-file cache entry.
  if (request.headers.has("range")) return;

  // Navigations: network-first, offline page fallback, never stored.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const offline = await cache.match(OFFLINE_URL, { ignoreSearch: true });
        return offline || Response.error();
      })
    );
    return;
  }

  // Hashed build assets + public precache: stale-while-revalidate from cache.
  if (isCacheableStatic(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request, { ignoreSearch: true });
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              event.waitUntil(cache.put(request, response.clone()));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })()
    );
  }
});
