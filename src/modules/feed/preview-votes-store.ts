import type { NoticeVoteChoice, NoticeVoteSummary } from "./types";
import { isNoticeDisputed } from "./votes-utils";

/**
 * Browser-only Notice vote store used ONLY when .env.local (Supabase) is absent.
 * Seeds realistic Confirm/Dispute counts on post-seed-1 so the owner can test
 * flipping a Notice into amber "Disputed · check with your department" immediately.
 */

const PREVIEW_VOTES_KEY = "studentpulse_preview_notice_votes_v1";

export interface PreviewVoteState {
  baseConfirm: number;
  baseDispute: number;
  myVote: NoticeVoteChoice | null;
}

const DEFAULT_PREVIEW_VOTES: Record<string, PreviewVoteState> = {
  // 2 confirms + 2 disputes = 4 total votes. Casting 1 Dispute hits 5 total / 3 disputes -> Disputed!
  "post-seed-1": { baseConfirm: 2, baseDispute: 2, myVote: null },
};

function loadAll(): Record<string, PreviewVoteState> {
  if (typeof window === "undefined") return DEFAULT_PREVIEW_VOTES;
  try {
    const raw = window.localStorage.getItem(PREVIEW_VOTES_KEY);
    if (!raw) return DEFAULT_PREVIEW_VOTES;
    const parsed = JSON.parse(raw) as Record<string, PreviewVoteState>;
    return parsed && typeof parsed === "object"
      ? { ...DEFAULT_PREVIEW_VOTES, ...parsed }
      : DEFAULT_PREVIEW_VOTES;
  } catch {
    return DEFAULT_PREVIEW_VOTES;
  }
}

export function getPreviewVoteSummary(postId: string): NoticeVoteSummary {
  const entry = loadAll()[postId] ?? { baseConfirm: 0, baseDispute: 0, myVote: null };
  const confirmCount = entry.baseConfirm + (entry.myVote === "confirm" ? 1 : 0);
  const disputeCount = entry.baseDispute + (entry.myVote === "dispute" ? 1 : 0);
  return {
    confirmCount,
    disputeCount,
    totalVotes: confirmCount + disputeCount,
    isDisputed: isNoticeDisputed(confirmCount, disputeCount),
    myVote: entry.myVote,
  };
}

export function setPreviewVote(
  postId: string,
  vote: NoticeVoteChoice
): NoticeVoteSummary {
  const all = loadAll();
  const prev = all[postId] ?? { baseConfirm: 0, baseDispute: 0, myVote: null };
  all[postId] = { ...prev, myVote: vote };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PREVIEW_VOTES_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage errors in preview mode.
    }
  }
  return getPreviewVoteSummary(postId);
}
