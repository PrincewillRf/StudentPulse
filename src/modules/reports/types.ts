/**
 * Shared types for the reports module.
 * Mirrors reports_reports in supabase/migrations/0004_comments_reports.sql.
 */

export type ReportTargetType =
  | "post"
  | "comment"
  | "place"
  | "review"
  | "complaint";

export const REPORT_REASONS = [
  "Spam",
  "False information",
  "Abusive",
  "Names a person",
  "Other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/** 3 reports from 3 distinct accounts hide a post or comment until admin review. */
export const AUTO_HIDE_REPORT_THRESHOLD = 3;

export interface SubmitReportInput {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  campusId?: string | null;
  note?: string | null;
}

export interface SubmitReportResult {
  ok: true;
  reportCount: number;
  autoHidden: boolean;
}
