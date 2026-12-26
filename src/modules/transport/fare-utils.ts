import {
  FARE_WINDOW_DAYS,
  MAX_FARE_NAIRA,
  MIN_FARE_NAIRA,
  MIN_VOTES_FOR_FARE,
  type FareSpreadBucket,
  type RouteFareSummary,
  type TransportRoute,
  type TransportVoteRecord,
} from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Formats Naira amounts clearly (e.g. 500 -> "₦500", 1200 -> "₦1,200").
 */
export function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

/**
 * Formats weekly change with arrow + words so colour is never the only signal.
 * Example: +50 -> "▲ +₦50 up this week"
 */
export function formatWeeklyDelta(delta: number | null): {
  label: string | null;
  direction: "up" | "down" | "flat" | null;
} {
  if (delta === null) return { label: null, direction: null };
  if (delta > 0) {
    return { label: `▲ +${formatNaira(delta)} up this week`, direction: "up" };
  }
  if (delta < 0) {
    return { label: `▼ -${formatNaira(Math.abs(delta))} down this week`, direction: "down" };
  }
  return { label: "— No change this week", direction: "flat" };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Removes extreme outlier votes using IQR fencing (or ratio fencing when IQR=0,
 * e.g., 4x ₦500 + 1x ₦9,000 -> ₦9,000 is ignored).
 */
export function splitOutliers(amounts: readonly number[]): {
  inliers: number[];
  outliers: number[];
  median: number;
} {
  if (amounts.length === 0) {
    return { inliers: [], outliers: [], median: 0 };
  }

  const sorted = [...amounts].sort((a, b) => a - b);
  const q1 = percentile(sorted, 0.25);
  const med = percentile(sorted, 0.5);
  const q3 = percentile(sorted, 0.75);
  const iqr = q3 - q1;

  let low: number;
  let high: number;

  if (iqr > 0) {
    low = q1 - 1.5 * iqr;
    high = q3 + 1.5 * iqr;
  } else {
    // When most votes agree exactly, reject absurdly low/high spikes.
    low = med * 0.4;
    high = med * 2.5;
  }

  const inliers: number[] = [];
  const outliers: number[] = [];
  for (const val of amounts) {
    if (val < low || val > high) outliers.push(val);
    else inliers.push(val);
  }

  // Defensive fallback: never leave inliers completely empty if data exists.
  if (inliers.length === 0) {
    return { inliers: [...amounts], outliers: [], median: med };
  }

  return { inliers, outliers, median: med };
}

/**
 * Computes the shown fare: most-voted value (mode) after ignoring extreme outliers.
 * Tie-breaker: closest to median, then lower fare.
 */
export function computeRepresentativeFare(amounts: readonly number[]): {
  fare: number | null;
  ignoredOutliers: number;
  outlierValues: Set<number>;
} {
  if (amounts.length < MIN_VOTES_FOR_FARE) {
    return { fare: null, ignoredOutliers: 0, outlierValues: new Set() };
  }

  const { inliers, outliers, median } = splitOutliers(amounts);
  const counts = new Map<number, number>();
  for (const val of inliers) {
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }

  let bestFare = inliers[0];
  let bestCount = -1;
  for (const [val, count] of counts.entries()) {
    if (count > bestCount) {
      bestFare = val;
      bestCount = count;
    } else if (count === bestCount) {
      const distVal = Math.abs(val - median);
      const distBest = Math.abs(bestFare - median);
      if (distVal < distBest || (distVal === distBest && val < bestFare)) {
        bestFare = val;
      }
    }
  }

  return {
    fare: bestFare,
    ignoredOutliers: outliers.length,
    outlierValues: new Set(outliers),
  };
}

/**
 * Computes a complete fare summary for one route using:
 * - Current window: last 7 days (0..7d ago)
 * - Previous window: prior 7 days (7..14d ago) for weekly change arrow + words
 */
export function summarizeRouteFares(
  route: TransportRoute,
  allVotes: readonly TransportVoteRecord[],
  now: Date = new Date()
): RouteFareSummary {
  const nowMs = now.getTime();
  const weekCutoff = nowMs - FARE_WINDOW_DAYS * DAY_MS;
  const twoWeekCutoff = nowMs - FARE_WINDOW_DAYS * 2 * DAY_MS;

  const routeVotes = allVotes.filter((v) => v.routeId === route.id);
  const currentAmounts: number[] = [];
  const previousAmounts: number[] = [];

  for (const v of routeVotes) {
    const ms = new Date(v.createdAt).getTime();
    if (Number.isNaN(ms)) continue;
    if (ms >= weekCutoff) {
      currentAmounts.push(v.amountNaira);
    } else if (ms >= twoWeekCutoff) {
      previousAmounts.push(v.amountNaira);
    }
  }

  const currentResult = computeRepresentativeFare(currentAmounts);
  const previousResult = computeRepresentativeFare(previousAmounts);

  const weeklyDelta =
    currentResult.fare !== null && previousResult.fare !== null
      ? currentResult.fare - previousResult.fare
      : null;
  const deltaFormatted = formatWeeklyDelta(weeklyDelta);

  // Build spread bars sorted ascending by price.
  const bucketCounts = new Map<number, number>();
  for (const amt of currentAmounts) {
    bucketCounts.set(amt, (bucketCounts.get(amt) ?? 0) + 1);
  }
  const spread: FareSpreadBucket[] = Array.from(bucketCounts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([amountNaira, count]) => ({
      amountNaira,
      count,
      isOutlier: currentResult.outlierValues.has(amountNaira),
    }));

  return {
    route,
    currentFare: currentResult.fare,
    voteCount: currentAmounts.length,
    ignoredOutliers: currentResult.ignoredOutliers,
    previousFare: previousResult.fare,
    weeklyDelta,
    deltaLabel: deltaFormatted.label,
    deltaDirection: deltaFormatted.direction,
    spread,
    hasEnoughVotes: currentAmounts.length >= MIN_VOTES_FOR_FARE,
  };
}

/**
 * Formats the fare range string for the Feed "Today" bar.
 */
export function formatFareRangeSummary(
  summaries: readonly RouteFareSummary[]
): string {
  const fares = summaries
    .map((s) => s.currentFare)
    .filter((f): f is number => f !== null);

  if (fares.length === 0) {
    return "Fares: not enough votes yet";
  }

  const min = Math.min(...fares);
  const max = Math.max(...fares);
  if (min === max) {
    return `Fares: ${formatNaira(min)}`;
  }
  return `Fares: ${formatNaira(min)}–${formatNaira(max)}`;
}

export function getSuggestedVoteAmounts(currentFare: number | null): number[] {
  const center = currentFare ?? 500;
  const raw = [center - 100, center - 50, center, center + 50, center + 100];
  return Array.from(
    new Set(
      raw
        .map((v) => Math.max(MIN_FARE_NAIRA, Math.min(MAX_FARE_NAIRA, Math.round(v / 50) * 50)))
    )
  ).sort((a, b) => a - b);
}

/**
 * Returns today's calendar date string in Africa/Lagos (WAT), matching Postgres.
 */
export function getLagosDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function validateFareAmount(raw: string | number):
  | { ok: true; amount: number }
  | { ok: false; message: string } {
  const parsed = typeof raw === "number" ? raw : Number(String(raw).replace(/[,₦\s]/g, ""));
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return { ok: false, message: "Enter a whole Naira amount (e.g. 500)." };
  }
  if (parsed < MIN_FARE_NAIRA || parsed > MAX_FARE_NAIRA) {
    return {
      ok: false,
      message: `Enter a fare between ${formatNaira(MIN_FARE_NAIRA)} and ${formatNaira(MAX_FARE_NAIRA)}.`,
    };
  }
  return { ok: true, amount: parsed };
}

export function validateFareComplaintInput(input: {
  amountCharged: string | number;
  note: string;
}):
  | { ok: true; amountCharged: number; note: string }
  | { ok: false; message: string } {
  const amountCheck = validateFareAmount(input.amountCharged);
  if (!amountCheck.ok) {
    return amountCheck;
  }
  const note = input.note.trim();
  if (note.length < 5) {
    return { ok: false, message: "Describe the fare issue (at least 5 characters)." };
  }
  if (note.length > 400) {
    return { ok: false, message: "Keep your complaint under 400 characters." };
  }
  return { ok: true, amountCharged: amountCheck.amount, note };
}
