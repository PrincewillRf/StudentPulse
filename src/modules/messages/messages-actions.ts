"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { REPORT_REASONS } from "@/modules/reports/types";
import { validateYarnMessageBody } from "./messages-utils";
import type {
  ModeratorYarnMessageRow,
  YarnMessageRecord,
  YarnRecipientOption,
} from "./types";

/**
 * Server Actions for Yarn (dormant 24-hour 1-on-1 messaging module).
 * Every operation goes through parameterized SECURITY DEFINER RPCs enforcing
 * core_is_module_enabled('messages'), block checks, rate limits, and audit logs.
 */

export async function searchYarnRecipientsAction(
  query: string
): Promise<
  { ok: true; users: YarnRecipientOption[] } | { ok: false; message: string }
> {
  const clean = query.trim();
  if (clean.length < 2) return { ok: true, users: [] };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_search_recipients", {
    p_query: clean,
  });
  if (error) return { ok: false, message: error.message || "Could not search students." };

  return {
    ok: true,
    users: (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map(
      (row) => ({
        userId: String(row.user_id),
        displayName: String(row.display_name ?? "Student"),
        homeCampusId: String(row.home_campus_id ?? ""),
      })
    ),
  };
}

export async function loadYarnThreadMessagesAction(
  threadId: string
): Promise<
  { ok: true; messages: YarnMessageRecord[] } | { ok: false; message: string }
> {
  const cleanId = threadId.trim();
  if (!cleanId) return { ok: false, message: "Invalid conversation." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_get_thread_messages", {
    p_thread_id: cleanId,
  });
  if (error) return { ok: false, message: error.message || "Could not load messages." };

  return {
    ok: true,
    messages: (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map(
      (row) => ({
        messageId: String(row.message_id),
        senderId: String(row.sender_id),
        body: String(row.body ?? ""),
        createdAt: String(row.created_at),
        expiresAt: String(row.expires_at),
      })
    ),
  };
}

export async function sendYarnMessageAction(input: {
  recipientId: string;
  body: string;
}): Promise<
  | { ok: true; threadId: string; messageId: string; expiresAt: string }
  | { ok: false; message: string }
> {
  const check = validateYarnMessageBody(input.body);
  if (!check.ok) return check;

  const recipientId = input.recipientId.trim();
  if (!recipientId) return { ok: false, message: "Pick a student to Yarn with." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_send_message", {
    p_recipient_id: recipientId,
    p_body: check.body,
  });
  if (error || !data) {
    return { ok: false, message: error?.message || "Could not send message." };
  }

  const obj = data as Record<string, unknown>;
  revalidatePath("/messages");
  return {
    ok: true,
    threadId: String(obj.thread_id),
    messageId: String(obj.message_id),
    expiresAt: String(obj.expires_at),
  };
}

export async function setYarnBlockAction(input: {
  targetUserId: string;
  blocked: boolean;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("messages_set_block", {
    p_target_user_id: input.targetUserId.trim(),
    p_blocked: Boolean(input.blocked),
  });
  if (error) return { ok: false, message: error.message || "Could not update block setting." };

  revalidatePath("/messages");
  return { ok: true };
}

export async function reportYarnThreadAction(input: {
  threadId: string;
  reason: string;
  note?: string;
}): Promise<{ ok: true; reportId: string } | { ok: false; message: string }> {
  const reason = input.reason.trim();
  if (!REPORT_REASONS.includes(reason as (typeof REPORT_REASONS)[number])) {
    return { ok: false, message: "Pick a valid report reason." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_report_thread", {
    p_thread_id: input.threadId.trim(),
    p_reason: reason,
    p_note: input.note?.trim() || null,
  });
  if (error || !data) {
    return { ok: false, message: error?.message || "Could not report this Yarn." };
  }

  revalidatePath("/messages");
  revalidatePath("/moderator");
  return { ok: true, reportId: String(data) };
}

export async function moderatorViewReportedYarnAction(input: {
  threadId: string;
  reason: string;
}): Promise<
  { ok: true; messages: ModeratorYarnMessageRow[] } | { ok: false; message: string }
> {
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    return {
      ok: false,
      message: "Enter a reason (at least 5 characters) — this view is permanently logged.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_moderator_view_reported_thread", {
    p_thread_id: input.threadId.trim(),
    p_reason: cleanReason,
  });
  if (error) {
    return { ok: false, message: error.message || "Could not open reported Yarn." };
  }

  revalidatePath("/moderator");
  return {
    ok: true,
    messages: (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map(
      (row) => ({
        messageId: String(row.message_id),
        senderName: String(row.sender_name ?? "Student"),
        body: String(row.body ?? ""),
        createdAt: String(row.created_at),
        expiresAt: String(row.expires_at),
      })
    ),
  };
}

export async function moderatorResolveYarnReportAction(input: {
  threadId: string;
  note?: string;
}): Promise<
  { ok: true; resolvedReports: number; purgedExpiredMessages: number } | { ok: false; message: string }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_moderator_resolve_report", {
    p_thread_id: input.threadId.trim(),
    p_resolution_note: input.note?.trim() || null,
  });
  if (error || !data) {
    return { ok: false, message: error?.message || "Could not resolve Yarn report." };
  }

  const obj = data as Record<string, unknown>;
  revalidatePath("/moderator");
  return {
    ok: true,
    resolvedReports: Number(obj.resolved_reports ?? 0),
    purgedExpiredMessages: Number(obj.purged_expired_messages ?? 0),
  };
}

export async function moderatorPurgeExpiredYarnAction(): Promise<
  { ok: true; deletedMessages: number; deletedThreads: number } | { ok: false; message: string }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("messages_purge_expired");
  if (error || !data) {
    return { ok: false, message: error?.message || "Could not purge expired Yarns." };
  }

  const obj = data as Record<string, unknown>;
  revalidatePath("/moderator");
  return {
    ok: true,
    deletedMessages: Number(obj.deleted_messages ?? 0),
    deletedThreads: Number(obj.deleted_threads ?? 0),
  };
}

/**
 * Polled by the Yarn screen and header badge. Returns per-thread unread
 * counts plus their total. Guests get zeros; a pending 0024 migration returns
 * ok:false so the client keeps its last good state instead of clearing badges.
 */
export async function getYarnUnreadCountsAction(): Promise<
  | { ok: true; counts: Record<string, number>; total: number }
  | { ok: false; message: string }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: true, counts: {}, total: 0 };

  const { data, error } = await supabase.rpc("messages_thread_unread_counts");
  if (error || !Array.isArray(data)) {
    return { ok: false, message: error?.message || "Yarn unread state unavailable." };
  }

  const counts: Record<string, number> = {};
  for (const row of data as Record<string, unknown>[]) {
    counts[String(row.thread_id)] = Number(row.unread_count ?? 0);
  }
  const total = Object.values(counts).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  return { ok: true, counts, total };
}

/** Marks a Yarn thread read up to now for the caller (migration 0024). */
export async function markYarnThreadReadAction(
  threadId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const cleanId = threadId.trim();
  if (!cleanId) return { ok: false, message: "Invalid conversation." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false, message: "Log in required." };

  const { error } = await supabase.rpc("messages_mark_thread_read", {
    p_thread_id: cleanId,
  });
  if (error) return { ok: false, message: error.message || "Could not update read state." };
  return { ok: true };
}
