import { describe, expect, it } from "vitest";
import {
  applyOptimisticVote,
  canVoteOnNotice,
  getNoticeStatusCopy,
  isNoticeDisputed,
} from "./votes-utils";

describe("Step 5b Confirm & Dispute threshold rules", () => {
  it("flags a notice Disputed immediately when total >= 5, disputes >= 3, and disputes >= confirms", () => {
    // Below 5 total votes
    expect(isNoticeDisputed(1, 3)).toBe(false);
    // 5 total votes, but fewer than 3 disputes
    expect(isNoticeDisputed(3, 2)).toBe(false);
    // Exact boundary: 2 confirms + 3 disputes = 5 total, 3 >= 2 -> Disputed!
    expect(isNoticeDisputed(2, 3)).toBe(true);
    // Tie at 3-3 (6 total, 3 >= 3) -> Disputed!
    expect(isNoticeDisputed(3, 3)).toBe(true);
    // More confirms than disputes (4 confirms vs 3 disputes) -> NOT disputed
    expect(isNoticeDisputed(4, 3)).toBe(false);
  });

  it("returns exact wording for Unverified vs Disputed status lines", () => {
    expect(getNoticeStatusCopy(2, 2)).toEqual({
      label: "Unverified · confirm with your department",
      isDisputed: false,
    });
    expect(getNoticeStatusCopy(2, 3)).toEqual({
      label: "Disputed · check with your department",
      isDisputed: true,
    });
  });
});

describe("Step 5b voting eligibility rules", () => {
  it("requires login, forbids own-post voting, requires home campus in audience", () => {
    expect(
      canVoteOnNotice({
        isLoggedIn: false,
        userId: null,
        authorId: "u1",
        homeCampusId: "permsite",
        isAllCampuses: true,
        audienceCampuses: [],
      }).allowed
    ).toBe(false);

    const own = canVoteOnNotice({
      isLoggedIn: true,
      userId: "u1",
      authorId: "u1",
      homeCampusId: "permsite",
      isAllCampuses: true,
      audienceCampuses: [],
    });
    expect(own.allowed).toBe(false);
    if (!own.allowed) expect(own.reason).toBe("own_post");

    const noCampus = canVoteOnNotice({
      isLoggedIn: true,
      userId: "u2",
      authorId: "u1",
      homeCampusId: null,
      isAllCampuses: true,
      audienceCampuses: [],
    });
    expect(noCampus.allowed).toBe(false);
    if (!noCampus.allowed) expect(noCampus.message).toBe("Set your home campus to vote");

    const wrongCampus = canVoteOnNotice({
      isLoggedIn: true,
      userId: "u2",
      authorId: "u1",
      homeCampusId: "cas",
      isAllCampuses: false,
      audienceCampuses: ["permsite"],
    });
    expect(wrongCampus.allowed).toBe(false);
    if (!wrongCampus.allowed) expect(wrongCampus.reason).toBe("wrong_campus");

    expect(
      canVoteOnNotice({
        isLoggedIn: true,
        userId: "u2",
        authorId: "u1",
        homeCampusId: "permsite",
        isAllCampuses: false,
        audienceCampuses: ["permsite"],
      }).allowed
    ).toBe(true);

    expect(
      canVoteOnNotice({
        isLoggedIn: true,
        userId: "u2",
        authorId: "u1",
        homeCampusId: "cas",
        isAllCampuses: true,
        audienceCampuses: [],
      }).allowed
    ).toBe(true);
  });
});

describe("Step 5b optimistic vote updates", () => {
  it("supports casting and switching a vote and flips disputed state instantly", () => {
    const start = {
      confirmCount: 2,
      disputeCount: 2,
      totalVotes: 4,
      isDisputed: false,
      myVote: null as null | "confirm" | "dispute",
    };

    const disputed = applyOptimisticVote(start, "dispute");
    expect(disputed).toEqual({
      confirmCount: 2,
      disputeCount: 3,
      totalVotes: 5,
      isDisputed: true,
      myVote: "dispute",
    });

    const switched = applyOptimisticVote(disputed, "confirm");
    expect(switched).toEqual({
      confirmCount: 3,
      disputeCount: 2,
      totalVotes: 5,
      isDisputed: false,
      myVote: "confirm",
    });

    // Repeating the same vote is a no-op
    expect(applyOptimisticVote(switched, "confirm")).toEqual(switched);
  });
});
