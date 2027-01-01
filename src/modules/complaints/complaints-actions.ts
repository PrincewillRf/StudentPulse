"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { getRateLimitMessage } from "@/modules/core/errors";
import { validateCreateComplaintInput } from "./complaints-utils";
import type { AnonymousAuthorLookupResult, ComplaintStatus } from "./types";

/**
 * Server Actions for Step 10 Complaints.
 * Every write goes through strictly parameterized SECURITY DEFINER RPCs.
 */

export async function createComplaintAction(input: {
  category: string;
  campusId: string;
  body: string;
  isAnonymous: boolean;
}): Promise<{ ok: true; complaintId: string } | { ok: false; message: string }> {
  const check = validateCreateComplaintInput(input);
  if (!check.ok) return { ok: false, message: check.message };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("complaints_create", {
    p_category: input.category,
    p_campus_id: input.campusId,
    p_body: input.body.trim(),
    p_is_anonymous: Boolean(input.isAnonymous),
  });

  if (error || !data) {
    return {
      ok: false,
      message:
        getRateLimitMessage(error) ??
        (error?.message || "Could not submit complaint."),
    };
  }

  revalidatePath("/complaints");
  return { ok: true, complaintId: String(data) };
}

export async function toggleComplaintPlusoneAction(complaintId: string): Promise<
  | { ok: true; hasPlusone: boolean; plusoneCount: number }
  | { ok: false; message: string }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("complaints_toggle_plusone", {
    p_complaint_id: complaintId,
  });

  if (error || !data) {
    return { ok: false, message: error?.message || "Could not update +1 support." };
  }

  const obj = data as Record<string, unknown>;
  revalidatePath("/complaints");
  return {
    ok: true,
    hasPlusone: Boolean(obj.has_plusone),
    plusoneCount: Number(obj.plusone_count ?? 0),
  };
}

export async function adminSetComplaintStatusAction(input: {
  complaintId: string;
  status: ComplaintStatus;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("complaints_admin_set_status", {
    p_complaint_id: input.complaintId,
    p_status: input.status,
  });

  if (error) return { ok: false, message: error.message || "Could not update status." };
  revalidatePath("/complaints");
  return { ok: true };
}

export async function adminEscalateComplaintAction(input: {
  complaintId: string;
  note?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("complaints_admin_escalate", {
    p_complaint_id: input.complaintId,
    p_note: input.note?.trim() || null,
  });

  if (error) return { ok: false, message: error.message || "Could not escalate complaint." };
  revalidatePath("/complaints");
  return { ok: true };
}

/**
 * Named interface used by Moderator console to view an anonymous complaint author.
 * Every view is permanently logged in core_audit_log inside Postgres.
 */
export async function moderatorViewAnonymousAuthorAction(input: {
  complaintId: string;
  reason: string;
}): Promise<{ ok: true; data: AnonymousAuthorLookupResult } | { ok: false; message: string }> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    return {
      ok: false,
      message: "Enter a reason (at least 5 characters) — this view is logged.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("complaints_moderator_view_author", {
    p_complaint_id: input.complaintId.trim(),
    p_reason: cleanReason,
  });

  if (error) return { ok: false, message: error.message || "Could not load complaint author." };
  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!row) return { ok: false, message: "Complaint not found." };

  revalidatePath("/moderator");
  return {
    ok: true,
    data: {
      complaintId: String(row.complaint_id),
      authorId: String(row.author_id),
      displayName: String(row.display_name ?? "Student"),
      email: row.email ? String(row.email) : null,
      isAnonymous: Boolean(row.is_anonymous),
    },
  };
}

/**
 * Audited Hide / Restore for general complaints.
 * Active scoped admins can hide visible complaints or restore admin-hidden
 * complaints in their assigned campuses. Moderators can hide or restore any
 * complaint and undo any admin action from the Audit log.
 */
export async function setComplaintVisibilityAction(input: {
  complaintId: string;
  decision: "hide" | "restore";
  reason?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (input.decision !== "hide" && input.decision !== "restore") {
    return { ok: false, message: "Invalid moderation action." };
  }
  const cleanReason = input.reason?.trim() ?? "";
  if (input.decision === "hide" && !cleanReason) {
    return { ok: false, message: "Provide a reason before hiding this complaint." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("complaints_set_visibility", {
    p_complaint_id: input.complaintId.trim(),
    p_decision: input.decision,
    p_reason: input.decision === "hide" ? cleanReason : null,
  });

  if (error) {
    return {
      ok: false,
      message: error.message || "Could not update complaint visibility.",
    };
  }

  revalidatePath("/complaints");
  revalidatePath("/me/complaints");
  revalidatePath("/admin");
  revalidatePath("/moderator");
  return { ok: true };
}

