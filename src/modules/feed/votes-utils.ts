import type { NoticeVoteChoice, NoticeVoteSummary } from "./types";

/**
 * Pure Confirm & Dispute rules (StudentPulseDes.md Part 2, Step 5b).
 * Disputed rule (immediate, no delay):
 *   totalVotes >= 5 AND disputeCount >= 3 AND disputeCount >= confirmCount
 */
export const MIN_TOTAL_VOTES_FOR_DISPUTED = 5;
export const MIN_DISPUTES_FOR_DISPUTED = 3;

export function isNoticeDisputed(
  confirmCount: number,
  disputeCount: number
): boolean {
  const confirms = Math.max(0, confirmCount);
  const disputes = Math.max(0, disputeCount);
  const total = confirms + disputes;
  return (
    total >= MIN_TOTAL_VOTES_FOR_DISPUTED &&
    disputes >= MIN_DISPUTES_FOR_DISPUTED &&
    disputes >= confirms
  );
}

export function getNoticeStatusCopy(
  confirmCount: number,
  disputeCount: number
): { label: string; isDisputed: boolean } {
  if (isNoticeDisputed(confirmCount, disputeCount)) {
    return {
      label: "Disputed · check with your department",
      isDisputed: true,
    };
  }
  return {
    label: "Unverified · confirm with your department",
    isDisputed: false,
  };
}

/**
 * Checks whether a student may cast/change a Confirm or Dispute vote on a Notice.
 */
export function canVoteOnNotice(input: {
  isLoggedIn: boolean;
  userId: string | null;
  authorId: string;
  homeCampusId: string | null;
  isAllCampuses: boolean;
  audienceCampuses: readonly string[];
}):
  | { allowed: true }
  | { allowed: false; reason: "login" | "own_post" | "no_home_campus" | "wrong_campus"; message: string } {
  if (!input.isLoggedIn || !input.userId) {
    return {
      allowed: false,
      reason: "login",
      message: "Log in to vote on this notice.",
    };
  }
  if (input.userId === input.authorId) {
    return {
      allowed: false,
      reason: "own_post",
      message: "You cannot vote on your own notice.",
    };
  }
  if (!input.homeCampusId) {
    return {
      allowed: false,
      reason: "no_home_campus",
      message: "Set your home campus to vote",
    };
  }
  if (
    !input.isAllCampuses &&
    !input.audienceCampuses.includes(input.homeCampusId)
  ) {
    return {
      allowed: false,
      reason: "wrong_campus",
      message: "Only students on this notice's campus audience can vote.",
    };
  }
  return { allowed: true };
}

/**
 * Computes optimistic vote counts when a user casts or switches a vote.
 */
export function applyOptimisticVote(
  current: NoticeVoteSummary,
  nextVote: NoticeVoteChoice
): NoticeVoteSummary {
  let confirmCount = current.confirmCount;
  let disputeCount = current.disputeCount;

  if (current.myVote === nextVote) {
    return current;
  }
  if (current.myVote === "confirm") confirmCount = Math.max(0, confirmCount - 1);
  if (current.myVote === "dispute") disputeCount = Math.max(0, disputeCount - 1);

  if (nextVote === "confirm") confirmCount += 1;
  if (nextVote === "dispute") disputeCount += 1;

  const totalVotes = confirmCount + disputeCount;
  return {
    confirmCount,
    disputeCount,
    totalVotes,
    isDisputed: isNoticeDisputed(confirmCount, disputeCount),
    myVote: nextVote,
  };
}
