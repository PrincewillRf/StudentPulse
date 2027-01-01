import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import {
  fetchActiveDepartments,
  fetchActiveFaculties,
  fetchPublicDisplayNames,
} from "@/modules/profiles/profiles-service";
import { isValidFeedCursor } from "./feed-utils";
import type {
  DisputedNoticeItem,
  FeedCursor,
  FeedPageResult,
  FeedPost,
  FeedQueryOptions,
  LostKind,
  NoticeVoteChoice,
  PostType,
} from "./types";

/**
 * Parameterized server-side read helpers for the feed module.
 * Reads from feed_public_posts (masks lost_contact for guests).
 * Uses ONLY profiles' named interfaces (profiles_public_directory).
 *
 * Reply counts note: accurate counts excluding hidden_by_poster beyond
 * PostgREST's 1000-row cap require a SQL aggregate view/RPC migration
 * (not permitted in this redesign), so feed queries omit reply counts
 * rather than risking N+1 queries or silent truncation.
 */

const FEED_POST_SELECT =
  "id, author_id, type, body, where_campus_id, where_spot, event_date, event_time, event_end_date, event_venue, lost_kind, lost_date, lost_contact, is_all_campuses, narrow_faculty_id, narrow_department_id, narrow_levels, has_photo, report_count, is_hidden_by_reports, removed_at, removal_source, created_at, updated_at";

const MAX_CAMPUS_SCAN_BATCHES = 4;

const ALLOWED_POST_TYPES: ReadonlySet<PostType> = new Set([
  "notice",
  "event",
  "deal",
  "lost",
  "other",
]);

