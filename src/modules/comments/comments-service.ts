import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchPublicDisplayNames } from "@/modules/profiles/profiles-service";
import type { CommentRecord } from "./types";

/**
 * Parameterized server-side read helper for post comments.
 * Poster-hidden comments are included so "show hidden (n)" works for guests too.
 */
export async function fetchCommentsForPost(
  postId: string
): Promise<CommentRecord[]> {
  if (!postId.trim()) return [];
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: rows, error } = await supabase
    .from("comments_comments")
    .select(
      "id, post_id, parent_id, author_id, body, hidden_by_poster, report_count, is_hidden_by_reports, removed_at, created_at"
    )
    .eq("post_id", postId)
    .is("removed_at", null)
    .eq("is_hidden_by_reports", false)
    .order("created_at", { ascending: true });

  if (error || !rows || rows.length === 0) return [];

  const authorIds = Array.from(new Set(rows.map((r) => r.author_id)));
  const profiles = await fetchPublicDisplayNames(authorIds);
  const nameMap = new Map(profiles.map((p) => [p.userId, p.displayName]));

  return rows.map((row) => ({
    id: row.id,
    postId: row.post_id,
    parentId: row.parent_id,
    authorId: row.author_id,
    authorName: nameMap.get(row.author_id) ?? "Student",
    body: row.body,
    hiddenByPoster: Boolean(row.hidden_by_poster),
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    createdAt: row.created_at,
  }));
}
