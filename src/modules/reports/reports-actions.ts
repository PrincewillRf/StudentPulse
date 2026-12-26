"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { validateReportInput } from "./validation";
import type { SubmitReportInput, SubmitReportResult } from "./types";

/**
 * Submits a report via the parameterized reports_submit RPC.
 * 3 reports from 3 distinct accounts automatically hide the post or comment.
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

  if (error || !data) {
    return {
      ok: false,
      message: "Could not submit your report right now. Try again.",
    };
  }

  const parsed = data as { report_count?: number; auto_hidden?: boolean };
  revalidatePath("/");
  return {
    ok: true,
    reportCount: Number(parsed.report_count ?? 1),
    autoHidden: Boolean(parsed.auto_hidden),
  };
}
