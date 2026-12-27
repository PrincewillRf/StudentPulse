"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { isValidFollowTargetType } from "./follow-utils";
import type { FollowTargetType } from "./types";

/**
 * Server Actions for Step 11 Follow & notifications.
 * Every write goes through strictly parameterized SECURITY DEFINER RPCs.
 */

export async function toggleFollowAction(input: {
  targetType: FollowTargetType;
  targetId: string;
  label: string;
}): Promise<{ ok: true; isFollowing: boolean } | { ok: false; message: string }> {
  if (!isValidFollowTargetType(input.targetType)) {
    return {
      ok: false,
      message: "You can follow departments, levels, campuses, places, and posts only.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("follow_toggle", {
    p_target_type: input.targetType,
    p_target_id: input.targetId.trim(),
    p_label: input.label.trim(),
  });

  if (error || !data) {
    return { ok: false, message: error?.message || "Could not update follow." };
  }

  const obj = data as Record<string, unknown>;
  revalidatePath("/");
  revalidatePath("/notifications");
  revalidatePath("/me");
  if (input.targetType === "place") revalidatePath(`/places/${input.targetId}`);
  if (input.targetType === "post") revalidatePath(`/posts/${input.targetId}`);

  return { ok: true, isFollowing: Boolean(obj.is_following) };
}

export async function markNotificationReadAction(
  notificationId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("follow_mark_notification_read", {
    p_notification_id: notificationId,
  });

  if (error) return { ok: false, message: "Could not mark notification as read." };

  revalidatePath("/notifications");
  revalidatePath("/me");
  return { ok: true };
}

export async function markAllNotificationsReadAction(): Promise<
  { ok: true; updated: number } | { ok: false; message: string }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data, error } = await supabase.rpc("follow_mark_all_notifications_read");
  if (error) return { ok: false, message: "Could not mark notifications as read." };

  revalidatePath("/notifications");
  revalidatePath("/me");
  return { ok: true, updated: Number(data ?? 0) };
}
