#!/usr/bin/env node
/**
 * First-load JS budget reporter/checker.
 *
 * Fetches a running production server's route HTML, collects every
 * /_next/static/*.js referenced by <script src> and modulepreload <link>,
 * downloads each chunk and reports its gzip size (a conservative proxy for
 * transfer size; Brotli is usually smaller).
 *
 * This is an upper-bound estimate of first-load JavaScript (it can include
 * prefetched chunks), not the exact Next "First Load JS" number.
 *
 * Usage:
 *   npm run build && npm run start   # in another terminal
 *   node scripts/check-first-load.mjs                 # report only
 *   node scripts/check-first-load.mjs --check         # exit 1 over budget
 *   BASE_URL=http://localhost:3100 node scripts/check-first-load.mjs / /login
 *
 * Env:
 *   BASE_URL     Server origin (default http://localhost:3000)
 *   BUDGET_KB    Per-route gzip JS budget (default 150)
 */

const args = process.argv.slice(2);
const check = args.includes("--check");
const routes = args.filter((a) => !a.startsWith("--"));
const BASE_URL = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const BUDGET_KB = Number(process.env.BUDGET_KB || 150);
const ROUTES = routes.length ? routes : ["/", "/login"];

const { gzipSync } = await import("node:zlib");

const chunkSizeCache = new Map();

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function getChunkGzipSize(pathOrUrl) {
  const url = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `${BASE_URL}${pathOrUrl}`;
  if (chunkSizeCache.has(url)) return chunkSizeCache.get(url);

  const res = await fetch(url, { headers: { "Accept-Encoding": "gzip" } });
  if (!res.ok) throw new Error(`Chunk fetch failed ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // Re-gzip deterministically so the number does not depend on the server's
  // compression negotiation.
  const gz = gzipSync(buf, { level: 9 }).length;
  chunkSizeCache.set(url, gz);
  return gz;
}

function extractChunkPaths(html) {
  const matches = html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.js)"/g);
  return [...new Set([...matches].map((m) => m[1]))];
}

let anyOverBudget = false;

for (const route of ROUTES) {
  const url = `${BASE_URL}${route}`;
  const res = await fetch(url, {
    headers: { Accept: "text/html" },
    redirect: "follow",
  });
  if (!res.ok) {
    console.error(`✗ ${route}: HTTP ${res.status}`);
    anyOverBudget = true;
    continue;
  }
  const html = await res.text();
  const paths = extractChunkPaths(html);

  let total = 0;
  const sized = [];
  for (const p of paths) {
    const size = await getChunkGzipSize(p);
    total += size;
    sized.push({ p, size });
  }
  sized.sort((a, b) => b.size - a.size);

  const over = total > BUDGET_KB * 1024;
  if (over) anyOverBudget = true;

  console.log(
    `\n${over ? "▲" : "✓"} ${route} — ${paths.length} JS chunk(s), ` +
      `${formatKB(total)} gzip total (budget ${BUDGET_KB} KB)`
  );
  for (const c of sized.slice(0, 6)) {
    console.log(`    ${formatKB(c.size).padStart(9)}  ${c.p.split("/").pop()}`);
  }
}

console.log("");
if (check && anyOverBudget) {
  console.error(
    `First-load JS budget of ${BUDGET_KB} KB exceeded for at least one route.`
  );
  process.exit(1);
}
console.log("Report complete.");
