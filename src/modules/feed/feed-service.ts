import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchPublicDisplayNames } from "@/modules/profiles/profiles-service";
import type { FeedPost, LostKind, PostType } from "./types";

/**
 * Parameterized server-side read helpers for the feed module.
 * Reads from feed_public_posts (masks lost_contact for guests).
 * Uses ONLY profiles' named interface fetchPublicDisplayNames().
 */

export async function fetchFeedPosts(limit = 50): Promise<FeedPost[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const safeLimit = Math.max(1, Math.min(limit, 100));

  const { data: rows, error } = await supabase
    .from("feed_public_posts")
    .select(
      "id, author_id, type, body, where_campus_id, where_spot, event_date, event_time, event_end_date, event_venue, lost_kind, lost_date, lost_contact, is_all_campuses, narrow_faculty_id, narrow_department_id, narrow_levels, has_photo, report_count, is_hidden_by_reports, removed_at, removal_source, created_at, updated_at"
    )
    .is("removed_at", null)
    .eq("is_hidden_by_reports", false)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error || !rows || rows.length === 0) return [];

  const postIds = rows.map((r) => r.id);
  const authorIds = Array.from(new Set(rows.map((r) => r.author_id)));

  const [{ data: audienceRows }, publicProfiles] = await Promise.all([
    supabase
      .from("feed_post_audiences")
      .select("post_id, campus_id")
      .in("post_id", postIds),
    fetchPublicDisplayNames(authorIds),
  ]);

  const audienceMap = new Map<string, string[]>();
  for (const a of audienceRows ?? []) {
    const existing = audienceMap.get(a.post_id) ?? [];
    existing.push(a.campus_id);
    audienceMap.set(a.post_id, existing);
  }

  const authorMap = new Map(publicProfiles.map((p) => [p.userId, p.displayName]));

  return rows.map((row) => ({
    id: row.id,
    authorId: row.author_id,
    authorName: authorMap.get(row.author_id) ?? "Student",
    type: row.type as PostType,
    body: row.body,
    whereCampusId: row.where_campus_id,
    whereSpot: row.where_spot,
    eventDate: row.event_date,
    eventTime: row.event_time,
    eventEndDate: row.event_end_date,
    eventVenue: row.event_venue,
    lostKind: (row.lost_kind as LostKind | null) ?? null,
    lostDate: row.lost_date,
    lostContact: row.lost_contact,
    isAllCampuses: row.is_all_campuses,
    audienceCampuses: audienceMap.get(row.id) ?? [],
    narrowFacultyId: row.narrow_faculty_id,
    narrowFacultyName: null,
    narrowDepartmentId: row.narrow_department_id,
    narrowDepartmentName: null,
    narrowLevels: row.narrow_levels ?? [],
    hasPhoto: Boolean(row.has_photo),
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    removalSource: row.removal_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function fetchFeedPostById(postId: string): Promise<FeedPost | null> {
  if (!postId.trim()) return null;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: row, error } = await supabase
    .from("feed_public_posts")
    .select(
      "id, author_id, type, body, where_campus_id, where_spot, event_date, event_time, event_end_date, event_venue, lost_kind, lost_date, lost_contact, is_all_campuses, narrow_faculty_id, narrow_department_id, narrow_levels, has_photo, report_count, is_hidden_by_reports, removed_at, removal_source, created_at, updated_at"
    )
    .eq("id", postId)
    .maybeSingle();

  if (error || !row) return null;

  const [{ data: audienceRows }, publicProfiles] = await Promise.all([
    supabase
      .from("feed_post_audiences")
      .select("campus_id")
      .eq("post_id", row.id),
    fetchPublicDisplayNames([row.author_id]),
  ]);

  return {
    id: row.id,
    authorId: row.author_id,
    authorName: publicProfiles[0]?.displayName ?? "Student",
    type: row.type as PostType,
    body: row.body,
    whereCampusId: row.where_campus_id,
    whereSpot: row.where_spot,
    eventDate: row.event_date,
    eventTime: row.event_time,
    eventEndDate: row.event_end_date,
    eventVenue: row.event_venue,
    lostKind: (row.lost_kind as LostKind | null) ?? null,
    lostDate: row.lost_date,
    lostContact: row.lost_contact,
    isAllCampuses: row.is_all_campuses,
    audienceCampuses: (audienceRows ?? []).map((a) => a.campus_id),
    narrowFacultyId: row.narrow_faculty_id,
    narrowFacultyName: null,
    narrowDepartmentId: row.narrow_department_id,
    narrowDepartmentName: null,
    narrowLevels: row.narrow_levels ?? [],
    hasPhoto: Boolean(row.has_photo),
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    removalSource: row.removal_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
