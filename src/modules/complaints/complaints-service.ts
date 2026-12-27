import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchPublicDisplayNames } from "@/modules/profiles/profiles-service";
import { getComplaintAuthorLabel, sortComplaintsBySupport } from "./complaints-utils";
import type { ComplaintCategory, ComplaintRecord, ComplaintStatus } from "./types";

/**
 * Parameterized server-side reads for Step 10 Complaints.
 * Reads from complaints_public_list so anonymous authors are ALWAYS masked
 * to NULL for guests, students, and admins.
 */

export async function fetchGeneralComplaints(): Promise<ComplaintRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id ?? null;

  const { data: rows, error } = await supabase
    .from("complaints_public_list")
    .select(
      "id, public_author_id, category, campus_id, body, is_anonymous, status, escalated_to_moderator, plusone_count, created_at, updated_at"
    )
    .order("plusone_count", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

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
