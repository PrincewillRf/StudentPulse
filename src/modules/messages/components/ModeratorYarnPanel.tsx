"use client";

import { useState } from "react";
import { EmptyState } from "@/modules/core/components/StateViews";
import {
  moderatorPurgeExpiredYarnAction,
  moderatorResolveYarnReportAction,
  moderatorViewReportedYarnAction,
} from "../messages-actions";
import type { ModeratorYarnMessageRow, ReportedYarnThreadRow } from "../types";

/**
 * Moderator-only review panel for REPORTED Yarn conversations.
 * Admins never see Yarn threads. Every open requires a reason (>= 5 chars)
 * and writes a permanent, non-reversible entry in core_audit_log.
 */
export function ModeratorYarnPanel({
  isPreview,
  reportedThreads,
  onReportedThreadsChange,
}: {
  isPreview: boolean;
  reportedThreads: ReportedYarnThreadRow[];
  onReportedThreadsChange: (next: ReportedYarnThreadRow[]) => void;
}) {
  const [reasonByThread, setReasonByThread] = useState<Record<string, string>>({});
  const [messagesByThread, setMessagesByThread] = useState<
    Record<string, ModeratorYarnMessageRow[]>
  >({});
  const [resolutionNoteByThread, setResolutionNoteByThread] = useState<
    Record<string, string>
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const handleOpenReported = async (row: ReportedYarnThreadRow) => {
    setFeedback(null);
    const reason = (reasonByThread[row.threadId] ?? "").trim();
    if (reason.length < 5) {
      setFeedback({
        kind: "error",
        text: "Enter a reason (at least 5 characters) — every view is permanently logged.",
      });
      return;
    }

    if (isPreview) {
      setMessagesByThread((prev) => ({
        ...prev,
        [row.threadId]: [
          {
            messageId: "preview-rm-1",
            senderName: "Chinedu",
            body: "Please stop sending insulting messages.",
            createdAt: "2026-12-30T11:55:00.000Z",
            expiresAt: "2026-12-31T11:55:00.000Z",
          },
          {
            messageId: "preview-rm-2",
            senderName: "Student B",
            body: "(Sample reported message preserved for moderator review.)",
            createdAt: "2026-12-30T11:58:00.000Z",
            expiresAt: "2026-12-31T11:58:00.000Z",
          },
        ],
      }));
      setFeedback({
        kind: "ok",
        text: "Reported Yarn opened (preview). Real opens write a permanent audit log entry.",
      });
      return;
    }

    setBusyKey(`open-${row.threadId}`);
    const res = await moderatorViewReportedYarnAction({
      threadId: row.threadId,
      reason,
    });
    setBusyKey(null);
    if (!res.ok) {
      setFeedback({ kind: "error", text: res.message });
      return;
    }
    setMessagesByThread((prev) => ({ ...prev, [row.threadId]: res.messages }));
    setFeedback({
      kind: "ok",
      text: "Reported Yarn displayed. This view has been permanently logged in the audit log.",
    });
  };

  const handleResolve = async (row: ReportedYarnThreadRow) => {
    setFeedback(null);
    const note = (resolutionNoteByThread[row.threadId] ?? "").trim();

    if (isPreview) {
      onReportedThreadsChange(
        reportedThreads.filter((t) => t.threadId !== row.threadId)
      );
      setFeedback({
        kind: "ok",
        text: "Report closed and evidence hold released (preview).",
      });
      return;
    }

    setBusyKey(`resolve-${row.threadId}`);
    const res = await moderatorResolveYarnReportAction({
      threadId: row.threadId,
      note,
    });
    setBusyKey(null);
    if (!res.ok) {
      setFeedback({ kind: "error", text: res.message });
      return;
    }
    onReportedThreadsChange(
      reportedThreads.filter((t) => t.threadId !== row.threadId)
    );
    setFeedback({
      kind: "ok",
      text: `Report closed. Released hold and wiped ${res.purgedExpiredMessages} expired message(s).`,
    });
  };

  const handlePurgeExpired = async () => {
    setFeedback(null);
    if (isPreview) {
      setFeedback({ kind: "ok", text: "Expired Yarn purge simulated (preview)." });
      return;
    }
    setBusyKey("purge-yarn");
    const res = await moderatorPurgeExpiredYarnAction();
    setBusyKey(null);
    if (!res.ok) {
      setFeedback({ kind: "error", text: res.message });
      return;
    }
    setFeedback({
      kind: "ok",
      text: `Wiped ${res.deletedMessages} expired message(s) and ${res.deletedThreads} empty thread(s).`,
    });
  };

  return (
    <div className="space-y-3 rounded-[10px] border border-[var(--line)] p-4 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text)]">
            Reported Yarn chats ({reportedThreads.length})
          </h2>
          <p className="text-[12px] text-[var(--text-soft)]">
            Moderator-only. Unreported Yarns auto-wipe after 24 hours and can never be opened. Every open of a reported Yarn is permanently logged.
          </p>
        </div>
        <button
          type="button"
          disabled={busyKey === "purge-yarn"}
          onClick={() => void handlePurgeExpired()}
          className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] px-3 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
        >
          {busyKey === "purge-yarn" ? "Wiping..." : "Run 24h wipe now"}
        </button>
      </div>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-[8px] border px-3 py-2 text-[13px] ${
            feedback.kind === "error"
              ? "border-[var(--status-urgent)]/40 bg-[var(--surface-urgent)] text-[var(--status-urgent)]"
              : "border-[var(--brand-accent)]/40 bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {reportedThreads.length === 0 ? (
        <EmptyState
          title="No reported Yarn chats"
          description="Only reported conversations appear here. Once closed, expired messages wipe immediately."
        />
      ) : (
        <ul className="space-y-3">
          {reportedThreads.map((row) => {
            const loadedMsgs = messagesByThread[row.threadId];
            return (
              <li
                key={row.reportId}
                className="space-y-2.5 rounded-[8px] border border-[var(--line)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-soft)]">
                  <span>
                    <strong className="text-[var(--text)]">{row.reason}</strong> · reported by{" "}
                    {row.reporterName} · {row.messageCount} message(s)
                  </span>
                  <span className="rounded-[4px] bg-[var(--surface-pending-soft)] px-2 py-0.5 font-semibold text-[var(--status-pending)]">
                    Evidence hold
                  </span>
                </div>
                {row.note ? (
                  <p className="text-[13px] text-[var(--text)]">Note: {row.note}</p>
                ) : null}

                {!loadedMsgs ? (
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={reasonByThread[row.threadId] ?? ""}
                      onChange={(e) =>
                        setReasonByThread((prev) => ({
                          ...prev,
                          [row.threadId]: e.target.value,
                        }))
                      }
                      placeholder="Reason for opening (min 5 chars, logged)"
                      className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line-strong)] px-3 text-[14px]"
                    />
                    <button
                      type="button"
                      disabled={busyKey === `open-${row.threadId}`}
                      onClick={() => void handleOpenReported(row)}
                      className="min-h-[44px] cursor-pointer rounded-[8px] bg-[var(--brand-primary)] px-4 text-[14px] font-medium text-white disabled:opacity-50"
                    >
                      Open reported Yarn
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 rounded-[8px] bg-[var(--surface-info)] p-3">
                    {loadedMsgs.map((m) => (
                      <div key={m.messageId} className="text-[13px]">
                        <strong className="text-[var(--text)]">{m.senderName}:</strong>{" "}
                        <span className="text-[var(--text)]">{m.body}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-2">
                  <input
                    type="text"
                    value={resolutionNoteByThread[row.threadId] ?? ""}
                    onChange={(e) =>
                      setResolutionNoteByThread((prev) => ({
                        ...prev,
                        [row.threadId]: e.target.value,
                      }))
                    }
                    placeholder="Resolution note (optional)"
                    className="min-h-[44px] flex-1 rounded-[8px] border border-[var(--line)] px-3 text-[14px]"
                  />
                  <button
                    type="button"
                    disabled={busyKey === `resolve-${row.threadId}`}
                    onClick={() => void handleResolve(row)}
                    className="min-h-[44px] cursor-pointer rounded-[8px] border border-[var(--line-strong)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)] disabled:opacity-50"
                  >
                    Close report &amp; release hold
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
