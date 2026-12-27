import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { buildFollowLookupSets } from "./follow-utils";
import type {
  FollowLookupSets,
  FollowRecord,
  FollowTargetType,
  NotificationRecord,
} from "./types";

/**
 * Parameterized server-side reads for Step 11 Follow & notifications.
 * Named interfaces for Feed ("For you"), /me (unread badge), /places/[id], /posts/[id].
 */

export async function fetchMyFollows(): Promise<FollowRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("follow_follows")
    .select("id, target_type, target_id, label, created_at")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: false });

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    targetType: row.target_type as FollowTargetType,
    targetId: row.target_id,
    label: row.label,
    createdAt: row.created_at,
  }));
}

export async function fetchMyFollowLookupSets(): Promise<FollowLookupSets> {
  const follows = await fetchMyFollows();
  return buildFollowLookupSets(follows);
}

export async function fetchIsFollowingTarget(
  targetType: FollowTargetType,
  targetId: string
): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return false;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return false;

  const { data, error } = await supabase
    .from("follow_follows")
    .select("id")
    .eq("user_id", userData.user.id)
    .eq("target_type", targetType)
    .eq("target_id", targetId)
    .maybeSingle();

  return !error && Boolean(data);
}

export async function fetchMyNotifications(): Promise<NotificationRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data, error } = await supabase
    .from("follow_notifications")
    .select("id, kind, title, body, link_path, is_read, created_at")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    kind: row.kind as NotificationRecord["kind"],
    title: row.title,
    body: row.body,
    linkPath: row.link_path,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  }));
}

export async function fetchUnreadNotificationCount(): Promise<number> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return 0;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return 0;

  const { count, error } = await supabase
    .from("follow_notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userData.user.id)
    .eq("is_read", false);

  if (error) return 0;
  return count ?? 0;
}
