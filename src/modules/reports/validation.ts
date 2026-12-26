import {
  AUTO_HIDE_REPORT_THRESHOLD,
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

export function shouldAutoHide(distinctReporterCount: number): boolean {
  return distinctReporterCount >= AUTO_HIDE_REPORT_THRESHOLD;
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
