"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { REPORT_REASONS, type ReportReason } from "@/modules/reports/types";
import type { AdminQueueDecision } from "./types";

const VALID_REASONS = new Set<string>(REPORT_REASONS);

/**
 * Resolves an abuse report with Hide (soft delete + reason) or Keep.
 * Writes an immutable audit log entry inside Postgres.
 */
export async function resolveReportAction(input: {
  reportId: string;
  decision: AdminQueueDecision;
  reason?: ReportReason;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (input.decision !== "hide" && input.decision !== "keep") {
    return { ok: false, message: "Invalid moderation action." };
  }
  if (input.decision === "hide" && (!input.reason || !VALID_REASONS.has(input.reason))) {
    return { ok: false, message: "Pick a reason before hiding this item." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { error } = await supabase.rpc("admin_resolve_report", {
    p_report_id: input.reportId,
    p_decision: input.decision,
    p_reason: input.decision === "hide" ? input.reason : null,
  });

  if (error) {
    return { ok: false, message: "Could not apply action. Check your admin scope." };
  }

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/places");
  revalidatePath("/complaints");
  return { ok: true };
}

/**
 * Submits a temporary privilege request to the moderator (respects 3/day & 20/week trigger).
 */
export async function requestTempPrivilegeAction(input: {
  privilege: string;
  reason: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const privilege = input.privilege.trim();
  const reason = input.reason.trim();
  if (!privilege) return { ok: false, message: "Pick a privilege to request." };
  if (reason.length < 5 || reason.length > 500) {
    return { ok: false, message: "Explain why you need it (5 to 500 characters)." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("admin_request_temp_privilege", {
    p_privilege: privilege,
    p_reason: reason,
  });

  if (error) {
    return { ok: false, message: error.message || "Could not submit request." };
  }

  revalidatePath("/admin");
  revalidatePath("/moderator");
  return { ok: true };
}

/**
 * Uses an active 'send_password_reset' temporary grant (verified & logged
 * irreversibly in Postgres) to email a student a password reset link.
 * Admins NEVER set another user's password directly.
 */
export async function sendPasswordResetLinkWithGrantAction(
  targetEmail: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const cleanEmail = targetEmail.trim().toLowerCase();
  if (cleanEmail.length < 3 || !cleanEmail.includes("@")) {
    return { ok: false, message: "Enter a valid email address." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error: authError } = await supabase.rpc(
    "admin_authorize_password_reset_link",
    { p_target_email: cleanEmail }
  );

  if (authError) {
    return {
      ok: false,
      message: authError.message || "You do not have an active password reset grant.",
    };
  }

  const headerStore = await headers();
  const origin = headerStore.get("origin");
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  const baseUrl =
    origin && /^https?:\/\/[^/\s]+$/i.test(origin)
      ? origin
      : host
        ? `${proto}://${host}`
        : "http://localhost:3000";

  await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: `${baseUrl}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
  });

  revalidatePath("/moderator");
  return { ok: true };
}

export async function hideDisputedNoticeAction(input: {
  postId: string;
  reason: ReportReason;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!VALID_REASONS.has(input.reason)) {
    return { ok: false, message: "Pick a valid hide reason." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { error } = await supabase.rpc("admin_hide_disputed_notice", {
    p_post_id: input.postId,
    p_reason: input.reason,
  });

  if (error) {
    return { ok: false, message: "Could not hide this notice. Check your admin scope." };
  }

  revalidatePath("/admin");
  revalidatePath("/");
  return { ok: true };
}

export async function renameNameRecordAction(input: {
  kind: "faculty" | "department";
  id: string;
  newName: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const clean = input.newName.trim().replace(/\s+/g, " ");
  if (clean.length < 2 || clean.length > 120) {
    return { ok: false, message: "Name must be between 2 and 120 characters." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const rpcName =
    input.kind === "faculty" ? "admin_rename_faculty" : "admin_rename_department";
  const paramName =
    input.kind === "faculty" ? "p_faculty_id" : "p_department_id";

  const { error } = await supabase.rpc(rpcName, {
    [paramName]: input.id,
    p_new_name: clean,
  });

  if (error) {
    return { ok: false, message: "Could not rename record. Check your campus scope." };
  }

  revalidatePath("/admin");
  revalidatePath("/me");
  return { ok: true };
}

export async function mergeNameRecordsAction(input: {
  kind: "faculty" | "department";
  sourceId: string;
  targetId: string;
}): Promise<{ ok: true; profilesUpdated: number } | { ok: false; message: string }> {
  if (input.sourceId === input.targetId) {
    return { ok: false, message: "Choose two different records to merge." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const rpcName =
    input.kind === "faculty"
      ? "profiles_merge_faculties"
      : "profiles_merge_departments";

  const { data, error } = await supabase.rpc(rpcName, {
    p_source_id: input.sourceId,
    p_target_id: input.targetId,
  });

  if (error) {
    return { ok: false, message: "Could not merge records. Check scope for both campuses." };
  }

  revalidatePath("/admin");
  revalidatePath("/me");
  return { ok: true, profilesUpdated: Number(data ?? 0) };
}
