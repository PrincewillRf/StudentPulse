import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  OFFLINE_PATH,
  PWA_CACHE_NAME,
  PWA_PRECACHE_URLS,
  SERVICE_WORKER_PATH,
  isCacheableStaticPath,
  isPrivateOrDynamicPath,
  shouldRegisterServiceWorker,
} from "./pwa";
import manifest from "../../app/manifest";

const REPO_ROOT = path.resolve(__dirname, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("service worker registration policy", () => {
  it("registers only in production secure contexts with SW support", () => {
    expect(
      shouldRegisterServiceWorker({
        isProduction: true,
        hasServiceWorker: true,
        isSecureContext: true,
      })
    ).toBe(true);
    expect(
      shouldRegisterServiceWorker({
        isProduction: false,
        hasServiceWorker: true,
        isSecureContext: true,
      })
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        isProduction: true,
        hasServiceWorker: false,
        isSecureContext: true,
      })
    ).toBe(false);
    expect(
      shouldRegisterServiceWorker({
        isProduction: true,
        hasServiceWorker: true,
        isSecureContext: false,
      })
    ).toBe(false);
  });

  it("registers /sw.js at root scope on load without cache fallback for the script", () => {
    const component = readRepoFile(
      "src/modules/core/components/ServiceWorkerRegister.tsx"
    );
    expect(component).toContain("shouldRegisterServiceWorker");
    expect(component).toContain("SERVICE_WORKER_PATH");
    expect(component).toContain('scope: "/"');
    expect(component).toContain('updateViaCache: "none"');

    const layout = readRepoFile("src/app/layout.tsx");
    expect(layout).toContain("<ServiceWorkerRegister />");
  });
});

describe("cacheability rules", () => {
  it("caches only hashed build assets and the public precache list", () => {
    expect(isCacheableStaticPath("/_next/static/chunks/abc.js")).toBe(true);
    expect(isCacheableStaticPath("/manifest.webmanifest")).toBe(true);
    expect(isCacheableStaticPath(OFFLINE_PATH)).toBe(true);
    expect(isCacheableStaticPath("/icon-512.png")).toBe(true);

    expect(isCacheableStaticPath("/")).toBe(false);
    expect(isCacheableStaticPath("/me")).toBe(false);
    expect(isCacheableStaticPath("/admin")).toBe(false);
    expect(isCacheableStaticPath("/messages")).toBe(false);
    expect(isCacheableStaticPath("/posts/123")).toBe(false);
  });

  it("never treats API or auth routes as static", () => {
    expect(isPrivateOrDynamicPath("/api/feed")).toBe(true);
    expect(isPrivateOrDynamicPath("/auth/callback")).toBe(true);
    expect(isPrivateOrDynamicPath("/me")).toBe(false);
    expect(SERVICE_WORKER_PATH).toBe("/sw.js");
  });

  it("precaches only public URLs", () => {
    for (const url of PWA_PRECACHE_URLS) {
      expect(url.startsWith("/")).toBe(true);
      expect(isPrivateOrDynamicPath(url)).toBe(false);
      expect(url).not.toMatch(/^\/me\b|^\/admin|^\/moderator|^\/messages|^\/notifications/);
    }
    expect(PWA_PRECACHE_URLS).toContain(OFFLINE_PATH);
  });
});

describe("public/sw.js privacy-first contract", () => {
  const sw = readRepoFile("public/sw.js");

  it("stays in sync with the shared TS constants", () => {
    expect(sw).toContain(`const CACHE_NAME = "${PWA_CACHE_NAME}";`);
    expect(sw).toContain(`const OFFLINE_URL = "${OFFLINE_PATH}";`);
    for (const url of PWA_PRECACHE_URLS) {
      expect(sw, `sw.js should precache ${url}`).toContain(`"${url}"`);
    }
  });

  it("bypasses non-GET, cross-origin, API/auth and RSC requests", () => {
    expect(sw).toContain('request.method !== "GET"');
    expect(sw).toContain("url.origin !== self.location.origin");
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('url.pathname.startsWith("/auth/")');
    expect(sw).toContain('request.headers.has("RSC")');
    expect(sw).toContain('url.searchParams.has("_rsc")');
    expect(sw).toContain('request.headers.has("range")');
  });

  it("is network-first for navigations and never stores navigation HTML", () => {
    expect(sw).toContain('request.mode === "navigate"');
    expect(sw).toContain("cache.match(OFFLINE_URL");
    const navStart = sw.indexOf('request.mode === "navigate"');
    const navEnd = sw.indexOf("isCacheableStatic(url)", navStart);
    expect(navStart).toBeGreaterThanOrEqual(0);
    expect(navEnd).toBeGreaterThan(navStart);
    const navBlock = sw.slice(navStart, navEnd);
    expect(navBlock).not.toContain("cache.put");
    expect(navBlock).not.toContain("cache.add");
  });

  it("cleans up stale caches and claims clients on activate", () => {
    expect(sw).toContain('addEventListener("install"');
    expect(sw).toContain('addEventListener("activate"');
    expect(sw).toContain("caches");
    expect(sw).toContain(".keys()");
    expect(sw).toContain("self.clients.claim()");
    expect(sw).toContain("self.skipWaiting()");
  });
});

describe("offline fallback, manifest and headers", () => {
  it("serves a data-free offline page", () => {
    const page = readRepoFile("src/app/offline/page.tsx");
    expect(page).toContain("<BrandHeader />");
    expect(page).toContain("You are offline");
    expect(page).not.toContain("createSupabaseServerClient");
    expect(page).not.toContain("fetchMy");
    expect(page).not.toContain("profiles_profiles");
  });

  it("keeps a stable installable manifest identity", () => {
    const m = manifest();
    expect(m.id).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.icons?.length).toBeGreaterThanOrEqual(2);
  });

  it("allows the worker/manifest in CSP and revalidates /sw.js", () => {
    const config = readRepoFile("next.config.ts");
    expect(config).toContain('["manifest-src", "\'self\'"]');
    expect(config).toContain('["worker-src", "\'self\'"]');
    expect(config).toContain('source: "/sw.js"');
    expect(config).toContain("must-revalidate");
    expect(config).toContain("Service-Worker-Allowed");
  });
});
