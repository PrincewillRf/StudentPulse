"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { getRateLimitMessage } from "@/modules/core/errors";
import { validateFareAmount, validateFareComplaintInput } from "./fare-utils";

/**
 * Casts a fare vote via the parameterized transport_cast_fare_vote RPC.
 * Enforces login and 1 vote per student per route per Lagos calendar day.
 */
export async function castFareVoteAction(input: {
  routeId: string;
  amountNaira: number;
}): Promise<
  | {
      ok: true;
      voteId: string;
      amountNaira: number;
      voteDate: string;
      changesUsedToday?: number;
      changesRemaining?: number;
    }
  | { ok: false; message: string }
> {
  const check = validateFareAmount(input.amountNaira);
  if (!check.ok) {
    return check;
  }

  const routeId = input.routeId.trim();
  if (!routeId) {
    return { ok: false, message: "Invalid route." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to vote on fares." };
  }

  const { data, error } = await supabase.rpc("transport_cast_fare_vote", {
    p_route_id: routeId,
    p_amount_naira: check.amount,
  });

  if (error || !data) {
    return {
      ok: false,
      message: error?.message || "Could not save your vote. Try again.",
    };
  }

  const parsed = data as {
    vote_id?: string;
    amount_naira?: number;
    vote_date?: string;
    changes_used_today?: number;
    changes_remaining?: number;
  };

  revalidatePath("/transport");
  revalidatePath(`/transport/${routeId}`);
  revalidatePath("/");

  return {
    ok: true,
    voteId: String(parsed.vote_id ?? `vote-${Date.now()}`),
    amountNaira: Number(parsed.amount_naira ?? check.amount),
    voteDate: String(parsed.vote_date ?? ""),
    changesUsedToday:
      typeof parsed.changes_used_today === "number"
        ? parsed.changes_used_today
        : undefined,
    changesRemaining:
      typeof parsed.changes_remaining === "number"
        ? parsed.changes_remaining
        : undefined,
  };
}

/**
 * Submits a fare complaint recording the amount charged.
 */
export async function submitFareComplaintAction(input: {
  routeId: string;
  amountCharged: number;
  note: string;
}): Promise<
  | { ok: true; complaintId: string }
  | { ok: false; message: string }
> {
  const check = validateFareComplaintInput({
    amountCharged: input.amountCharged,
    note: input.note,
  });
  if (!check.ok) {
    return check;
  }

  const routeId = input.routeId.trim();
  if (!routeId) {
    return { ok: false, message: "Invalid route." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to report a fare complaint." };
  }

  const { data, error } = await supabase.rpc("transport_submit_fare_complaint", {
    p_route_id: routeId,
    p_amount_charged: check.amountCharged,
    p_note: check.note,
  });

  if (error || !data) {
    return {
      ok: false,
      message:
        getRateLimitMessage(error) ??
        error?.message ??
        "Could not submit your complaint. Try again.",
    };
  }

  revalidatePath(`/transport/${routeId}`);
  revalidatePath("/complaints");

  return { ok: true, complaintId: String(data) };
}

/**
 * Audited Hide / Restore for fare complaints (transport admins & moderators).
 */
export async function setFareComplaintVisibilityAction(input: {
  complaintId: string;
  routeId: string;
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
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { error } = await supabase.rpc(
    "transport_set_fare_complaint_visibility",
    {
      p_complaint_id: input.complaintId,
      p_decision: input.decision,
      p_reason: input.decision === "hide" ? cleanReason : null,
    }
  );

  if (error) {
    return {
      ok: false,
      message: error.message || "Could not update fare complaint visibility.",
    };
  }

  revalidatePath(`/transport/${input.routeId}`);
  revalidatePath("/complaints");
  revalidatePath("/admin");
  revalidatePath("/moderator");
  return { ok: true };
}