function sanitizeSearchTerm(raw: string): string {
  return raw
    .trim()
    .slice(0, 80)
    .replace(/[,()%\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function buildNarrowNameMaps(
  rows: Array<{
    narrow_faculty_id: string | null;
    narrow_department_id: string | null;
  }>
): Promise<{
  facultyMap: Map<string, string>;
  departmentMap: Map<string, string>;
}> {
  const needsFaculty = rows.some((r) => Boolean(r.narrow_faculty_id));
  const needsDepartment = rows.some((r) => Boolean(r.narrow_department_id));

  const [faculties, departments] = await Promise.all([
    needsFaculty ? fetchActiveFaculties() : Promise.resolve([]),
    needsDepartment ? fetchActiveDepartments() : Promise.resolve([]),
  ]);

  return {
    facultyMap: new Map(faculties.map((f) => [f.id, f.name])),
    departmentMap: new Map(departments.map((d) => [d.id, d.name])),
  };
}

interface FeedRow {
  id: string;
  author_id: string;
  type: string;
  body: string;
  where_campus_id: string | null;
  where_spot: string | null;
  event_date: string | null;
  event_time: string | null;
  event_end_date: string | null;
  event_venue: string | null;
  lost_kind: string | null;
  lost_date: string | null;
  lost_contact: string | null;
  is_all_campuses: boolean;
  narrow_faculty_id: string | null;
  narrow_department_id: string | null;
  narrow_levels: number[] | null;
  has_photo: boolean | null;
  report_count: number | null;
  is_hidden_by_reports: boolean | null;
  removed_at: string | null;
  removal_source: "author_delete" | "admin_hide" | "moderator_hide" | null;
  created_at: string;
  updated_at: string;
}

async function hydrateFeedPhotoUrls(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  postIdsWithPhotos: string[],
  isLoggedIn: boolean
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  // Guests never receive signed URLs or storage paths for Feed/Lost photos.
  if (!isLoggedIn || postIdsWithPhotos.length === 0) return result;

  try {
    const { data: photoRows, error } = await supabase
      .from("feed_post_photos")
      .select("post_id, storage_path")
      .in("post_id", postIdsWithPhotos)
      .is("removed_at", null)
      .order("created_at", { ascending: true });

    if (error || !photoRows || photoRows.length === 0) return result;

    const allPaths = photoRows.map((p) => p.storage_path);
    const { data: signedList, error: signError } = await supabase.storage
      .from("feed-photos")
      .createSignedUrls(allPaths, 3600);

    if (signError || !signedList) return result;

    const signedByPath = new Map<string, string>();
    for (const item of signedList) {
      if (item.path && item.signedUrl && !item.error) {
        signedByPath.set(item.path, item.signedUrl);
      }
    }

    for (const row of photoRows) {
      const url = signedByPath.get(row.storage_path);
      if (!url) continue;
      const existing = result.get(row.post_id) ?? [];
      existing.push(url);
      result.set(row.post_id, existing);
    }
  } catch {
    // Gracefully omit photos if migration 0023 is not yet applied.
  }
  return result;
}

async function hydrateFeedRows(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  rows: FeedRow[],
  preloadedAudienceMap?: Map<string, string[]>
): Promise<FeedPost[]> {
  if (rows.length === 0) return [];

  const postIds = rows.map((r) => r.id);
  const authorIds = Array.from(new Set(rows.map((r) => r.author_id)));
  const noticeIds = rows.filter((r) => r.type === "notice").map((r) => r.id);
  const photoPostIds = rows.filter((r) => Boolean(r.has_photo)).map((r) => r.id);

  const [audienceRes, publicProfiles, { data: userData }, narrowMaps] =
    await Promise.all([
      preloadedAudienceMap
        ? Promise.resolve({ data: null })
        : supabase
            .from("feed_post_audiences")
            .select("post_id, campus_id")
            .in("post_id", postIds),
      fetchPublicDisplayNames(authorIds),
      supabase.auth.getUser(),
      buildNarrowNameMaps(rows),
    ]);

  const voteCountsMap = new Map<string, { confirm: number; dispute: number }>();
  const myVotesMap = new Map<string, NoticeVoteChoice>();

  const photoUrlsMapPromise = hydrateFeedPhotoUrls(
    supabase,
    photoPostIds,
    Boolean(userData.user)
  );

  if (noticeIds.length > 0) {
    const [{ data: countRows }, myVoteRes] = await Promise.all([
      supabase
        .from("feed_notice_vote_counts")
        .select("post_id, confirm_count, dispute_count")
        .in("post_id", noticeIds),
      userData.user
        ? supabase
            .from("feed_votes")
            .select("post_id, vote")
            .eq("user_id", userData.user.id)
            .in("post_id", noticeIds)
        : Promise.resolve({ data: null }),
    ]);

    for (const c of countRows ?? []) {
      voteCountsMap.set(c.post_id, {
        confirm: c.confirm_count ?? 0,
        dispute: c.dispute_count ?? 0,
      });
    }
    for (const v of myVoteRes.data ?? []) {
      myVotesMap.set(v.post_id, v.vote as NoticeVoteChoice);
    }
  }

  const photoUrlsMap = await photoUrlsMapPromise;

  const audienceMap = preloadedAudienceMap ?? new Map<string, string[]>();
  if (!preloadedAudienceMap) {
    for (const a of audienceRes.data ?? []) {
      const existing = audienceMap.get(a.post_id) ?? [];
      existing.push(a.campus_id);
      audienceMap.set(a.post_id, existing);
    }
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
    narrowFacultyName: row.narrow_faculty_id
      ? (narrowMaps.facultyMap.get(row.narrow_faculty_id) ?? null)
      : null,
    narrowDepartmentId: row.narrow_department_id,
    narrowDepartmentName: row.narrow_department_id
      ? (narrowMaps.departmentMap.get(row.narrow_department_id) ?? null)
      : null,
    narrowLevels: row.narrow_levels ?? [],
    hasPhoto: Boolean(row.has_photo),
    photoUrls: photoUrlsMap.get(row.id) ?? [],
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    removalSource: row.removal_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmCount: voteCountsMap.get(row.id)?.confirm ?? 0,
    disputeCount: voteCountsMap.get(row.id)?.dispute ?? 0,
    myVote: myVotesMap.get(row.id) ?? null,
  }));
}

/**
 * Fetches one page of feed posts ordered newest-first (created_at DESC, id DESC)
 * with keyset cursor pagination and server-side filters.
 * No client shuffling; no N+1 queries.
 */
export async function fetchFeedPostsPage(
  options: FeedQueryOptions = {}
): Promise<FeedPageResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { posts: [], nextCursor: null, hasMore: false };

  const safeLimit = Math.max(1, Math.min(options.limit ?? 20, 50));
  const campusFilter = options.campusId?.trim() || null;
  const facultyFilter = options.facultyId?.trim() || null;
  const departmentFilter = options.departmentId?.trim() || null;
  const typeFilter =
    options.type && ALLOWED_POST_TYPES.has(options.type) ? options.type : null;
  const searchTerm = options.searchQuery
    ? sanitizeSearchTerm(options.searchQuery)
    : "";

  let activeCursor: FeedCursor | null = isValidFeedCursor(options.cursor)
    ? { createdAt: options.cursor.createdAt, id: options.cursor.id }
    : null;

  const collectedRows: FeedRow[] = [];
  const audienceMap = new Map<string, string[]>();
  let exhausted = false;
  let hasMore = false;

  const maxBatches = campusFilter ? MAX_CAMPUS_SCAN_BATCHES : 1;
  const batchLimit = campusFilter
    ? Math.min(100, Math.max(safeLimit * 3, 40))
    : safeLimit + 1;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    let query = supabase
      .from("feed_public_posts")
      .select(FEED_POST_SELECT)
      .is("removed_at", null)
      .eq("is_hidden_by_reports", false)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(batchLimit);

    if (typeFilter) {
      query = query.eq("type", typeFilter);
    }
    if (facultyFilter) {
      query = query.eq("narrow_faculty_id", facultyFilter);
    }
    if (departmentFilter) {
      query = query.eq("narrow_department_id", departmentFilter);
    }
    if (searchTerm) {
      const pattern = `%${searchTerm}%`;
      query = query.or(
        `body.ilike.${pattern},event_venue.ilike.${pattern},where_spot.ilike.${pattern}`
      );
    }
    if (activeCursor) {
      query = query.or(
        `created_at.lt.${activeCursor.createdAt},and(created_at.eq.${activeCursor.createdAt},id.lt.${activeCursor.id})`
      );
    }

    const { data, error } = await query;
    if (error || !data || data.length === 0) {
      exhausted = true;
      break;
    }

    const rows = data as FeedRow[];

    if (!campusFilter) {
      if (rows.length > safeLimit) {
        hasMore = true;
        collectedRows.push(...rows.slice(0, safeLimit));
      } else {
        exhausted = true;
        collectedRows.push(...rows);
      }
      break;
    }

    // Batch-read audiences for this scan slice so campus filtering never hits
    // a global 1000-row cap on feed_post_audiences.
    const ids = rows.map((r) => r.id);
    const { data: audRows } = await supabase
      .from("feed_post_audiences")
      .select("post_id, campus_id")
      .in("post_id", ids);

    for (const a of audRows ?? []) {
      const existing = audienceMap.get(a.post_id) ?? [];
      existing.push(a.campus_id);
      audienceMap.set(a.post_id, existing);
    }

    for (const row of rows) {
      const matches =
        row.is_all_campuses ||
        (audienceMap.get(row.id) ?? []).includes(campusFilter);
      if (matches) {
        collectedRows.push(row);
        if (collectedRows.length === safeLimit + 1) {
          hasMore = true;
          collectedRows.pop();
          break;
        }
      }
    }

    const lastScanned = rows[rows.length - 1];
    activeCursor = { createdAt: lastScanned.created_at, id: lastScanned.id };

    if (hasMore) break;
    if (rows.length < batchLimit) {
      exhausted = true;
      break;
    }
  }

  if (!hasMore && !exhausted && collectedRows.length >= safeLimit) {
    hasMore = true;
  }

  const posts = await hydrateFeedRows(
    supabase,
    collectedRows,
    campusFilter ? audienceMap : undefined
  );
  const lastPost = posts[posts.length - 1];
  const nextCursor: FeedCursor | null =
    hasMore && lastPost
      ? { createdAt: lastPost.createdAt, id: lastPost.id }
      : null;

  return { posts, nextCursor, hasMore };
}

