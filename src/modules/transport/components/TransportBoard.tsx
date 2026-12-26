"use client";

import Link from "next/link";
import { use, useMemo } from "react";
import { io } from "next/cache";
import { useAuth } from "@/modules/core/auth-context";
import { EmptyState } from "@/modules/core/components/StateViews";
import { CAMPUSES } from "@/modules/core/config";
import { formatNaira, summarizeRouteFares } from "../fare-utils";
import { loadPreviewVotes } from "../preview-store";
import type { RouteFareSummary, TransportRoute } from "../types";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

function deltaColorClass(dir: "up" | "down" | "flat" | null): string {
  if (dir === "up") return "text-[var(--status-urgent)]";
  if (dir === "down") return "text-[var(--brand-accent-text)]";
  return "text-[var(--text-soft)]";
}

/**
 * Six-route inter-campus fare board (StudentPulseDes.md Part 3).
 * Uses arrow + words for weekly change so colour is never the only signal.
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
    <div>
      <div className="border-b border-[var(--line)] px-4 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--text)]">
          Transport fares
        </h1>
        <p className="mt-0.5 text-[12px] text-[var(--text-soft)]">
          Crowd-voted 7-day fares across all four EBSU campuses. Tap a route to
          view vote spread, vote, or report overcharging.
        </p>
      </div>

      {summaries.length === 0 ? (
        <EmptyState
          title="No routes available"
          description="Inter-campus routes will appear here once loaded."
        />
      ) : (
        <ul className="grid grid-cols-1 divide-y divide-[var(--line)] md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-4">
          {summaries.map((item) => {
            const fromCampus = CAMPUS_MAP.get(item.route.fromCampusId);
            const toCampus = CAMPUS_MAP.get(item.route.toCampusId);

            return (
              <li key={item.route.id}>
                <Link
                  href={`/transport/${item.route.id}`}
                  className="flex min-h-[68px] items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--surface-info)]/50 md:h-full md:rounded-[10px] md:border md:border-[var(--line)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[15px] font-medium text-[var(--text)]">
                      {fromCampus ? (
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: fromCampus.dotColorVar }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{fromCampus?.label ?? item.route.fromCampusId}</span>
                      <span className="text-[var(--text-soft)]" aria-hidden="true">
                        –
                      </span>
                      {toCampus ? (
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: toCampus.dotColorVar }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{toCampus?.label ?? item.route.toCampusId}</span>
                    </div>

                    <p className="mt-1 text-[12px] text-[var(--text-soft)] tabular-nums">
                      {item.voteCount} {item.voteCount === 1 ? "vote" : "votes"} in the
                      last 7 days
                      {item.ignoredOutliers > 0
                        ? ` · ${item.ignoredOutliers} extreme ${
                            item.ignoredOutliers === 1 ? "outlier" : "outliers"
                          } ignored`
                        : ""}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    {item.hasEnoughVotes && item.currentFare !== null ? (
                      <p className="text-[16px] font-semibold text-[var(--text)] tabular-nums">
                        {formatNaira(item.currentFare)}
                      </p>
                    ) : (
                      <p className="text-[12px] text-[var(--text-soft)]">
                        not enough votes yet
                      </p>
                    )}

                    {item.deltaLabel ? (
                      <p
                        className={`mt-0.5 text-[12px] font-medium tabular-nums ${deltaColorClass(
                          item.deltaDirection
                        )}`}
                      >
                        {item.deltaLabel}
                      </p>
                    ) : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <div className="px-4 py-4 text-[12px] text-[var(--text-soft)]">
        Poll rule: one vote per student per route per day. Extreme outliers are
        ignored automatically, and fewer than 5 votes displays “not enough votes
        yet”.
      </div>
    </div>
  );
}
