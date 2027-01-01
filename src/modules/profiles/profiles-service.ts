import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import type {
  DepartmentRecord,
  FacultyRecord,
  PublicProfileSummary,
  StudyLevel,
  UserProfile,
} from "./types";

/**
 * Parameterized server-side data-access helpers for the profiles module.
 * All queries go through the Supabase query builder or parameterized RPCs.
 * Returns null / [] cleanly when .env.local is not configured yet.
 */

export async function fetchMyProfile(): Promise<UserProfile | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const { data, error } = await supabase
    .from("profiles_profiles")
    .select(
      "user_id, display_name, home_campus_id, faculty_id, department_id, level, matric_number, home_campus_prompt_dismissed, is_deleted, last_active_at"
    )
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (error || !data) return null;

  return {
    userId: data.user_id,
    displayName: data.display_name,
    homeCampusId: data.home_campus_id,
    facultyId: data.faculty_id,
    departmentId: data.department_id,
    level: (data.level as StudyLevel | null) ?? null,
    matricNumber: data.matric_number,
    homeCampusPromptDismissed: data.home_campus_prompt_dismissed,
    isDeleted: data.is_deleted,
    lastActiveAt: data.last_active_at,
  };
}

export async function fetchMyHomeCampusId(): Promise<string | null> {
  const profile = await fetchMyProfile();
  if (!profile || profile.isDeleted) return null;
  return profile.homeCampusId;
}

export async function fetchPublicDisplayNames(
  userIds: string[]
): Promise<PublicProfileSummary[]> {
  if (userIds.length === 0) return [];
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("profiles_public_directory")
    .select("user_id, display_name, has_ebsu_badge, home_campus_id, level")
    .in("user_id", userIds);

  if (error || !data) return [];

  return data.map((row) => ({
    userId: row.user_id,
    displayName: row.display_name,
    hasEbsuBadge: Boolean(row.has_ebsu_badge),
    homeCampusId: row.home_campus_id,
    level: (row.level as StudyLevel | null) ?? null,
  }));
}

/**
 * One privacy-safe public student profile for the /users/[id] mini-profile.
 * Reuses profiles_public_directory (display name, badge, campus, level only —
 * never email or matric number). Returns null for unknown ids. Deleted accounts
 * still resolve with display_name "Deleted student" so the page can render an
 * anonymised state instead of a broken 404.
 */
export async function fetchPublicStudentProfile(
  userId: string
): Promise<PublicProfileSummary | null> {
  const cleanId = userId.trim();
  if (!cleanId) return null;
  const rows = await fetchPublicDisplayNames([cleanId]);
  return rows[0] ?? null;
}

export async function fetchActiveFaculties(
  campusId?: string | null
): Promise<FacultyRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  let query = supabase
    .from("profiles_faculties")
    .select("id, campus_id, name, normalized_name, review_status")
    .is("removed_at", null)
    .is("merged_into_id", null)
    .order("name", { ascending: true });

  if (campusId) {
    query = query.eq("campus_id", campusId);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    campusId: row.campus_id,
    name: row.name,
    normalizedName: row.normalized_name,
    reviewStatus: row.review_status,
  }));
}

export type SavedTargetType = "post" | "place" | "complaint";

export interface SavedItemRecord {
  id: string;
  targetType: SavedTargetType;
  targetId: string;
  createdAt: string;
}

export async function fetchMySavedItems(
  targetType?: SavedTargetType
): Promise<SavedItemRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  let query = supabase
    .from("profiles_saved")
    .select("id, target_type, target_id, created_at")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: false });

  if (targetType) {
    query = query.eq("target_type", targetType);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    targetType: row.target_type as SavedTargetType,
    targetId: row.target_id,
    createdAt: row.created_at,
  }));
}

export async function fetchIsItemSaved(
  targetType: SavedTargetType,
  targetId: string
): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return false;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return false;

  const { data, error } = await supabase
    .from("profiles_saved")
    .select("id")
    .eq("user_id", userData.user.id)
    .eq("target_type", targetType)
    .eq("target_id", targetId)
    .maybeSingle();

  return !error && Boolean(data);
}

export async function fetchActiveDepartments(
  campusId?: string | null
): Promise<DepartmentRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  let query = supabase
    .from("profiles_departments")
    .select("id, campus_id, faculty_id, name, normalized_name, review_status")
    .is("removed_at", null)
    .is("merged_into_id", null)
    .order("name", { ascending: true });

  if (campusId) {
    query = query.eq("campus_id", campusId);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    campusId: row.campus_id,
    facultyId: row.faculty_id,
    name: row.name,
    normalizedName: row.normalized_name,
    reviewStatus: row.review_status,
  }));
}
