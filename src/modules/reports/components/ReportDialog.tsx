"use client";

import { useState } from "react";
import { useAuth } from "@/modules/core/auth-context";
import { submitReportAction } from "../reports-actions";
import { addPreviewReport } from "../preview-store";
import {
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from "../types";

/**
 * Reusable modal dialog for reporting a post, comment, place, review, or complaint.
 */
export function ReportDialog({
  isOpen,
  targetType,
  targetId,
  campusId = null,
  onClose,
  onReported,
}: {
  isOpen: boolean;
  targetType: ReportTargetType;
  targetId: string;
  campusId?: string | null;
  onClose: () => void;
  onReported?: (result: { reportCount: number; autoHidden: boolean }) => void;
}) {
  const { user, isSupabaseReady } = useAuth();
  const isPreview = !isSupabaseReady;

  const [reason, setReason] = useState<ReportReason>("Spam");
  const [note, setNote] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResultMsg(null);
    setIsBusy(true);

    try {
      if (isPreview) {
        // Rotate simulated reporter ID in preview mode so owner can test the 3-report auto-hide rule.
        const reporterId = `preview-reporter-${Date.now()}`;
        const res = addPreviewReport({
          reporterId,
          targetType,
          targetId,
          reason,
          note: note.trim() || null,
          createdAt: new Date().toISOString(),
        });
        setResultMsg(
          res.autoHidden
            ? `Report saved (${res.distinctCount} reports). This item is now hidden until an admin reviews it.`
            : `Report saved (${res.distinctCount} of 3 reports needed to auto-hide).`
        );
        onReported?.({ reportCount: res.distinctCount, autoHidden: res.autoHidden });
        return;
      }

      if (!user) {
        setErrorMsg("Log in required to report content.");
        return;
      }

      const res = await submitReportAction({
        targetType,
        targetId,
        reason,
        campusId,
        note: note.trim() || null,
      });

      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }

      setResultMsg(
        res.autoHidden
          ? "Report submitted. Because 3 accounts reported this item, it is now hidden until an admin reviews it."
          : "Report submitted. Thank you for helping keep StudentPulse helpful."
      );
      onReported?.({ reportCount: res.reportCount, autoHidden: res.autoHidden });
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-dialog-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="report-dialog-title"
          className="text-[18px] font-semibold text-[var(--text)]"
        >
          Report {targetType}
        </h2>
        <p className="mt-1 text-[12px] text-[var(--text-soft)]">
          3 reports from 3 different accounts hide this item until an admin reviews it.
        </p>

        {resultMsg ? (
          <div className="mt-4 space-y-4">
            <p
              role="status"
              className="rounded-[8px] bg-[var(--brand-accent-tint)] px-3 py-2 text-[15px] text-[var(--brand-accent-text)]"
            >
              {resultMsg}
            </p>
            <button
              type="button"
              onClick={() => {
                setResultMsg(null);
                setNote("");
                onClose();
              }}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {errorMsg ? (
              <p
                role="alert"
                className="rounded-[8px] bg-[var(--surface-info)] px-3 py-2 text-[15px] text-[var(--status-urgent)]"
              >
                {errorMsg}
              </p>
            ) : null}

            <fieldset className="space-y-2">
              <legend className="text-[15px] font-medium text-[var(--text)]">
                Reason
              </legend>
              {REPORT_REASONS.map((r) => (
                <label
                  key={r}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[8px] border px-3 text-[15px] ${
                    reason === r
                      ? "border-[var(--brand-accent)] bg-[var(--brand-accent-tint)] font-medium text-[var(--brand-accent-text)]"
                      : "border-[var(--line)] text-[var(--text)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                    className="h-4 w-4 accent-[var(--brand-primary)]"
                  />
                  <span>{r}</span>
                </label>
              ))}
            </fieldset>

            <div>
              <label
                htmlFor="report-note"
                className="block text-[15px] font-medium text-[var(--text)]"
              >
                Note (optional)
              </label>
              <textarea
                id="report-note"
                rows={2}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add helpful context for admins..."
                className="mt-1 block w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-[15px]"
              />
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--status-urgent)] px-4 text-[15px] font-medium text-white disabled:opacity-60"
              >
                {isBusy ? "Submitting..." : "Submit report"}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={onClose}
                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] text-[var(--text)]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
