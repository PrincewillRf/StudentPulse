"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { validateCreatePostInput } from "./validation";
import type { CreatePostInput } from "./types";

export async function createPostAction(
  input: CreatePostInput
): Promise<
  | { ok: true; postId: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> }
> {
  const check = validateCreatePostInput(input);
  if (!check.ok) {
    return {
      ok: false,
      message: "Check the highlighted fields and try again.",
      fieldErrors: check.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to publish a post." };
  }

  const d = check.data;
  const { data: postId, error } = await supabase.rpc("feed_create_post", {
    p_type: d.type,
    p_body: d.body,
    p_where_campus_id: d.whereCampusId ?? null,
    p_where_spot: d.whereSpot ?? null,
    p_event_date: d.eventDate ?? null,
    p_event_time: d.eventTime ?? null,
    p_event_end_date: d.eventEndDate ?? null,
    p_event_venue: d.eventVenue ?? null,
    p_lost_kind: d.lostKind ?? null,
    p_lost_date: d.lostDate ?? null,
    p_lost_contact: d.lostContact ?? null,
    p_is_all_campuses: d.isAllCampuses,
    p_audience_campuses: d.audienceCampuses,
    p_narrow_faculty_id: d.narrowFacultyId ?? null,
    p_narrow_department_id: d.narrowDepartmentId ?? null,
    p_narrow_levels: d.narrowLevels ?? [],
  });

  if (error || !postId) {
    return {
      ok: false,
      message: "Could not publish your post right now. Try again.",
    };
  }

  revalidatePath("/");
  return { ok: true, postId: String(postId) };
}

export async function editOwnPostAction(input: {
  postId: string;
  body: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const body = input.body.trim();
  if (!body || body.length > 500) {
    return { ok: false, message: "Post text must be between 1 and 500 characters." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { error } = await supabase
    .from("feed_posts")
    .update({ body, updated_at: new Date().toISOString() })
    .eq("id", input.postId)
    .eq("author_id", userData.user.id)
    .is("removed_at", null);

  if (error) {
    return { ok: false, message: "Could not update your post." };
  }

  revalidatePath("/");
  revalidatePath(`/posts/${input.postId}`);
  return { ok: true };
}

/**
 * Author soft-deletes own post.
 * Remains visible to admins for 14 days and moderators for 21 days (enforced in RLS).
 */
export async function deleteOwnPostAction(
  postId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { data, error } = await supabase.rpc("feed_delete_own_post", {
    p_post_id: postId,
  });

  if (error || !data) {
    return { ok: false, message: "Could not delete your post." };
  }

  revalidatePath("/");
  return { ok: true };
}
