import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchMyAdminScope, fetchMyRole } from "@/modules/core/core-service";
import { fetchDisputedNotices } from "@/modules/feed/feed-service";
import type { DisputedNoticeItem } from "@/modules/feed/types";
import type { TempGrantDurationHours, TempGrantStatus } from "@/modules/core/types";
import type { ReportReason, ReportTargetType } from "@/modules/reports/types";
import type {
  AdminReportQueueItem,
  AdminScopeBannerInfo,
  AdminTempGrantRow,
} from "./types";

/**
 * Server-side read helpers for the Step 6 minimal admin console.
 * Uses ONLY named interfaces / scoped RPCs — never queries another module's
 * tables directly.
 */

export async function fetchAdminSessionInfo(): Promise<AdminScopeBannerInfo | null> {
  const roleRecord = await fetchMyRole();
  if (!roleRecord) return null;

  if (roleRecord.role === "moderator") {
    return {
      role: "moderator",
      campuses: ["all"],
      modules: ["all"],
    };
  }

  if (roleRecord.role === "admin") {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return null;

    // Check active/unfrozen/unexpired state inside Postgres (avoids Date.now()
    // during Next.js 16 prerendering and relies on the DB clock for security).
    const [{ data: isActive }, scope] = await Promise.all([
      supabase.rpc("core_is_active_admin"),
      fetchMyAdminScope(),
    ]);

    if (!isActive || !scope || scope.isFrozen) return null;
    return {
      role: "admin",
      campuses: scope.campuses,
      modules: scope.modules,
    };
  }

  return null;
}

export async function fetchAdminOpenReports(): Promise<AdminReportQueueItem[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("admin_list_open_reports");
  if (error || !data) return [];

  return (data as Array<{
    report_id: string;
    target_type: ReportTargetType;
    target_id: string;
    campus_id: string | null;
    reason: ReportReason;
    note: string | null;
    reporter_count: number;
    preview_text: string | null;
    is_auto_hidden: boolean;
    created_at: string;
  }>).map((row) => ({
    reportId: row.report_id,
    targetType: row.target_type,
    targetId: row.target_id,
    campusId: row.campus_id,
    reason: row.reason,
    note: row.note,
    reporterCount: row.reporter_count ?? 1,
    previewText: row.preview_text,
    isAutoHidden: Boolean(row.is_auto_hidden),
    createdAt: row.created_at,
  }));
}

export async function fetchAdminDisputedNotices(): Promise<DisputedNoticeItem[]> {
  // Reuse feed module's named interface directly.
  return fetchDisputedNotices();
}

export function getAdminTimestampMs(): number {
  return Date.now();
}

/**
 * Fetches the current admin's own temporary privilege requests & active grants.
 * Uses core_temp_grants RLS (strictly own rows for admins).
 */
export async function fetchMyAdminTempGrants(): Promise<AdminTempGrantRow[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("core_temp_grants")
    .select("id, privilege, reason, status, duration_hours, expires_at, review_note, created_at")
    .eq("admin_id", userData.user.id)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    privilege: row.privilege,
    reason: row.reason,
    status: row.status as TempGrantStatus,
    durationHours: row.duration_hours ? (Number(row.duration_hours) as TempGrantDurationHours) : null,
    expiresAt: row.expires_at,
    reviewNote: row.review_note,
    createdAt: row.created_at,
  }));
}
