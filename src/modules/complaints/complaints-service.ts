import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { clampLimit, LIST_LIMITS } from "@/modules/core/pagination";
import { fetchPublicDisplayNames } from "@/modules/profiles/profiles-service";
import { getComplaintAuthorLabel, sortComplaintsBySupport } from "./complaints-utils";
import type {
  ComplaintCategory,
  ComplaintModerationRecord,
  ComplaintRecord,
  ComplaintRemovalSource,
  ComplaintStatus,
} from "./types";

/**
 * Parameterized server-side reads for Step 10 Complaints.
 * Reads from complaints_public_list so anonymous authors are ALWAYS masked
 * to NULL for guests, students, and admins.
 */

export async function fetchGeneralComplaints(
  options: { limit?: number } = {}
): Promise<ComplaintRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id ?? null;

  const limit = clampLimit(options.limit, LIST_LIMITS.complaintsPublic);

  const { data: rows, error } = await supabase
    .from("complaints_public_list")
    .select(
      "id, public_author_id, category, campus_id, body, is_anonymous, status, escalated_to_moderator, plusone_count, created_at, updated_at"
    )
    .order("plusone_count", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !rows || rows.length === 0) return [];

  const publicAuthorIds = Array.from(
    new Set(
      rows
        .filter((r) => !r.is_anonymous && r.public_author_id)
        .map((r) => String(r.public_author_id))
    )
  );

  const [profiles, myPlusonesRes] = await Promise.all([
    publicAuthorIds.length > 0 ? fetchPublicDisplayNames(publicAuthorIds) : Promise.resolve([]),
    uid
      ? supabase
          .from("complaints_plusones")
          .select("complaint_id")
          .eq("user_id", uid)
      : Promise.resolve({ data: [] as { complaint_id: string }[] }),
  ]);

  const nameMap = new Map(profiles.map((p) => [p.userId, p.displayName]));
  const plusoneSet = new Set((myPlusonesRes.data ?? []).map((p) => p.complaint_id));

  const mapped: ComplaintRecord[] = rows.map((row) => ({
    id: row.id,
    publicAuthorId: row.is_anonymous ? null : row.public_author_id,
    authorLabel: getComplaintAuthorLabel(
      Boolean(row.is_anonymous),
      row.public_author_id ? nameMap.get(row.public_author_id) : null
    ),
    category: row.category as ComplaintCategory,
    campusId: row.campus_id,
    body: row.body,
    isAnonymous: Boolean(row.is_anonymous),
    status: row.status as ComplaintStatus,
    escalatedToModerator: Boolean(row.escalated_to_moderator),
    plusoneCount: Number(row.plusone_count ?? 0),
    hasMyPlusone: plusoneSet.has(row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return sortComplaintsBySupport(mapped);
}

export interface MyComplaintRecord {
  id: string;
  category: ComplaintCategory;
  campusId: string;
  body: string;
  isAnonymous: boolean;
  status: ComplaintStatus;
  escalatedToModerator: boolean;
  plusoneCount: number;
  removedAt: string | null;
  removedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Fetches complaints submitted by the currently signed-in student, including
 * anonymous ones. Authorized strictly by the `complaints_read_own_or_mod` RLS
 * policy on `complaints_complaints` (never exposed to other users or admins).
 */
export async function fetchMyComplaints(): Promise<MyComplaintRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) return [];

  const { data: rows, error } = await supabase
    .from("complaints_complaints")
    .select(
      "id, category, campus_id, body, is_anonymous, status, escalated_to_moderator, plusone_count, removed_at, removed_reason, created_at, updated_at"
    )
    .eq("author_id", uid)
    .order("created_at", { ascending: false })
    .limit(LIST_LIMITS.complaintsMine);

  if (error || !rows) return [];

  return rows.map((row) => ({
    id: row.id,
    category: row.category as ComplaintCategory,
    campusId: row.campus_id,
    body: row.body,
    isAnonymous: Boolean(row.is_anonymous),
    status: row.status as ComplaintStatus,
    escalatedToModerator: Boolean(row.escalated_to_moderator),
    plusoneCount: Number(row.plusone_count ?? 0),
    removedAt: row.removed_at,
    removedReason: row.removed_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * Fetches visible and hidden general complaints for active scoped admins and
 * moderators via complaints_list_for_moderation(). Anonymous authors stay masked
 * to NULL — moderators must use the audited lookup RPC to reveal an author.
 */
export async function fetchGeneralComplaintsForModeration(): Promise<
  ComplaintModerationRecord[]
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const { data: rows, error } = await supabase.rpc("complaints_list_for_moderation");
  if (error || !rows || !Array.isArray(rows) || rows.length === 0) return [];

  const typed = rows as Array<{
    id: string;
    public_author_id: string | null;
    category: string;
    campus_id: string;
    body: string;
    is_anonymous: boolean;
    status: string;
    escalated_to_moderator: boolean;
    escalation_note: string | null;
    plusone_count: number;
    removed_at: string | null;
    removed_reason: string | null;
    removal_source: string | null;
    created_at: string;
    updated_at: string;
  }>;

  const publicAuthorIds = Array.from(
    new Set(
      typed
        .filter((r) => !r.is_anonymous && r.public_author_id)
        .map((r) => String(r.public_author_id))
    )
  );

  const profiles =
    publicAuthorIds.length > 0 ? await fetchPublicDisplayNames(publicAuthorIds) : [];
  const nameMap = new Map(profiles.map((p) => [p.userId, p.displayName]));

  return typed.map((row) => ({
    id: row.id,
    publicAuthorId: row.is_anonymous ? null : row.public_author_id,
    authorLabel: getComplaintAuthorLabel(
      Boolean(row.is_anonymous),
      row.public_author_id ? nameMap.get(row.public_author_id) : null
    ),
    category: row.category as ComplaintCategory,
    campusId: row.campus_id,
    body: row.body,
    isAnonymous: Boolean(row.is_anonymous),
    status: row.status as ComplaintStatus,
    escalatedToModerator: Boolean(row.escalated_to_moderator),
    escalationNote: row.escalation_note ?? null,
    plusoneCount: Number(row.plusone_count ?? 0),
    removedAt: row.removed_at ?? null,
    removedReason: row.removed_reason ?? null,
    removalSource: (row.removal_source as ComplaintRemovalSource | null) ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

