import type { ReportReason, ReportTargetType } from "@/modules/reports/types";

/**
 * Types owned by the admin module (UI shell & orchestration only).
 * Admin owns NO database tables directly.
 */

export interface AdminReportQueueItem {
  reportId: string;
  targetType: ReportTargetType;
  targetId: string;
  campusId: string | null;
  reason: ReportReason;
  note: string | null;
  reporterCount: number;
  previewText: string | null;
  isAutoHidden: boolean;
  createdAt: string;
}

export type AdminQueueDecision = "hide" | "keep";

export interface AdminScopeBannerInfo {
  role: "admin" | "moderator";
  campuses: string[];
  modules: string[];
}
