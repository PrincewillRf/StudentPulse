import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import type {
  IndividualReportItem,
  ModerationReportGroup,
  ReportPreviousActionItem,
  ReportReason,
  ReportResolutionStatus,
  ReportTargetType,
} from "./types";

function asIndividualReports(raw: unknown): IndividualReportItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      reportId: String(row.report_id ?? ""),
      reporterId: String(row.reporter_id ?? ""),
      reporterName: String(row.reporter_name ?? "Student"),
      reason: String(row.reason ?? "Other") as ReportReason,
      note: row.note ? String(row.note) : null,
      status: String(row.status ?? "open") as ReportResolutionStatus,
      createdAt: String(row.created_at ?? ""),
    };
  });
}

function asPreviousActions(raw: unknown): ReportPreviousActionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      logId: String(row.log_id ?? ""),
      actorName: String(row.actor_name ?? "System"),
      actorRole: String(row.actor_role ?? "system"),
      action: String(row.action ?? ""),
      note: row.note ? String(row.note) : null,
      createdAt: String(row.created_at ?? ""),
    };
  });
}

/**
 * Fetches reports grouped by target (one queue entry per target, preserving
 * every individual report and recent moderation action) for BOTH active
 * reports-scoped Admins and Moderators.
 *
 * Falls back gracefully to admin_list_open_reports() if migration 0016 has not
 * yet been applied on the connected Supabase dev project.
 */
export async function fetchModerationReportGroups(
  status: "open" | "kept" | "hidden" | "all" = "open"
): Promise<ModerationReportGroup[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("moderation_list_report_groups", {
    p_status: status,
  });

  if (!error && Array.isArray(data)) {
    return (data as Record<string, unknown>[]).map((row) => ({
      latestReportId: String(row.latest_report_id),
      targetType: String(row.target_type) as ReportTargetType,
      targetId: String(row.target_id),
      campusId: row.campus_id ? String(row.campus_id) : null,
      latestReason: String(row.latest_reason ?? "Other") as ReportReason,
      reportCount: Number(row.report_count ?? 1),
      status: String(row.status ?? "open") as ReportResolutionStatus,
      previewText: row.preview_text ? String(row.preview_text) : null,
      isHidden: Boolean(row.is_hidden),
      latestReportedAt: String(row.latest_reported_at ?? ""),
      individualReports: asIndividualReports(row.individual_reports),
      previousActions: asPreviousActions(row.previous_actions),
    }));
  }

  // Fallback for pre-0016 databases: only open reports exist in admin_list_open_reports().
  // Group them client-side by (target_type, target_id) so duplicate cards never appear.
  if (status !== "open" && status !== "all") return [];
  const fallback = await supabase.rpc("admin_list_open_reports");
  if (fallback.error || !Array.isArray(fallback.data)) return [];

  const groups = new Map<string, ModerationReportGroup>();
  for (const raw of fallback.data as Record<string, unknown>[]) {
    const targetType = String(raw.target_type) as ReportTargetType;
    const targetId = String(raw.target_id);
    const key = `${targetType}:${targetId}`;
    const reportId = String(raw.report_id);
    const reason = String(raw.reason ?? "Other") as ReportReason;
    const note = raw.note ? String(raw.note) : null;
    const createdAt = String(raw.created_at ?? "");

    const existing = groups.get(key);
    const individual: IndividualReportItem = {
      reportId,
      reporterId: "",
      reporterName: "Student",
      reason,
      note,
      status: "open",
      createdAt,
    };

    if (!existing) {
      groups.set(key, {
        latestReportId: reportId,
        targetType,
        targetId,
        campusId: raw.campus_id ? String(raw.campus_id) : null,
        latestReason: reason,
        reportCount: Number(raw.reporter_count ?? 1),
        status: "open",
        previewText: raw.preview_text ? String(raw.preview_text) : null,
        isHidden: Boolean(raw.is_auto_hidden),
        latestReportedAt: createdAt,
        individualReports: [individual],
        previousActions: [],
      });
    } else {
      existing.individualReports.push(individual);
      existing.reportCount = Math.max(
        existing.reportCount,
        existing.individualReports.length
      );
    }
  }

  return Array.from(groups.values());
}
