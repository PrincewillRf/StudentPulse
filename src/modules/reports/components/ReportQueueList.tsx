"use client";

import Link from "next/link";
import { useState } from "react";
import {
  REPORT_REASONS,
  type ModerationReportGroup,
  type ReportReason,
} from "../types";

function formatReportDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getTargetHref(item: ModerationReportGroup): string | null {
  if (item.targetType === "post") return `/posts/${item.targetId}`;
  if (item.targetType === "place") return `/places/${item.targetId}`;
  if (item.targetType === "complaint") return "/complaints";
  return null;
}

function statusBadgeText(status: ModerationReportGroup["status"]): string {
  if (status === "hidden") return "Hidden";
  if (status === "kept") return "Kept";
  return "Open";
}

function truncateText(text: string | null, max = 96): string {
  if (!text) return "(No preview available)";
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

/**
 * Shared grouped report queue list used by BOTH Admin (/admin) and Moderator
 * (/moderator) consoles. Displays one card per reported target while keeping
 * every individual report and recent moderation action inspectable.
 */
export function ReportQueueList({
  items,
  isBusy,
  onResolve,
}: {
  items: ModerationReportGroup[];
  isBusy: boolean;
  onResolve: (
    item: ModerationReportGroup,
    decision: "hide" | "keep",
    reason: ReportReason
  ) => Promise<void> | void;
}) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [hideReasonByKey, setHideReasonByKey] = useState<Record<string, ReportReason>>({});

  return (
    <ul className="divide-y divide-[var(--line)]">
      {items.map((item) => {
        const key = `${item.targetType}:${item.targetId}`;
        const expanded = expandedKey === key;
        const chosenReason = hideReasonByKey[key] ?? item.latestReason ?? "Spam";
        const href = getTargetHref(item);

        return (
          <li key={key} className="px-4 py-3">
            <button
              type="button"
              onClick={() => setExpandedKey(expanded ? null : key)}
              className="flex min-h-[44px] w-full cursor-pointer items-start justify-between gap-3 text-left"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[12px]">
                  <span className="font-semibold text-[var(--status-urgent)]">
                    Report · {item.targetType}
                  </span>
                  <span className="text-[var(--text-soft)]">
                    {item.latestReason} · {item.reportCount}{" "}
                    {item.reportCount === 1 ? "report" : "reports"}
                  </span>
                  {item.campusId ? (
                    <span className="text-[var(--text-soft)]">· {item.campusId}</span>
                  ) : null}
                  <span
                    className={`font-medium ${
                      item.status === "open"
                        ? "text-[var(--status-pending)]"
                        : item.status === "hidden"
                          ? "text-[var(--status-urgent)]"
                          : "text-[var(--status-verified)]"
                    }`}
                  >
                    {statusBadgeText(item.status)}
                  </span>
                  {item.isHidden && item.status === "open" ? (
                    <span className="font-medium text-[var(--status-urgent)]">
                      Currently hidden
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate text-[15px] text-[var(--text)]">
                  {truncateText(item.previewText)}
                </p>
              </div>
              <span className="shrink-0 text-[12px] text-[var(--brand-primary)]">
                {expanded ? "Close" : "Review"}
              </span>
            </button>

            {expanded ? (
              <div className="mt-3 space-y-4 rounded-[8px] border border-[var(--line)] p-3">
                <div className="space-y-1.5">
                  <p className="text-[15px] text-[var(--text)]">
                    {item.previewText ?? "(No text preview available)"}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--text-soft)]">
                    <span>Latest: {formatReportDate(item.latestReportedAt)}</span>
                    {href ? (
                      <Link
                        href={href}
                        className="font-medium text-[var(--brand-primary)] underline"
                      >
                        Open {item.targetType}
                      </Link>
                    ) : null}
                  </div>
                </div>

                {/* Individual reports preserved under this target */}
                <div className="space-y-2">
                  <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-soft)]">
                    Individual reports ({item.individualReports.length})
                  </h3>
                  <ul className="divide-y divide-[var(--line)] rounded-[6px] border border-[var(--line)]">
                    {item.individualReports.map((rep) => (
                      <li key={rep.reportId} className="space-y-1 px-3 py-2 text-[13px]">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                          <span>
                            <strong className="text-[var(--text)]">{rep.reporterName}</strong> ·{" "}
                            {rep.reason}
                          </span>
                          <span>{formatReportDate(rep.createdAt)}</span>
                        </div>
                        {rep.note ? (
                          <p className="text-[13px] text-[var(--text)]">{rep.note}</p>
                        ) : (
                          <p className="text-[12px] italic text-[var(--text-soft)]">
                            No note added
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Previous moderation actions on this target */}
                {item.previousActions.length > 0 ? (
                  <div className="space-y-1.5">
                    <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-soft)]">
                      Previous moderation actions
                    </h3>
                    <ul className="space-y-1 rounded-[6px] bg-[var(--surface-info)] px-3 py-2 text-[12px] text-[var(--text-soft)]">
                      {item.previousActions.map((act) => (
                        <li key={act.logId}>
                          <strong className="text-[var(--text)]">{act.action}</strong> by{" "}
                          {act.actorName} ({act.actorRole})
                          {act.note ? ` — ${act.note}` : ""} ·{" "}
                          {formatReportDate(act.createdAt)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {item.status === "open" ? (
                  <div className="space-y-3 border-t border-[var(--line)] pt-3">
                    <div>
                      <label
                        htmlFor={`hide-reason-${item.latestReportId}`}
                        className="block text-[12px] font-medium text-[var(--text)]"
                      >
                        Reason if hiding
                      </label>
                      <select
                        id={`hide-reason-${item.latestReportId}`}
                        value={chosenReason}
                        onChange={(e) =>
                          setHideReasonByKey((prev) => ({
                            ...prev,
                            [key]: e.target.value as ReportReason,
                          }))
                        }
                        className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px]"
                      >
                        {REPORT_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onResolve(item, "hide", chosenReason)}
                        className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
                      >
                        Hide
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onResolve(item, "keep", chosenReason)}
                        className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] disabled:opacity-60"
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
