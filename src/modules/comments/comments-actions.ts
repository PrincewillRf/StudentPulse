"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { getRateLimitMessage } from "@/modules/core/errors";
import { validateCommentBody } from "./tree-utils";

export async function createCommentAction(input: {
  postId: string;
  parentId?: string | null;
  body: string;
}): Promise<{ ok: true; commentId: string } | { ok: false; message: string }> {
  const check = validateCommentBody(input.body);
  if (!check.ok) return check;

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to comment." };
  }

  const { data, error } = await supabase
    .from("comments_comments")
    .insert({
      post_id: input.postId,
      parent_id: input.parentId || null,
      author_id: userData.user.id,
      body: check.body,
    })
    .select("id")
    .single();

  if (error || !data) {
    return {
      ok: false,
      message:
        getRateLimitMessage(error) ?? "Could not post your comment right now.",
    };
  }

  revalidatePath(`/posts/${input.postId}`);
  return { ok: true, commentId: String(data.id) };
}

/**
 * Post author hides or unhides a comment on their post (NEVER deletes it).
 */
export async function toggleHideCommentByPosterAction(input: {
  commentId: string;
  postId: string;
  hidden: boolean;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { data, error } = await supabase.rpc("comments_toggle_hide_by_poster", {
    p_comment_id: input.commentId,
    p_hidden: input.hidden,
  });

  if (error || !data) {
    return {
      ok: false,
      message: "Only the post author can hide or show comments on this post.",
    };
  }

  revalidatePath(`/posts/${input.postId}`);
  return { ok: true };
}

/**
 * Comment author soft-deletes ONLY their own comment.
 */
export async function deleteOwnCommentAction(input: {
  commentId: string;
  postId: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { data, error } = await supabase.rpc("comments_delete_own", {
    p_comment_id: input.commentId,
  });

  if (error || !data) {
    return { ok: false, message: "Could not delete this comment." };
  }

  revalidatePath(`/posts/${input.postId}`);
  return { ok: true };
}
