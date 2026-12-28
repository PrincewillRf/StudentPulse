import {
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
  type SubmitReportInput,
} from "./types";

const VALID_TARGETS = new Set<ReportTargetType>([
  "post",
  "comment",
  "place",
  "review",
  "complaint",
]);
const VALID_REASONS = new Set<string>(REPORT_REASONS);

/**
 * Maps Supabase/Postgres RPC errors to clear, actionable messages without
 * leaking SQL internals, table names, or stack details.
 */
export function mapReportSubmissionError(error: {
  code?: string;
  message?: string;
} | null | undefined): string {
  const msg = (error?.message ?? "").toLowerCase();
  const code = error?.code ?? "";

  if (msg.includes("log in required")) {
    return "Log in required to report content.";
  }
  if (msg.includes("reports module is currently switched off")) {
    return "Reporting is currently turned off by a moderator.";
  }
  if (msg.includes("cannot report a place you added")) {
    return "You cannot report a place you added.";
  }
  if (msg.includes("cannot report your own")) {
    return "You cannot report your own content.";
  }
  if (msg.includes("not found") || code === "P0002") {
    return "This item could not be found. It may have already been removed.";
  }
  if (msg.includes("unsupported report target") || msg.includes("pick a valid")) {
    return "Invalid report details. Refresh the page and try again.";
  }
  if (code === "23505") {
    return "You have already reported this item. It is queued for review.";
  }
  if (code === "42501") {
    return "You are not allowed to submit this report.";
  }
  if (code === "PGRST202") {
    return "Reporting is temporarily unavailable while database updates are pending.";
  }
  return "Could not submit your report right now. Please try again.";
}

export function validateReportInput(input: SubmitReportInput):
  | { ok: true; data: SubmitReportInput }
  | { ok: false; message: string } {
  if (!VALID_TARGETS.has(input.targetType)) {
    return { ok: false, message: "Invalid item type." };
  }
  const targetId = input.targetId.trim();
  if (!targetId || targetId.length > 120) {
    return { ok: false, message: "Invalid item reference." };
  }
  if (!VALID_REASONS.has(input.reason)) {
    return { ok: false, message: "Pick a report reason." };
  }
  const note = input.note?.trim() || null;
  if (note && note.length > 300) {
    return { ok: false, message: "Keep the note under 300 characters." };
  }
  return {
    ok: true,
    data: {
      targetType: input.targetType,
      targetId,
      reason: input.reason as ReportReason,
      campusId: input.campusId?.trim() || null,
      note,
    },
  };
}
