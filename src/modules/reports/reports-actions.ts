"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { getRateLimitMessage } from "@/modules/core/errors";
import { mapReportSubmissionError, validateReportInput } from "./validation";
import type { SubmitReportInput, SubmitReportResult } from "./types";

/**
 * Submits a report via the parameterized reports_submit RPC.
 * Submitting a report never auto-hides content; it enters both Admin and
 * Moderator review queues immediately.
 */
export async function submitReportAction(
  input: SubmitReportInput
): Promise<SubmitReportResult | { ok: false; message: string }> {
  const check = validateReportInput(input);
  if (!check.ok) {
    return check;
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to report content." };
  }

  const d = check.data;
  const { data, error } = await supabase.rpc("reports_submit", {
    p_target_type: d.targetType,
    p_target_id: d.targetId,
    p_reason: d.reason,
    p_campus_id: d.campusId ?? null,
    p_note: d.note ?? null,
  });

  if (error) {
    return {
      ok: false,
      message: getRateLimitMessage(error) ?? mapReportSubmissionError(error),
    };
  }

  if (!data) {
    return {
      ok: false,
      message: "Report was not confirmed by the server. Please try again.",
    };
  }

  const parsed = data as {
    report_count?: number;
    already_reported?: boolean;
  };
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/moderator");
  if (d.targetType === "place") {
    revalidatePath("/places");
    revalidatePath(`/places/${d.targetId}`);
  } else if (d.targetType === "review") {
    revalidatePath("/places");
  } else if (d.targetType === "complaint") {
    revalidatePath("/complaints");
  } else if (d.targetType === "post") {
    revalidatePath(`/posts/${d.targetId}`);
  }

  return {
    ok: true,
    reportCount: Number(parsed.report_count ?? 1),
    alreadyReported: Boolean(parsed.already_reported),
  };
}
