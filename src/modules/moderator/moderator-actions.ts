"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import type { TempGrantDurationHours } from "@/modules/core/types";
import { parseModuleSettingsJson } from "./moderator-utils";
import {
  AUDIT_PAGE_SIZE,
  type ModeratorAuditRow,
  type PrivateLookupResult,
  type PurgePreviewCounts,
  type RollbackPreviewCounts,
} from "./types";

/**
 * Server Actions for Step 8 Moderator screen.
 * All permissions are re-enforced in Postgres via core_is_moderator().
 */

function revalidateModeratorPaths() {
  revalidatePath("/moderator");
  revalidatePath("/admin");
  revalidatePath("/me");
  revalidatePath("/");
  revalidatePath("/transport");
  revalidatePath("/messages");
  revalidatePath("/posts/[id]", "page");
}

export async function toggleModuleAction(input: {
  moduleId: string;
  isEnabled: boolean;
  settingsJson?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  let settings: Record<string, unknown> | null = null;
  if (input.settingsJson !== undefined) {
    const parsed = parseModuleSettingsJson(input.settingsJson);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    settings = parsed.value;
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("moderator_toggle_module", {
    p_module_id: input.moduleId,
    p_is_enabled: input.isEnabled,
    p_settings: settings,
  });

  if (error) return { ok: false, message: "Could not update module. Moderator access required." };

  revalidateModeratorPaths();
  return { ok: true };
}

export async function lookupUserByEmailAction(email: string): Promise<
  | {
      ok: true;
      user: {
        userId: string;
        email: string;
        displayName: string;
        currentRole: string;
      };
    }
  | { ok: false; message: string }
> {
  const clean = email.trim().toLowerCase();
  if (clean.length < 3 || !clean.includes("@")) {
    return { ok: false, message: "Enter a valid email address." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("moderator_lookup_user_id_by_email", {
    p_email: clean,
  });

  if (error) return { ok: false, message: "Could not look up that email." };
  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!row) return { ok: false, message: "No account found with that email." };

  return {
    ok: true,
    user: {
      userId: String(row.user_id),
      email: String(row.email),
      displayName: String(row.display_name ?? "Student"),
      currentRole: String(row.user_role ?? "student"),
    },
  };
}

export async function setAdminScopeAction(input: {
  userId: string;
  campuses: string[];
  modules: string[];
  expiresAt: string | null;
  dailyLimit: number;
  weeklyLimit: number;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("moderator_set_admin_scope", {
    p_user_id: input.userId,
    p_campuses: input.campuses,
    p_modules: input.modules,
    p_expires_at: input.expiresAt || null,
    p_daily_limit: input.dailyLimit,
    p_weekly_limit: input.weeklyLimit,
  });

  if (error) return { ok: false, message: error.message || "Could not update admin scope." };

  revalidateModeratorPaths();
  return { ok: true };
}

export async function removeAdminAction(input: {
  userId: string;
  reason?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("moderator_remove_admin", {
    p_user_id: input.userId,
    p_reason: input.reason ?? null,
  });

  if (error) return { ok: false, message: error.message || "Could not remove admin role." };

  revalidateModeratorPaths();
  return { ok: true };
}

export async function setAdminFrozenAction(input: {
  userId: string;
  isFrozen: boolean;
  reason?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("moderator_set_admin_frozen", {
    p_user_id: input.userId,
    p_is_frozen: input.isFrozen,
    p_reason: input.reason ?? null,
  });

  if (error) return { ok: false, message: error.message || "Could not update admin freeze status." };

  revalidateModeratorPaths();
  return { ok: true };
}

export async function reviewTempGrantAction(input: {
  grantId: string;
  decision: "approved" | "denied" | "revoked";
  durationHours?: TempGrantDurationHours;
  note?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("moderator_review_temp_grant", {
    p_grant_id: input.grantId,
    p_decision: input.decision,
    p_duration_hours: input.decision === "approved" ? (input.durationHours ?? 24) : null,
    p_note: input.note ?? null,
  });

  if (error) return { ok: false, message: error.message || "Could not review request." };

  revalidateModeratorPaths();
  return { ok: true };
}

export async function loadAuditLogPageAction(input: {
  offset: number;
  actorId?: string | null;
  campusId?: string | null;
  since?: string | null;
}): Promise<{ ok: true; rows: ModeratorAuditRow[] } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("moderator_list_audit_log", {
    p_limit: AUDIT_PAGE_SIZE,
    p_offset: Math.max(0, input.offset),
    p_actor_id: input.actorId || null,
    p_campus_id: input.campusId || null,
    p_since: input.since || null,
  });

  if (error) return { ok: false, message: "Could not load audit log." };

  const rows: ModeratorAuditRow[] = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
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

  return { ok: true, rows };
}

export async function undoAuditAction(input: {
  logId: string;
  reason?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("moderator_undo_audit_action", {
    p_log_id: input.logId,
    p_reason: input.reason ?? null,
  });

  if (error) return { ok: false, message: error.message || "Could not undo this action." };

  revalidateModeratorPaths();
  return { ok: true };
}

export async function previewRollbackAction(input: {
  adminId: string;
  sinceIso: string;
}): Promise<{ ok: true; counts: RollbackPreviewCounts } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("moderator_preview_rollback_since", {
    p_admin_id: input.adminId,
    p_since: input.sinceIso,
  });

  if (error || !data) return { ok: false, message: "Could not preview rollback." };
  const obj = data as Record<string, unknown>;
  return {
    ok: true,
    counts: {
      posts: Number(obj.posts ?? 0),
      comments: Number(obj.comments ?? 0),
      fareComplaints: Number(obj.fare_complaints ?? 0),
      places: Number(obj.places ?? 0),
      complaints: Number(obj.complaints ?? 0),
      nameEdits: Number(obj.name_edits ?? 0),
      total: Number(obj.total ?? 0),
    },
  };
}

export async function rollbackAdminSinceAction(input: {
  adminId: string;
  sinceIso: string;
  reason?: string;
}): Promise<{ ok: true; undoneCount: number } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("moderator_rollback_admin_since", {
    p_admin_id: input.adminId,
    p_since: input.sinceIso,
    p_reason: input.reason ?? null,
  });

  if (error) return { ok: false, message: error.message || "Could not roll back actions." };

  revalidateModeratorPaths();
  return { ok: true, undoneCount: Number(data ?? 0) };
}

export async function viewPrivateContactAction(input: {
  targetUserId: string;
  reason: string;
}): Promise<{ ok: true; data: PrivateLookupResult } | { ok: false; message: string }> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    return { ok: false, message: "Enter a reason (at least 5 characters) — this view is logged." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("profiles_moderator_view_private", {
    p_target_user_id: input.targetUserId.trim(),
    p_reason: cleanReason,
  });

  if (error) return { ok: false, message: error.message || "Could not load private details." };
  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!row) return { ok: false, message: "No user found with that ID." };

  revalidatePath("/moderator");
  return {
    ok: true,
    data: {
      userId: String(row.user_id),
      email: row.email ? String(row.email) : null,
      matricNumber: row.matric_number ? String(row.matric_number) : null,
    },
  };
}

export async function purgeOldContentAction(
  confirmText: string
): Promise<{ ok: true; counts: PurgePreviewCounts } | { ok: false; message: string }> {
  if (confirmText.trim() !== "PURGE") {
    return { ok: false, message: "Type PURGE exactly to confirm permanent deletion." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("moderator_purge_old_content", {
    p_confirm_text: confirmText.trim(),
  });

  if (error || !data) return { ok: false, message: error?.message || "Could not purge content." };
  const obj = data as Record<string, unknown>;

  revalidateModeratorPaths();
  return {
    ok: true,
    counts: {
      posts: Number(obj.posts ?? 0),
      comments: Number(obj.comments ?? 0),
      fareComplaints: Number(obj.fare_complaints ?? 0),
      places: Number(obj.places ?? 0),
      reviews: Number(obj.reviews ?? 0),
      complaints: Number(obj.complaints ?? 0),
    },
  };
}
