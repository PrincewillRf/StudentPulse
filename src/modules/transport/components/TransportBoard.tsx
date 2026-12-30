"use client";

import Link from "next/link";
import { use, useMemo } from "react";
import { io } from "next/cache";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { CAMPUSES } from "@/modules/core/config";
import { formatNaira, summarizeRouteFares } from "../fare-utils";
import { loadPreviewVotes } from "../preview-store";
import {
  MIN_VOTES_FOR_FARE,
  type RouteFareSummary,
  type TransportRoute,
} from "../types";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

function deltaColorClass(dir: "up" | "down" | "flat" | null): string {
  if (dir === "up") return "text-[var(--status-urgent)]";
  if (dir === "down") return "text-[var(--brand-accent-text)]";
  return "text-[var(--text-soft)]";
}

/**
 * Six-route inter-campus fare board (StudentPulseDes.md Part 3).
 * High-contrast transit-board layout: prominent tabular Naira fare,
 * route direction cue, 7-day vote count, and arrow + words weekly delta.
 */
export function TransportBoard({
  routes,
  serverSummaries,
}: {
  routes: TransportRoute[];
  serverSummaries: RouteFareSummary[];
}) {
  use(io());
  const { isSupabaseReady } = useAuth();
  const isPreview = !isSupabaseReady;

  const summaries = useMemo(() => {
    if (!isPreview) return serverSummaries;
    const previewVotes = loadPreviewVotes();
    return routes.map((route) => summarizeRouteFares(route, previewVotes));
  }, [isPreview, routes, serverSummaries]);

  return (
    <div className="pb-6">
      <div className="border-b border-[var(--line)] px-4 py-3.5 md:px-6">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            Shuttle &amp; keke fares
          </h1>
          <span className="shrink-0 text-[12px] font-medium text-[var(--text-soft)]">
            Last 7 days
          </span>
        </div>
        <p className="mt-1 text-[13px] text-[var(--text-soft)]">
          Crowd-voted fares across Permsite, Ishieke, Presco, and CAS. Tap any
          route to vote what you paid or report overcharging.
        </p>
      </div>

      {summaries.length === 0 ? (
        <EmptyState
          title="No inter-campus routes loaded"
          description="Check your connection and reload to view the six EBSU shuttle routes."
        />
      ) : (
        <ul className="grid grid-cols-1 divide-y divide-[var(--line)] border-b border-[var(--line)] md:grid-cols-2 md:gap-3 md:divide-y-0 md:border-b-0 md:p-6">
          {summaries.map((item) => {
            const fromCampus = CAMPUS_MAP.get(item.route.fromCampusId);
            const toCampus = CAMPUS_MAP.get(item.route.toCampusId);
            const thresholdPct = Math.min(
              100,
              Math.round((item.voteCount / MIN_VOTES_FOR_FARE) * 100)
            );

            return (
              <li key={item.route.id} className="min-w-0">
                <Link
                  href={`/transport/${item.route.id}`}
                  className="flex min-h-[80px] items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--surface-info)]/60 md:h-full md:rounded-[10px] md:border md:border-[var(--line-strong)]/60 md:bg-[var(--bg)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-[var(--text)]">
                      <span className="inline-flex items-center gap-1.5">
                        {fromCampus ? (
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: fromCampus.dotColorVar }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span>{fromCampus?.label ?? item.route.fromCampusId}</span>
                      </span>
                      <span
                        className="text-[13px] font-normal text-[var(--text-soft)]"
                        aria-hidden="true"
                      >
                        ↔
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        {toCampus ? (
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: toCampus.dotColorVar }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span>{toCampus?.label ?? item.route.toCampusId}</span>
                      </span>
                    </div>

                    <p className="mt-1 text-[12px] text-[var(--text-soft)] tabular-nums">
                      {item.hasEnoughVotes
                        ? `${item.voteCount} ${item.voteCount === 1 ? "vote" : "votes"} in 7 days`
                        : `${item.voteCount} of ${MIN_VOTES_FOR_FARE} votes needed`}
                      {item.ignoredOutliers > 0
                        ? ` (${item.ignoredOutliers} extreme ignored)`
                        : ""}
                    </p>

                    {!item.hasEnoughVotes ? (
                      <div
                        className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-[2px] bg-[var(--surface-info)]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full bg-[var(--brand-primary)]"
                          style={{ width: `${thresholdPct}%` }}
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="shrink-0 text-right">
                    {item.hasEnoughVotes && item.currentFare !== null ? (
                      <p className="text-[20px] font-bold leading-tight text-[var(--text)] tabular-nums">
                        {formatNaira(item.currentFare)}
                      </p>
                    ) : (
                      <p className="text-[12px] font-medium text-[var(--status-pending)]">
                        not enough votes yet
                      </p>
                    )}

                    {item.deltaLabel ? (
                      <p
                        className={`mt-0.5 text-[12px] font-semibold tabular-nums ${deltaColorClass(
                          item.deltaDirection
                        )}`}
                      >
                        {item.deltaLabel}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[12px] text-[var(--brand-primary)]">
                        Tap to vote →
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mx-4 mt-4 rounded-[8px] border border-[var(--line)] bg-[var(--surface-muted)] px-3.5 py-3 text-[12px] text-[var(--text-soft)] md:mx-6">
        One vote per student per route per day (resets midnight Africa/Lagos).
        Extreme outliers are filtered out automatically, and routes need{" "}
        {MIN_VOTES_FOR_FARE}+ votes in 7 days to show a live fare.
      </p>
    </div>
  );
}
