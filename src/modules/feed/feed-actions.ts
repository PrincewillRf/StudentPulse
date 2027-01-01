"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { getRateLimitMessage } from "@/modules/core/errors";
import {
  isValidPhotoStoragePath,
  MAX_FEED_PHOTOS,
} from "@/modules/core/media-utils";
import { fetchFeedPostsPage } from "./feed-service";
import { validateCreatePostInput } from "./validation";
import type {
  CreatePostInput,
  FeedPageResult,
  FeedQueryOptions,
  NoticeVoteChoice,
  NoticeVoteSummary,
} from "./types";

export async function loadFeedPostsPageAction(
  input: FeedQueryOptions = {}
): Promise<FeedPageResult> {
  return fetchFeedPostsPage(input);
}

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
      message:
        getRateLimitMessage(error) ??
        "Could not publish your post right now. Try again.",
    };
  }

  revalidatePath("/");
  return { ok: true, postId: String(postId) };
}

export async function attachPostPhotosAction(input: {
  postId: string;
  storagePaths: string[];
}): Promise<{ ok: true; attachedCount: number } | { ok: false; message: string }> {
  const cleanPaths = input.storagePaths.map((p) => p.trim()).filter(Boolean);
  if (cleanPaths.length === 0) {
    return { ok: true, attachedCount: 0 };
  }
  if (cleanPaths.length > MAX_FEED_PHOTOS) {
    return { ok: false, message: `Maximum of ${MAX_FEED_PHOTOS} photos per post.` };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to attach photos." };
  }

  for (const path of cleanPaths) {
    if (!isValidPhotoStoragePath(path, userData.user.id)) {
      return { ok: false, message: "Invalid photo path." };
    }
  }

  const { data, error } = await supabase.rpc("feed_attach_post_photos", {
    p_post_id: input.postId,
    p_storage_paths: cleanPaths,
  });

  if (error) {
    return {
      ok: false,
      message:
        error.code === "PGRST202"
          ? "Photo storage migration (0023) is not applied yet."
          : "Post published, but photos could not be attached.",
    };
  }

  revalidatePath("/");
  revalidatePath("/me/posts");
  revalidatePath(`/posts/${input.postId}`);
  return { ok: true, attachedCount: Number(data ?? 0) };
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

  const { error } = await supabase.rpc("feed_edit_own_post", {
    p_post_id: input.postId,
    p_body: body,
  });

  if (error) {
    const msg = (error.message ?? "").toLowerCase();
    if (msg.includes("30 minutes")) {
      return {
        ok: false,
        message: "Posts can only be edited within 30 minutes of creation.",
      };
    }
    if (error.code === "PGRST202") {
      return {
        ok: false,
        message: "Editing is temporarily unavailable while database updates are pending.",
      };
    }
    return { ok: false, message: "Could not update your post." };
  }

  revalidatePath("/");
  revalidatePath("/me/posts");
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
  revalidatePath("/me/posts");
  revalidatePath("/me/saved");
  revalidatePath(`/posts/${postId}`);
  return { ok: true };
}

/**
 * Casts or changes a Confirm / Dispute vote on a Notice post via
 * the parameterized feed_cast_notice_vote RPC (1 initial + max 2 changes/day Africa/Lagos).
 */
export async function voteNoticeAction(input: {
  postId: string;
  vote: NoticeVoteChoice;
}): Promise<
  | { ok: true; summary: NoticeVoteSummary }
  | { ok: false; message: string }
> {
  if (input.vote !== "confirm" && input.vote !== "dispute") {
    return { ok: false, message: "Invalid vote choice." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required to vote." };
  }

  const { data, error } = await supabase.rpc("feed_cast_notice_vote", {
    p_post_id: input.postId,
    p_vote: input.vote,
  });

  if (error || !data) {
    return {
      ok: false,
      message: error?.message || "Could not record your vote. Please try again.",
    };
  }

  const parsed = data as {
    confirm_count?: number;
    dispute_count?: number;
    total_votes?: number;
    is_disputed?: boolean;
    my_vote?: NoticeVoteChoice;
    changes_used_today?: number;
    changes_remaining?: number;
  };

  revalidatePath("/");
  revalidatePath(`/posts/${input.postId}`);
  return {
    ok: true,
    summary: {
      confirmCount: Number(parsed.confirm_count ?? 0),
      disputeCount: Number(parsed.dispute_count ?? 0),
      totalVotes: Number(parsed.total_votes ?? 0),
      isDisputed: Boolean(parsed.is_disputed),
      myVote: parsed.my_vote ?? input.vote,
      changesUsedToday:
        typeof parsed.changes_used_today === "number"
          ? parsed.changes_used_today
          : undefined,
      changesRemaining:
        typeof parsed.changes_remaining === "number"
          ? parsed.changes_remaining
          : undefined,
    },
  };
}
