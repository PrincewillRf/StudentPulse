import type { TempGrantDurationHours, TempGrantStatus } from "@/modules/core/types";
import type { ReportReason, ReportTargetType } from "@/modules/reports/types";

/**
 * Types owned by the admin module (UI shell & orchestration only).
 * Admin owns NO database tables directly.
 */

export interface AdminTempGrantRow {
  id: string;
  privilege: string;
  reason: string;
  status: TempGrantStatus;
  durationHours: TempGrantDurationHours | null;
  expiresAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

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

export const FROZEN_ADMIN_CONSOLE_MESSAGE =
  "Admin console access freezed, Contact relevant authorities for resolution";

export interface AdminScopeBannerInfo {
  role: "admin" | "moderator";
  campuses: string[];
  modules: string[];
  isFrozen?: boolean;
}
