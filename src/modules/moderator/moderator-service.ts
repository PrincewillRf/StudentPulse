import { fetchGeneralComplaintsForModeration } from "@/modules/complaints/complaints-service";
import type { ComplaintModerationRecord } from "@/modules/complaints/types";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchModules, fetchMyRole } from "@/modules/core/core-service";
import type { TempGrantDurationHours, TempGrantStatus } from "@/modules/core/types";
import { fetchReportedYarnThreads } from "@/modules/messages/messages-service";
import type { ReportedYarnThreadRow } from "@/modules/messages/types";
import { fetchFareComplaintsForModeration } from "@/modules/transport/transport-service";
import type { FareComplaintModerationRecord } from "@/modules/transport/types";
import {
  AUDIT_PAGE_SIZE,
  type EscalatedComplaintRow,
  type ModeratorAdminRow,
  type ModeratorAuditRow,
  type ModeratorModuleRow,
  type ModeratorTempGrantRow,
  type PurgePreviewCounts,
} from "./types";

/**
 * Server-side data access for the Step 8 Moderator console.
 * Every query uses parameterized Supabase SDK / RPC calls and is gated
 * by core_is_moderator() inside Postgres.
 */

export function getServerTimestampMs(): number {
  return Date.now();
}

export async function isCurrentUserModerator(): Promise<boolean> {
  const roleRecord = await fetchMyRole();
  return roleRecord?.role === "moderator";
}

export async function fetchModeratorModules(): Promise<ModeratorModuleRow[]> {
  const modules = await fetchModules();
  return modules.map((mod) => ({
    id: mod.id,
    label: mod.label,
    description: mod.description ?? "",
    isEnabled: Boolean(mod.isEnabled),
    permissionSlot: mod.permissionSlot,
    settings:
      mod.settings && typeof mod.settings === "object" && !Array.isArray(mod.settings)
        ? mod.settings
        : {},
  }));
}

export async function fetchModeratorAdmins(): Promise<ModeratorAdminRow[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("moderator_list_admins");
  if (error || !data) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    userId: String(row.user_id),
    displayName: String(row.display_name ?? "Account"),
    role: row.role === "moderator" ? "moderator" : "admin",
    campuses: Array.isArray(row.campuses) ? (row.campuses as string[]) : [],
    modules: Array.isArray(row.modules) ? (row.modules as string[]) : [],
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    isFrozen: Boolean(row.is_frozen),
    frozenAt: row.frozen_at ? String(row.frozen_at) : null,
    dailyRequestLimit: Number(row.daily_request_limit ?? 3),
    weeklyRequestLimit: Number(row.weekly_request_limit ?? 20),
    requestsLast24h: Number(row.requests_last_24h ?? 0),
    requestsLast7d: Number(row.requests_last_7d ?? 0),
    lastActiveAt: row.last_active_at ? String(row.last_active_at) : null,
  }));
}

export async function fetchModeratorTempGrants(): Promise<ModeratorTempGrantRow[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("moderator_list_temp_grants");
  if (error || !data) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    grantId: String(row.grant_id),
    adminId: String(row.admin_id),
    adminName: String(row.admin_name ?? "Admin"),
    privilege: String(row.privilege ?? ""),
    reason: String(row.reason ?? ""),
    status: String(row.status ?? "pending") as TempGrantStatus,
    durationHours: row.duration_hours ? (Number(row.duration_hours) as TempGrantDurationHours) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    reviewNote: row.review_note ? String(row.review_note) : null,
    createdAt: String(row.created_at),
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    requestsLast24h: Number(row.requests_last_24h ?? 0),
    requestsLast7d: Number(row.requests_last_7d ?? 0),
    dailyLimit: Number(row.daily_limit ?? 3),
    weeklyLimit: Number(row.weekly_limit ?? 20),
  }));
}

export async function fetchModeratorAuditLog(filters?: {
  limit?: number;
  offset?: number;
  actorId?: string | null;
  campusId?: string | null;
  since?: string | null;
}): Promise<ModeratorAuditRow[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("moderator_list_audit_log", {
    p_limit: filters?.limit ?? AUDIT_PAGE_SIZE,
    p_offset: filters?.offset ?? 0,
    p_actor_id: filters?.actorId || null,
    p_campus_id: filters?.campusId || null,
    p_since: filters?.since || null,
  });

  if (error || !data) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    logId: String(row.log_id),
    actorId: row.actor_id ? String(row.actor_id) : null,
    actorName: String(row.actor_name ?? "System"),
    actorRole: String(row.actor_role ?? "system"),
    action: String(row.action ?? ""),
    targetModule: String(row.target_module ?? ""),
    targetTable: row.target_table ? String(row.target_table) : null,
    targetId: row.target_id ? String(row.target_id) : null,
    campusId: row.campus_id ? String(row.campus_id) : null,
    beforeState: (row.before_state as Record<string, unknown> | null) ?? null,
    afterState: (row.after_state as Record<string, unknown> | null) ?? null,
    isReversible: Boolean(row.is_reversible),
    note: row.note ? String(row.note) : null,
    createdAt: String(row.created_at),
    totalCount: Number(row.total_count ?? 0),
  }));
}

export async function fetchPurgePreviewCounts(): Promise<PurgePreviewCounts> {
  const empty: PurgePreviewCounts = {
    posts: 0,
    comments: 0,
    fareComplaints: 0,
    places: 0,
    reviews: 0,
    complaints: 0,
  };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return empty;

  const { data, error } = await supabase.rpc("moderator_preview_purge_old_content");
  if (error || !data) return empty;

  const obj = data as Record<string, unknown>;
  return {
    posts: Number(obj.posts ?? 0),
    comments: Number(obj.comments ?? 0),
    fareComplaints: Number(obj.fare_complaints ?? 0),
    places: Number(obj.places ?? 0),
    reviews: Number(obj.reviews ?? 0),
    complaints: Number(obj.complaints ?? 0),
  };
}

export async function fetchEscalatedComplaints(): Promise<EscalatedComplaintRow[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("moderator_list_escalated_complaints");
  if (error || !data) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    complaintId: String(row.complaint_id),
    campusId: String(row.campus_id),
    category: String(row.category ?? "Other"),
    body: String(row.body ?? ""),
    isAnonymous: Boolean(row.is_anonymous),
    status: String(row.status ?? "open"),
    escalationNote: row.escalation_note ? String(row.escalation_note) : null,
    escalatedAt: row.escalated_at ? String(row.escalated_at) : null,
    removedAt: row.removed_at ? String(row.removed_at) : null,
  }));
}

export async function fetchModeratorFareComplaints(): Promise<
  FareComplaintModerationRecord[]
> {
  return fetchFareComplaintsForModeration();
}

export async function fetchModeratorGeneralComplaints(): Promise<
  ComplaintModerationRecord[]
> {
  return fetchGeneralComplaintsForModeration();
}

export async function fetchModeratorReportedYarns(): Promise<ReportedYarnThreadRow[]> {
  return fetchReportedYarnThreads();
}


