/**
 * Shared PWA constants and registration policy.
 *
 * The worker itself lives in `public/sw.js` (served verbatim at `/sw.js`).
 * Keep CACHE_NAME / OFFLINE_PATH / PRECACHE_URLS in sync with that file;
 * `pwa.test.ts` asserts the contract so the two cannot drift apart.
 */

export const SERVICE_WORKER_PATH = "/sw.js";
export const OFFLINE_PATH = "/offline";

/** Bump when the worker or precache contents change. */
export const PWA_CACHE_NAME = "studentpulse-v1";

/** Same-origin public assets that are safe to precache. Never add private routes. */
export const PWA_PRECACHE_URLS: readonly string[] = [
  OFFLINE_PATH,
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];

export interface ServiceWorkerSupport {
  isProduction: boolean;
  hasServiceWorker: boolean;
  isSecureContext: boolean;
}

/**
 * Registration is production-only (dev/HMR must never be cached) and requires
 * the Service Worker API in a secure context (https or localhost).
 */
export function shouldRegisterServiceWorker(support: ServiceWorkerSupport): boolean {
  return support.isProduction && support.hasServiceWorker && support.isSecureContext;
}

/**
 * Mirrors the runtime cache rule in `public/sw.js`: only hashed Next build
 * assets and the public precache list are cacheable. Navigations, RSC/API
 * payloads, auth routes and cross-origin (Supabase) requests are never cached.
 */
export function isCacheableStaticPath(pathname: string): boolean {
  if (pathname.startsWith("/_next/static/")) return true;
  return PWA_PRECACHE_URLS.includes(pathname);
}

/** Routes that must always go to the network and are never stored. */
export function isPrivateOrDynamicPath(pathname: string): boolean {
  return (
    pathname.startsWith("/api/") ||
    pathname === "/auth/callback" ||
    pathname.startsWith("/auth/")
  );
}
