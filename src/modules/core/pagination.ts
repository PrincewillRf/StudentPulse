/**
 * Small, dependency-free pagination helpers shared by list services.
 *
 * The feed uses keyset cursors (see feed-service). The other directories
 * (places, complaints, ...) use simple offset paging at pilot scale, so these
 * helpers keep page sizes bounded and the "has more" calculation consistent.
 */

/** Sensible default page size for offset-paged directories. */
export const DEFAULT_PAGE_LIMIT = 50;

/** Hard upper bound so a client can never request an unbounded result set. */
export const MAX_PAGE_LIMIT = 200;

/** Pilot list caps that existed as magic numbers in the services. */
export const LIST_LIMITS = {
  placesDirectory: 120,
  complaintsPublic: 100,
  complaintsMine: 100,
} as const;

/**
 * Clamps a caller-supplied page size to a positive integer within
 * `[1, max]`. Returns `fallback` for missing/invalid values.
 */
export function clampLimit(
  raw: number | null | undefined,
  fallback: number = DEFAULT_PAGE_LIMIT,
  max: number = MAX_PAGE_LIMIT
): number {
  const safeFallback = Math.min(Math.max(1, Math.floor(fallback)), max);
  if (raw === null || raw === undefined || Number.isNaN(raw)) return safeFallback;
  const n = Math.floor(raw);
  if (!Number.isFinite(n) || n <= 0) return safeFallback;
  return Math.min(n, max);
}

/** Clamps an offset to a non-negative integer. */
export function clampOffset(raw: number | null | undefined): number {
  if (raw === null || raw === undefined || Number.isNaN(raw)) return 0;
  const n = Math.floor(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

/** Converts a 1-based page number + page size to a row offset. */
export function pageToOffset(page: number, pageSize: number): number {
  const p = Number.isFinite(page) && page > 1 ? Math.floor(page) : 1;
  const size = Math.max(1, Math.floor(pageSize));
  return (p - 1) * size;
}

/**
 * Whether another page exists. Fetching `limit + 1` rows and trimming to
 * `limit` lets the caller pass the raw fetched count here.
 */
export function hasMorePage(rawFetchedCount: number, limit: number): boolean {
  return rawFetchedCount > limit;
}
