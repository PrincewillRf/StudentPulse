import { describe, expect, it } from "vitest";
import {
  computeRepresentativeFare,
  formatFareRangeSummary,
  formatWeeklyDelta,
  getSuggestedVoteAmounts,
  summarizeRouteFares,
  validateFareAmount,
  validateFareComplaintInput,
} from "./fare-utils";
import { DEFAULT_TRANSPORT_ROUTES, type TransportVoteRecord } from "./types";

const NOW = new Date("2026-12-26T12:00:00Z");

function vote(
  id: string,
  routeId: string,
  amountNaira: number,
  daysAgo: number
): TransportVoteRecord {
  return {
    id,
    routeId,
    amountNaira,
    voteDate: "2026-12-26",
    createdAt: new Date(NOW.getTime() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
  };
}

describe("Step 7 fare poll rules (min 5 votes, 7-day window, outlier rejection)", () => {
  it("lists all six EBSU inter-campus routes", () => {
    expect(DEFAULT_TRANSPORT_ROUTES.map((r) => r.id)).toEqual([
      "permsite-ishieke",
      "permsite-presco",
      "permsite-cas",
      "ishieke-presco",
      "ishieke-cas",
      "presco-cas",
    ]);
  });

  it("returns null fare when fewer than 5 votes exist", () => {
    const res = computeRepresentativeFare([500, 500, 500, 500]);
    expect(res.fare).toBeNull();
  });

  it("ignores extreme absurd outlier votes (e.g. ₦9,000 troll vote)", () => {
    const res = computeRepresentativeFare([500, 500, 500, 500, 9000]);
    expect(res.fare).toBe(500);
    expect(res.ignoredOutliers).toBe(1);
    expect(res.outlierValues.has(9000)).toBe(true);
  });

  it("ignores votes older than 7 days for active fare and computes weekly delta", () => {
    const route = DEFAULT_TRANSPORT_ROUTES[0];
    const votes: TransportVoteRecord[] = [
      // This week: 500
      vote("1", route.id, 500, 1),
      vote("2", route.id, 500, 2),
      vote("3", route.id, 500, 3),
      vote("4", route.id, 450, 4),
      vote("5", route.id, 500, 5),
      // Previous week (7..14d): 450
      vote("p1", route.id, 450, 8),
      vote("p2", route.id, 450, 9),
      vote("p3", route.id, 450, 10),
      vote("p4", route.id, 400, 11),
      vote("p5", route.id, 450, 12),
      // Too old (>14d): ignored completely
      vote("o1", route.id, 200, 20),
    ];

    const summary = summarizeRouteFares(route, votes, NOW);
    expect(summary.hasEnoughVotes).toBe(true);
    expect(summary.currentFare).toBe(500);
    expect(summary.previousFare).toBe(450);
    expect(summary.weeklyDelta).toBe(50);
    expect(summary.deltaDirection).toBe("up");
    expect(summary.deltaLabel).toBe("▲ +₦50 up this week");
    expect(summary.voteCount).toBe(5);
  });

  it("formats arrow + words for up, down, and flat deltas", () => {
    expect(formatWeeklyDelta(50).label).toBe("▲ +₦50 up this week");
    expect(formatWeeklyDelta(-100).label).toBe("▼ -₦100 down this week");
    expect(formatWeeklyDelta(0).label).toBe("— No change this week");
    expect(formatWeeklyDelta(null).label).toBeNull();
  });

  it("formats Feed Today bar fare range summary", () => {
    const r0 = DEFAULT_TRANSPORT_ROUTES[0];
    const r1 = DEFAULT_TRANSPORT_ROUTES[1];
    const s0 = summarizeRouteFares(
      r0,
      [500, 500, 500, 500, 500].map((a, i) => vote(`a${i}`, r0.id, a, 1)),
      NOW
    );
    const s1 = summarizeRouteFares(
      r1,
      [350, 350, 350, 350, 350].map((a, i) => vote(`b${i}`, r1.id, a, 1)),
      NOW
    );
    expect(formatFareRangeSummary([s0, s1])).toBe("Fares: ₦350–₦500");
    expect(formatFareRangeSummary([summarizeRouteFares(r0, [], NOW)])).toBe(
      "Fares: not enough votes yet"
    );
  });
});

describe("Step 7 fare & complaint validation", () => {
  it("validates integer Naira fare amounts and suggested buttons", () => {
    expect(validateFareAmount("500").ok).toBe(true);
    expect(validateFareAmount("10").ok).toBe(false);
    expect(validateFareAmount("500.5").ok).toBe(false);
    expect(validateFareAmount("abc").ok).toBe(false);
    expect(getSuggestedVoteAmounts(500)).toEqual([400, 450, 500, 550, 600]);
  });

  it("validates fare complaints with amount charged and note", () => {
    expect(
      validateFareComplaintInput({ amountCharged: 700, note: "Driver charged ₦700 today." }).ok
    ).toBe(true);
    expect(
      validateFareComplaintInput({ amountCharged: 700, note: "hi" }).ok
    ).toBe(false);
    expect(
      validateFareComplaintInput({ amountCharged: 0, note: "Valid description here." }).ok
    ).toBe(false);
  });
});
