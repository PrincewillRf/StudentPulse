"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { isSupabaseConfigured } from "@/modules/core/config";
import { loadPreviewProfile } from "@/modules/profiles/public-preview";
import { voteNoticeAction } from "../feed-actions";
import { getPreviewVoteSummary, setPreviewVote } from "../preview-votes-store";
import type { NoticeVoteChoice, NoticeVoteSummary } from "../types";
import {
  applyOptimisticVote,
  canVoteOnNotice,
  getNoticeStatusCopy,
  isNoticeDisputed,
} from "../votes-utils";

function subscribeNoop() {
  return () => {};
}

/**
 * Confirm & Dispute control bar for Notice posts only (StudentPulseDes.md Part 2, Step 5b).
 * - Two quiet outline buttons (>= 44px tall) with small check and cross marks.
 * - Instant optimistic update with automatic rollback if the server refuses.
 * - Status line turns amber "Disputed · check with your department" immediately
 *   when total >= 5, disputes >= 3, and disputes >= confirms.
 */
export function NoticeVoteBar({
  postId,
  authorId,
  isAllCampuses,
  audienceCampuses,
  homeCampusId = null,
  initialConfirmCount = 0,
  initialDisputeCount = 0,
  initialMyVote = null,
}: {
  postId: string;
  authorId: string;
  isAllCampuses: boolean;
  audienceCampuses: readonly string[];
  homeCampusId?: string | null;
  initialConfirmCount?: number;
  initialDisputeCount?: number;
  initialMyVote?: NoticeVoteChoice | null;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const previewHydratedSummary = useSyncExternalStore(
    subscribeNoop,
    () =>
      isSupabaseConfigured()
        ? ""
        : JSON.stringify(getPreviewVoteSummary(postId)),
    () => ""
  );
  const previewHomeCampus = useSyncExternalStore(
    subscribeNoop,
    () => {
      if (isSupabaseConfigured()) return null;
      const p = loadPreviewProfile();
      return !p.isDeleted ? p.homeCampusId : null;
    },
    () => null
  );

  const parsedPreview: NoticeVoteSummary | null = (() => {
    if (!isPreview || !previewHydratedSummary) return null;
    try {
      return JSON.parse(previewHydratedSummary) as NoticeVoteSummary;
    } catch {
      return null;
    }
  })();

  const [overrideSummary, setOverrideSummary] = useState<NoticeVoteSummary | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const summary: NoticeVoteSummary =
    overrideSummary ??
    parsedPreview ?? {
      confirmCount: initialConfirmCount,
      disputeCount: initialDisputeCount,
      totalVotes: initialConfirmCount + initialDisputeCount,
      isDisputed: isNoticeDisputed(initialConfirmCount, initialDisputeCount),
      myVote: initialMyVote,
    };

  const effectiveHomeCampus = homeCampusId ?? previewHomeCampus;
  const effectiveUserId = isPreview ? "preview-user" : user?.id ?? null;
  const isLoggedIn = isPreview ? true : Boolean(user);

  const status = getNoticeStatusCopy(summary.confirmCount, summary.disputeCount);

  const handleVote = async (vote: NoticeVoteChoice) => {
    setHint(null);

    if (!isPreview && !user) {
      openLoginPrompt("vote");
      return;
    }

    const eligibility = canVoteOnNotice({
      isLoggedIn,
      userId: effectiveUserId,
      authorId,
      homeCampusId: effectiveHomeCampus ?? (isPreview ? "permsite" : null),
      isAllCampuses,
      audienceCampuses,
    });

    if (!eligibility.allowed) {
      if (eligibility.reason === "login") {
        openLoginPrompt("vote");
        return;
      }
      setHint(eligibility.message);
      return;
    }

    if (summary.myVote === vote || isBusy) return;

    const previous = summary;
    const optimistic = applyOptimisticVote(summary, vote);
    setOverrideSummary(optimistic);

    if (isPreview) {
      const saved = setPreviewVote(postId, vote);
      setOverrideSummary(saved);
      return;
    }

    setIsBusy(true);
    try {
      const res = await voteNoticeAction({ postId, vote });
      if (!res.ok) {
        // Roll back immediately if the server refuses the vote.
        setOverrideSummary(previous);
        setHint(res.message);
        return;
      }
      setOverrideSummary(res.summary);
    } catch {
      setOverrideSummary(previous);
      setHint("Connection failed. Your vote was not saved.");
    } finally {
      setIsBusy(false);
    }
  };

  const needsHomeCampus = !isPreview && Boolean(user) && !effectiveHomeCampus;

  return (
    <div className="space-y-2">
      {/* Status line: neutral normally, amber immediately when disputed */}
      <p
        className={`flex items-center gap-1.5 text-[13px] leading-snug ${
          status.isDisputed
            ? "font-semibold text-[var(--status-pending)]"
            : "text-[var(--text-soft)]"
        }`}
      >
        <span
          className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
            status.isDisputed
              ? "bg-[var(--status-pending)]"
              : "bg-[var(--text-soft)]/70"
          }`}
          aria-hidden="true"
        />
        <span>{status.label}</span>
      </p>

      {/* Thumb-friendly outline buttons >= 44px tall */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <button
          type="button"
          disabled={isBusy}
          aria-pressed={summary.myVote === "confirm"}
          onClick={() => handleVote("confirm")}
          className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border px-3.5 text-[13px] font-semibold tabular-nums transition-colors disabled:opacity-60 ${
            summary.myVote === "confirm"
              ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
              : "border-[var(--line-strong)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-info)]"
          }`}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span>Confirm {summary.confirmCount}</span>
        </button>

        <button
          type="button"
          disabled={isBusy}
          aria-pressed={summary.myVote === "dispute"}
          onClick={() => handleVote("dispute")}
          className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border px-3.5 text-[13px] font-semibold tabular-nums transition-colors disabled:opacity-60 ${
            summary.myVote === "dispute"
              ? "border-[var(--status-pending)] bg-[var(--surface-pending)] text-[var(--status-pending)]"
              : "border-[var(--line-strong)] bg-[var(--bg)] text-[var(--text)] hover:bg-[var(--surface-info)]"
          }`}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
          <span>Dispute {summary.disputeCount}</span>
        </button>

        {needsHomeCampus ? (
          <Link
            href="/me"
            className="inline-flex min-h-[44px] items-center px-2 text-[13px] font-medium text-[var(--brand-primary)] underline"
          >
            Set your home campus to vote
          </Link>
        ) : null}
      </div>

      {typeof summary.changesRemaining === "number" && summary.myVote !== null ? (
        <p className="text-[12px] text-[var(--text-soft)]">
          {summary.changesRemaining > 0
            ? `${summary.changesRemaining} of 2 vote changes remaining today (Africa/Lagos).`
            : "0 of 2 vote changes remaining today. Resets tomorrow (Africa/Lagos)."}
        </p>
      ) : null}

      {hint ? (
        <p role="status" className="text-[13px] text-[var(--text-soft)]">
          {hint}
          {hint === "Set your home campus to vote" ? (
            <>
              {" · "}
              <Link href="/me" className="font-medium text-[var(--brand-primary)] underline">
                Go to Me
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
