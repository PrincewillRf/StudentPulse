"use client";

import Link from "next/link";
import { use, useMemo, useState } from "react";
import { io } from "next/cache";
import { useAuth } from "@/modules/core/auth-context";
import { CAMPUSES } from "@/modules/core/config";
import { ShareButton } from "@/modules/core/components/ShareButton";
import { EmptyState } from "@/modules/core/components/StateViews";
import { castFareVoteAction, submitFareComplaintAction } from "../transport-actions";
import {
  formatNaira,
  getLagosDateString,
  getSuggestedVoteAmounts,
  summarizeRouteFares,
  validateFareAmount,
  validateFareComplaintInput,
} from "../fare-utils";
import { setFareComplaintVisibilityAction } from "../transport-actions";
import {
  loadPreviewComplaints,
  loadPreviewVotes,
  savePreviewComplaints,
  savePreviewVotes,
} from "../preview-store";
import type {
  FareComplaintRecord,
  TransportRoute,
  TransportVoteRecord,
} from "../types";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

function createTempVote(
  routeId: string,
  amountNaira: number,
  voteDate: string
): TransportVoteRecord {
  return {
    id: `temp-${Date.now()}`,
    routeId,
    amountNaira,
    voteDate,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Route detail page (/transport/[slug]):
 * - Current fare, vote count, weekly delta (arrow + words)
 * - Horizontal spread bars of recent 7-day votes (outliers flagged)
 * - Vote buttons + custom amount (optimistic update with rollback on refusal)
 * - Fare complaints list + form recording amount charged
 */
export function RouteDetailScreen({
  route,
  serverVotes,
  serverComplaints,
  serverMyVoteToday,
  canModerateFares = false,
}: {
  route: TransportRoute;
  serverVotes: TransportVoteRecord[];
  serverComplaints: FareComplaintRecord[];
  serverMyVoteToday: number | null;
  canModerateFares?: boolean;
}) {
  use(io());
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const isPreview = !isSupabaseReady;

  const [votes, setVotes] = useState<TransportVoteRecord[]>(() =>
    isPreview
      ? loadPreviewVotes().filter((v) => v.routeId === route.id)
      : serverVotes
  );
  const [complaints, setComplaints] = useState<FareComplaintRecord[]>(() =>
    isPreview
      ? loadPreviewComplaints().filter((c) => c.routeId === route.id)
      : serverComplaints
  );
  const [myVoteToday, setMyVoteToday] = useState<number | null>(serverMyVoteToday);
  const [changesRemaining, setChangesRemaining] = useState<number>(2);

  const [customAmount, setCustomAmount] = useState("");
  const [voteFeedback, setVoteFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isVoting, setIsVoting] = useState(false);

  const [complaintAmount, setComplaintAmount] = useState("");
  const [complaintNote, setComplaintNote] = useState("");
  const [complaintFeedback, setComplaintFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isSubmittingComplaint, setIsSubmittingComplaint] = useState(false);

  const summary = useMemo(
    () => summarizeRouteFares(route, votes),
    [route, votes]
  );
  const suggestedAmounts = useMemo(
    () => getSuggestedVoteAmounts(summary.currentFare),
    [summary.currentFare]
  );
  const maxBucketCount = useMemo(
    () => Math.max(1, ...summary.spread.map((b) => b.count)),
    [summary.spread]
  );

  const fromCampus = CAMPUS_MAP.get(route.fromCampusId);
  const toCampus = CAMPUS_MAP.get(route.toCampusId);

  const handleCastVote = async (rawAmount: number | string) => {
    setVoteFeedback(null);

    if (!isPreview && !user) {
      openLoginPrompt("vote on fares");
      return;
    }

    const check = validateFareAmount(rawAmount);
    if (!check.ok) {
      setVoteFeedback({ kind: "error", text: check.message });
      return;
    }

    if (myVoteToday === check.amount) {
      setVoteFeedback({
        kind: "ok",
        text: `Your vote is already ${formatNaira(check.amount)} today.`,
      });
      return;
    }

    const isChange = myVoteToday !== null;
    if (isChange && changesRemaining <= 0) {
      setVoteFeedback({
        kind: "error",
        text: "0 of 2 vote changes remaining today. Try again tomorrow (Africa/Lagos).",
      });
      return;
    }

    const todayStr = getLagosDateString();
    const tempVote = createTempVote(route.id, check.amount, todayStr);

    const previousVotes = votes;
    const previousMyVote = myVoteToday;
    const previousRemaining = changesRemaining;
    // Optimistic update immediately
    setVotes((prev) =>
      isChange
        ? [tempVote, ...prev.slice(1)]
        : [tempVote, ...prev]
    );
    setMyVoteToday(check.amount);
    if (isChange) {
      setChangesRemaining((prev) => Math.max(0, prev - 1));
    }
    setCustomAmount("");

    if (isPreview) {
      const all = [tempVote, ...loadPreviewVotes()];
      savePreviewVotes(all);
      const nextRem = isChange ? Math.max(0, previousRemaining - 1) : previousRemaining;
      setVoteFeedback({
        kind: "ok",
        text: isChange
          ? `Vote changed to ${formatNaira(check.amount)} (${nextRem} of 2 changes remaining today, preview).`
          : `Vote saved: ${formatNaira(check.amount)} (2 of 2 changes remaining today, preview).`,
      });
      return;
    }

    setIsVoting(true);
    try {
      const res = await castFareVoteAction({
        routeId: route.id,
        amountNaira: check.amount,
      });

      if (!res.ok) {
        setVotes(previousVotes);
        setMyVoteToday(previousMyVote);
        setChangesRemaining(previousRemaining);
        setVoteFeedback({ kind: "error", text: res.message });
        return;
      }

      if (typeof res.changesRemaining === "number") {
        setChangesRemaining(res.changesRemaining);
      }
      setVotes((prev) =>
        prev.map((v) =>
          v.id === tempVote.id
            ? { ...v, id: res.voteId, voteDate: res.voteDate }
            : v
        )
      );
      setVoteFeedback({
        kind: "ok",
        text: isChange
          ? `Vote updated to ${formatNaira(res.amountNaira)} for today.`
          : `Thanks! Your vote (${formatNaira(res.amountNaira)}) is recorded for today.`,
      });
    } catch {
      setVotes(previousVotes);
      setMyVoteToday(previousMyVote);
      setChangesRemaining(previousRemaining);
      setVoteFeedback({
        kind: "error",
        text: "Connection error. Your vote was not saved.",
      });
    } finally {
      setIsVoting(false);
    }
  };

  const handleComplaintSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setComplaintFeedback(null);

    if (!isPreview && !user) {
      openLoginPrompt("report a fare problem");
      return;
    }

    const check = validateFareComplaintInput({
      amountCharged: complaintAmount,
      note: complaintNote,
    });
    if (!check.ok) {
      setComplaintFeedback({ kind: "error", text: check.message });
      return;
    }

    setIsSubmittingComplaint(true);
    try {
      if (isPreview) {
        const item: FareComplaintRecord = {
          id: `tc-prev-${Date.now()}`,
          routeId: route.id,
          routeLabel: route.label,
          authorName: "Preview Student",
          amountCharged: check.amountCharged,
          note: check.note,
          createdAt: new Date().toISOString(),
        };
        const updated = [item, ...loadPreviewComplaints()];
        savePreviewComplaints(updated);
        setComplaints((prev) => [item, ...prev]);
        setComplaintAmount("");
        setComplaintNote("");
        setComplaintFeedback({
          kind: "ok",
          text: "Fare complaint saved (preview mode).",
        });
        return;
      }

      const res = await submitFareComplaintAction({
        routeId: route.id,
        amountCharged: check.amountCharged,
        note: check.note,
      });

      if (!res.ok) {
        setComplaintFeedback({ kind: "error", text: res.message });
        return;
      }

      setComplaints((prev) => [
        {
          id: res.complaintId,
          routeId: route.id,
          routeLabel: route.label,
          authorName: "You",
          amountCharged: check.amountCharged,
          note: check.note,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setComplaintAmount("");
      setComplaintNote("");
      setComplaintFeedback({
        kind: "ok",
        text: "Fare complaint submitted. Thank you for alerting other students.",
      });
    } finally {
      setIsSubmittingComplaint(false);
    }
  };

  return (
    <div className="space-y-6 px-4 py-4">
      <Link
        href="/transport"
        className="inline-flex min-h-[44px] items-center text-[15px] text-[var(--brand-primary)] underline"
      >
        ← All routes
      </Link>

      {/* Route header & current fare */}
      <section className="rounded-[12px] bg-[var(--surface-info)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[18px] font-semibold text-[var(--text)]">
            {fromCampus ? (
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: fromCampus.dotColorVar }}
                aria-hidden="true"
              />
            ) : null}
            <h1>{route.label}</h1>
            {toCampus ? (
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: toCampus.dotColorVar }}
                aria-hidden="true"
              />
            ) : null}
          </div>
          {!isPreview ? (
            <ShareButton
              compact
              path={`/transport/${route.id}`}
              title={`${route.label} fare`}
              text={
                summary.hasEnoughVotes && summary.currentFare !== null
                  ? `Latest student-reported fare for ${route.label}: ${formatNaira(summary.currentFare)} (${summary.voteCount} votes).`
                  : `Check and vote on the latest fare for ${route.label} on StudentPulse.`
              }
            />
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
          {summary.hasEnoughVotes && summary.currentFare !== null ? (
            <p className="text-[24px] font-bold text-[var(--text)] tabular-nums">
              {formatNaira(summary.currentFare)}
            </p>
          ) : (
            <p className="text-[16px] font-medium text-[var(--text-soft)]">
              not enough votes yet
            </p>
          )}
          <span className="text-[12px] text-[var(--text-soft)] tabular-nums">
            {summary.voteCount} {summary.voteCount === 1 ? "vote" : "votes"} (last 7 days)
          </span>
        </div>

        {summary.deltaLabel ? (
          <p
            className={`mt-1 text-[12px] font-medium ${
              summary.deltaDirection === "up"
                ? "text-[var(--status-urgent)]"
                : summary.deltaDirection === "down"
                  ? "text-[var(--brand-accent-text)]"
                  : "text-[var(--text-soft)]"
            }`}
          >
            {summary.deltaLabel}
          </p>
        ) : null}

        {summary.ignoredOutliers > 0 ? (
          <p className="mt-1 text-[12px] text-[var(--text-soft)]">
            {summary.ignoredOutliers} extreme{" "}
            {summary.ignoredOutliers === 1 ? "outlier ignored" : "outliers ignored"}
          </p>
        ) : null}
      </section>

      {/* Spread bars */}
      <section aria-labelledby="spread-heading" className="space-y-3">
        <h2
          id="spread-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          Spread of votes (last 7 days)
        </h2>

        {summary.spread.length === 0 ? (
          <p className="text-[15px] text-[var(--text-soft)]">
            No votes yet this week. Be the first to share what you paid.
          </p>
        ) : (
          <ul className="space-y-2">
            {summary.spread.map((bucket) => {
              const pct = Math.max(6, Math.round((bucket.count / maxBucketCount) * 100));
              const isWinner =
                summary.hasEnoughVotes &&
                summary.currentFare === bucket.amountNaira &&
                !bucket.isOutlier;

              return (
                <li key={bucket.amountNaira} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px] tabular-nums">
                    <span className={isWinner ? "font-semibold text-[var(--text)]" : "text-[var(--text-soft)]"}>
                      {formatNaira(bucket.amountNaira)}
                      {isWinner ? " (current)" : ""}
                      {bucket.isOutlier ? " (outlier ignored)" : ""}
                    </span>
                    <span className="text-[var(--text-soft)]">
                      {bucket.count} {bucket.count === 1 ? "vote" : "votes"}
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-[4px] bg-[var(--surface-info)]">
                    <div
                      className={`h-full rounded-[4px] ${
                        bucket.isOutlier
                          ? "bg-[var(--text-soft)]/50"
                          : isWinner
                            ? "bg-[var(--brand-accent)]"
                            : "bg-[var(--brand-primary)]/70"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Vote panel */}
      <section
        aria-labelledby="vote-heading"
        className="space-y-3 rounded-[12px] border border-[var(--line)] p-4"
      >
        <h2 id="vote-heading" className="text-[16px] font-semibold text-[var(--text)]">
          What did you pay today?
        </h2>
        <p className="text-[12px] text-[var(--text-soft)]">
          One vote per student per route per day. Extreme values are ignored.
        </p>

        {voteFeedback ? (
          <p
            role={voteFeedback.kind === "error" ? "alert" : "status"}
            className={`rounded-[8px] px-3 py-2 text-[13px] font-medium ${
              voteFeedback.kind === "error"
                ? "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
                : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
            }`}
          >
            {voteFeedback.text}
          </p>
        ) : null}

        {myVoteToday !== null ? (
          <div className="space-y-1">
            <p className="text-[14px] text-[var(--brand-accent-text)]">
              You voted <strong>{formatNaira(myVoteToday)}</strong> on this route today.
            </p>
            <p className="text-[12px] text-[var(--text-soft)]">
              {changesRemaining > 0
                ? `${changesRemaining} of 2 vote changes remaining today (Africa/Lagos).`
                : "0 of 2 vote changes remaining today. Resets tomorrow (Africa/Lagos)."}
            </p>
          </div>
        ) : null}

        {myVoteToday === null || changesRemaining > 0 ? (
          <>
            <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
              {suggestedAmounts.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={isVoting}
                  onClick={() => handleCastVote(amt)}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] border px-3 text-[15px] font-semibold tabular-nums transition-colors disabled:opacity-60 ${
                    myVoteToday === amt
                      ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
                      : "border-[var(--line-strong)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--brand-accent)] hover:bg-[var(--brand-accent-tint)]"
                  }`}
                >
                  {formatNaira(amt)}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCastVote(customAmount);
              }}
              className="flex flex-wrap gap-2 pt-1"
            >
              <label htmlFor="custom-fare" className="sr-only">
                Custom fare amount in Naira
              </label>
              <input
                id="custom-fare"
                type="number"
                inputMode="numeric"
                min={50}
                max={50000}
                step={50}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder="Other amount (₦)"
                className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg)] px-3 text-[16px]"
              />
              <button
                type="submit"
                disabled={isVoting || !customAmount.trim()}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {isVoting ? "Saving..." : myVoteToday !== null ? "Change vote" : "Vote"}
              </button>
            </form>
          </>
        ) : null}
      </section>

      {/* Fare complaints */}
      <section aria-labelledby="fare-complaints-heading" className="space-y-4">
        <h2
          id="fare-complaints-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          Fare complaints
        </h2>

        <form
          onSubmit={handleComplaintSubmit}
          className="space-y-3 rounded-[12px] border border-[var(--line)] p-4"
        >
          {complaintFeedback ? (
            <p
              role={complaintFeedback.kind === "error" ? "alert" : "status"}
              className={`rounded-[8px] px-3 py-2 text-[13px] font-medium ${
                complaintFeedback.kind === "error"
                  ? "bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
                  : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
              }`}
            >
              {complaintFeedback.text}
            </p>
          ) : null}

          <div>
            <label
              htmlFor="complaint-amount"
              className="block text-[15px] font-medium text-[var(--text)]"
            >
              Amount charged (₦)
            </label>
            <input
              id="complaint-amount"
              type="number"
              inputMode="numeric"
              min={50}
              max={50000}
              value={complaintAmount}
              onChange={(e) => setComplaintAmount(e.target.value)}
              placeholder="e.g. 700"
              className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
            />
          </div>

          <div>
            <label
              htmlFor="complaint-note"
              className="block text-[15px] font-medium text-[var(--text)]"
            >
              What happened?
            </label>
            <textarea
              id="complaint-note"
              rows={2}
              maxLength={400}
              value={complaintNote}
              onChange={(e) => setComplaintNote(e.target.value)}
              placeholder="Describe the fare problem (do not name individuals)."
              className="mt-1 block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[15px]"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmittingComplaint}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {isSubmittingComplaint ? "Sending..." : "Report fare problem"}
          </button>
        </form>

        {complaints.length === 0 ? (
          <EmptyState
            title="No fare complaints yet"
            description="No overcharging reports have been filed for this route."
          />
        ) : (
          <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
            {complaints.map((c) => (
              <li key={c.id} className="py-3">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[var(--status-urgent)] tabular-nums">
                    Charged {formatNaira(c.amountCharged)}
                  </span>
                  <span className="text-[var(--text-soft)]">by {c.authorName}</span>
                </div>
                <p className="mt-1 text-[15px] text-[var(--text)]">{c.note}</p>
                {canModerateFares && !isPreview ? (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await setFareComplaintVisibilityAction({
                          complaintId: c.id,
                          routeId: route.id,
                          decision: "hide",
                          reason: "Hidden by transport moderator",
                        });
                        if (res.ok) {
                          setComplaints((prev) => prev.filter((item) => item.id !== c.id));
                        } else {
                          setComplaintFeedback({ kind: "error", text: res.message });
                        }
                      }}
                      className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--status-urgent)] px-3 text-[13px] font-medium text-[var(--status-urgent)] hover:bg-[var(--surface-urgent)]"
                    >
                      Hide
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