export async function fetchFeedPosts(limit = 50): Promise<FeedPost[]> {
  const result = await fetchFeedPostsPage({ limit });
  return result.posts;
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
    .is("removed_at", null)
    .maybeSingle();

  if (error || !row) return null;

  const [{ data: audienceRows }, publicProfiles, { data: userData }, narrowMaps] =
    await Promise.all([
      supabase
        .from("feed_post_audiences")
        .select("campus_id")
        .eq("post_id", row.id),
      fetchPublicDisplayNames([row.author_id]),
      supabase.auth.getUser(),
      buildNarrowNameMaps([row]),
    ]);

  const photoUrlsMapPromise = hydrateFeedPhotoUrls(
    supabase,
    row.has_photo ? [row.id] : [],
    Boolean(userData.user)
  );

  let confirmCount = 0;
  let disputeCount = 0;
  let myVote: NoticeVoteChoice | null = null;
  if (row.type === "notice") {
    const [{ data: countRow }, myVoteRes] = await Promise.all([
      supabase
        .from("feed_notice_vote_counts")
        .select("confirm_count, dispute_count")
        .eq("post_id", row.id)
        .maybeSingle(),
      userData.user
        ? supabase
            .from("feed_votes")
            .select("vote")
            .eq("post_id", row.id)
            .eq("user_id", userData.user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    confirmCount = countRow?.confirm_count ?? 0;
    disputeCount = countRow?.dispute_count ?? 0;
    myVote = (myVoteRes.data?.vote as NoticeVoteChoice | null) ?? null;
  }

  const photoUrlsMap = await photoUrlsMapPromise;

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
    narrowFacultyName: row.narrow_faculty_id
      ? (narrowMaps.facultyMap.get(row.narrow_faculty_id) ?? null)
      : null,
    narrowDepartmentId: row.narrow_department_id,
    narrowDepartmentName: row.narrow_department_id
      ? (narrowMaps.departmentMap.get(row.narrow_department_id) ?? null)
      : null,
    narrowLevels: row.narrow_levels ?? [],
    hasPhoto: Boolean(row.has_photo),
    photoUrls: photoUrlsMap.get(row.id) ?? [],
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    removalSource: row.removal_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmCount,
    disputeCount,
    myVote,
  };
}

/**
 * Named interface for Step 6 (Admin) to list disputed notices separately
 * from abuse reports (never querying feed tables from another module).
 */
export async function fetchDisputedNotices(): Promise<DisputedNoticeItem[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("feed_list_disputed_notices");
  if (error || !data) return [];

  return (data as Array<{
    post_id: string;
    body: string;
    where_campus_id: string | null;
    is_all_campuses: boolean;
    audience_campuses: string[];
    confirm_count: number;
    dispute_count: number;
    total_votes: number;
    created_at: string;
  }>).map((row) => ({
    postId: row.post_id,
    body: row.body,
    whereCampusId: row.where_campus_id,
    isAllCampuses: row.is_all_campuses,
    audienceCampuses: row.audience_campuses ?? [],
    confirmCount: row.confirm_count ?? 0,
    disputeCount: row.dispute_count ?? 0,
    totalVotes: row.total_votes ?? 0,
    createdAt: row.created_at,
  }));
}

/**
 * Returns the logged-in user's own posts (including hidden-by-reports posts so
 * the author can see their status). Used by /me/posts.
 */
export async function fetchMyPosts(): Promise<FeedPost[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data: rows, error } = await supabase
    .from("feed_public_posts")
    .select(
      "id, author_id, type, body, where_campus_id, where_spot, event_date, event_time, event_end_date, event_venue, lost_kind, lost_date, lost_contact, is_all_campuses, narrow_faculty_id, narrow_department_id, narrow_levels, has_photo, report_count, is_hidden_by_reports, removed_at, removal_source, created_at, updated_at"
    )
    .eq("author_id", userData.user.id)
    .is("removed_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(50);

  if (error || !rows || rows.length === 0) return [];

  const postIds = rows.map((r) => r.id);
  const [{ data: audienceRows }, narrowMaps] = await Promise.all([
    supabase
      .from("feed_post_audiences")
      .select("post_id, campus_id")
      .in("post_id", postIds),
    buildNarrowNameMaps(rows),
  ]);

  const audienceMap = new Map<string, string[]>();
  for (const a of audienceRows ?? []) {
    const existing = audienceMap.get(a.post_id) ?? [];
    existing.push(a.campus_id);
    audienceMap.set(a.post_id, existing);
  }

  return rows.map((row) => ({
    id: row.id,
    authorId: row.author_id,
    authorName: "You",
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
    narrowFacultyName: row.narrow_faculty_id
      ? (narrowMaps.facultyMap.get(row.narrow_faculty_id) ?? null)
      : null,
    narrowDepartmentId: row.narrow_department_id,
    narrowDepartmentName: row.narrow_department_id
      ? (narrowMaps.departmentMap.get(row.narrow_department_id) ?? null)
      : null,
    narrowLevels: row.narrow_levels ?? [],
    hasPhoto: Boolean(row.has_photo),
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    removalSource: row.removal_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmCount: 0,
    disputeCount: 0,
    myVote: null,
  }));
}

const PUBLIC_AUTHOR_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public, non-removed/non-hidden posts by one author for the /users/[id]
 * mini-profile. Reads the same public view + enrichment as the main feed, so
 * lost-and-found contact masking and photo signing stay consistent.
 */
export async function fetchPublicPostsByAuthor(
  authorId: string,
  limit = 20
): Promise<FeedPost[]> {
  const cleanId = authorId.trim();
  if (!PUBLIC_AUTHOR_ID_RE.test(cleanId)) return [];

  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const safeLimit = Math.max(1, Math.min(limit, 50));

  const { data, error } = await supabase
    .from("feed_public_posts")
    .select(FEED_POST_SELECT)
    .eq("author_id", cleanId)
    .is("removed_at", null)
    .eq("is_hidden_by_reports", false)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit);

  if (error || !data || data.length === 0) return [];

  return hydrateFeedRows(supabase, data as FeedRow[]);
}

/**
 * Fetches specific visible posts by ID. Used by /me/saved.
 */
export async function fetchFeedPostsByIds(postIds: string[]): Promise<FeedPost[]> {
  if (postIds.length === 0) return [];
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: rows, error } = await supabase
    .from("feed_public_posts")
    .select(
      "id, author_id, type, body, where_campus_id, where_spot, event_date, event_time, event_end_date, event_venue, lost_kind, lost_date, lost_contact, is_all_campuses, narrow_faculty_id, narrow_department_id, narrow_levels, has_photo, report_count, is_hidden_by_reports, removed_at, removal_source, created_at, updated_at"
    )
    .in("id", postIds)
    .is("removed_at", null);

  if (error || !rows || rows.length === 0) return [];

  const authorIds = Array.from(new Set(rows.map((r) => r.author_id)));
  const [publicProfiles, narrowMaps] = await Promise.all([
    fetchPublicDisplayNames(authorIds),
    buildNarrowNameMaps(rows),
  ]);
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
    audienceCampuses: [],
    narrowFacultyId: row.narrow_faculty_id,
    narrowFacultyName: row.narrow_faculty_id
      ? (narrowMaps.facultyMap.get(row.narrow_faculty_id) ?? null)
      : null,
    narrowDepartmentId: row.narrow_department_id,
    narrowDepartmentName: row.narrow_department_id
      ? (narrowMaps.departmentMap.get(row.narrow_department_id) ?? null)
      : null,
    narrowLevels: row.narrow_levels ?? [],
    hasPhoto: Boolean(row.has_photo),
    reportCount: row.report_count ?? 0,
    isHiddenByReports: Boolean(row.is_hidden_by_reports),
    removedAt: row.removed_at,
    removalSource: row.removal_source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmCount: 0,
    disputeCount: 0,
    myVote: null,
  }));
}
