import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchModules } from "@/modules/core/core-service";
import type {
  ReportedYarnThreadRow,
  YarnMessageRecord,
  YarnThreadSummary,
} from "./types";

/**
 * Server-side read helpers for the dormant Yarn (messages) module.
 * All queries go through parameterized SECURITY DEFINER RPCs enforcing
 * core_is_module_enabled('messages') and participant/moderator isolation.
 */

export function getYarnTimestampMs(): number {
  return Date.now();
}

export async function fetchIsYarnEnabled(): Promise<boolean> {
  const modules = await fetchModules();
  const messagesMod = modules.find((m) => m.id === "messages");
  return Boolean(messagesMod?.isEnabled);
}

export async function fetchMyYarnThreads(): Promise<YarnThreadSummary[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase.rpc("messages_list_my_threads");
  if (error || !data || !Array.isArray(data)) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    threadId: String(row.thread_id),
    peerId: String(row.peer_id),
    peerDisplayName: String(row.peer_display_name ?? "Student"),
    lastMessageBody: row.last_message_body ? String(row.last_message_body) : null,
    lastMessageAt: String(row.last_message_at),
    lastMessageExpiresAt: row.last_message_expires_at
      ? String(row.last_message_expires_at)
      : null,
    isBlockedByMe: Boolean(row.is_blocked_by_me),
    hasBlockedMe: Boolean(row.has_blocked_me),
    hasOpenReportByMe: Boolean(row.has_open_report_by_me),
  }));
}

export async function fetchYarnMessages(
  threadId: string
): Promise<YarnMessageRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase.rpc("messages_get_thread_messages", {
    p_thread_id: threadId.trim(),
  });
  if (error || !data || !Array.isArray(data)) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    messageId: String(row.message_id),
    senderId: String(row.sender_id),
    body: String(row.body ?? ""),
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  }));
}

/**
 * Per-thread unread counts for the signed-in student (migration 0024).
 * Fails soft to an empty map when 0024 has not been applied yet (PGRST202),
 * so the dormant Yarn UI never breaks.
 */
export async function fetchYarnUnreadCounts(): Promise<Record<string, number>> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return {};

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return {};

  const { data, error } = await supabase.rpc("messages_thread_unread_counts");
  if (error || !Array.isArray(data)) return {};

  const counts: Record<string, number> = {};
  for (const row of data as Record<string, unknown>[]) {
    counts[String(row.thread_id)] = Number(row.unread_count ?? 0);
  }
  return counts;
}

/** Total unread Yarn messages for the header badge; 0 when unavailable. */
export async function fetchYarnUnreadTotal(): Promise<number> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return 0;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return 0;

  const { data, error } = await supabase.rpc("messages_unread_total");
  if (error) return 0;
  const total = Number(data ?? 0);
  return Number.isFinite(total) ? total : 0;
}

/**
 * Moderator-only list of REPORTED Yarn conversations (evidence-held from 24h wipe).
 * Admins are blocked inside Postgres.
 */
export async function fetchReportedYarnThreads(): Promise<ReportedYarnThreadRow[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase.rpc("messages_moderator_list_reported");
  if (error || !data || !Array.isArray(data)) return [];

  return (data as Record<string, unknown>[]).map((row) => ({
    reportId: String(row.report_id),
    threadId: String(row.thread_id),
    reporterName: String(row.reporter_name ?? "Student"),
    reason: String(row.reason ?? "Other"),
    note: row.note ? String(row.note) : null,
    messageCount: Number(row.message_count ?? 0),
    createdAt: String(row.created_at),
  }));
}
