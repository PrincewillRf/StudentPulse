import type { ReportReason, ReportTargetType } from "./types";

/**
 * Local preview report tracking used ONLY when .env.local is absent.
 * Preserves individual reports without auto-hiding reported content.
 */

export interface PreviewReport {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  note: string | null;
  createdAt: string;
}

const PREVIEW_REPORTS_KEY = "studentpulse_preview_reports_v1";

export function loadPreviewReports(): PreviewReport[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PREVIEW_REPORTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PreviewReport[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addPreviewReport(report: PreviewReport): {
  distinctCount: number;
  alreadyReported: boolean;
} {
  const existing = loadPreviewReports();
  const alreadyReported = existing.some(
    (r) =>
      r.reporterId === report.reporterId &&
      r.targetType === report.targetType &&
      r.targetId === report.targetId
  );
  const next = alreadyReported ? existing : [...existing, report];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PREVIEW_REPORTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors in preview mode.
    }
  }

  const distinct = new Set(
    next
      .filter(
        (r) =>
          r.targetType === report.targetType && r.targetId === report.targetId
      )
      .map((r) => r.reporterId)
  ).size;

  return {
    distinctCount: distinct,
    alreadyReported,
  };
}
