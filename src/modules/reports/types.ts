/**
 * Shared types for the reports module.
 * Mirrors reports_reports in supabase/migrations/0004_comments_reports.sql
 * and grouped queue RPCs in 0016_phase2_reports_and_cleanup.sql.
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

export type ReportResolutionStatus = "open" | "kept" | "hidden";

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
  alreadyReported: boolean;
}

export interface IndividualReportItem {
  reportId: string;
  reporterId: string;
  reporterName: string;
  reason: ReportReason;
  note: string | null;
  status: ReportResolutionStatus;
  createdAt: string;
}

export interface ReportPreviousActionItem {
  logId: string;
  actorName: string;
  actorRole: string;
  action: string;
  note: string | null;
  createdAt: string;
}

export interface ModerationReportGroup {
  latestReportId: string;
  targetType: ReportTargetType;
  targetId: string;
  campusId: string | null;
  latestReason: ReportReason;
  reportCount: number;
  status: ReportResolutionStatus;
  previewText: string | null;
  isHidden: boolean;
  latestReportedAt: string;
  individualReports: IndividualReportItem[];
  previousActions: ReportPreviousActionItem[];
}
