"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import {
  getAccountErasureConfig,
  getSupabaseAdminClient,
} from "@/modules/core/supabase-admin";
import { isValidCampusId, validateNewNameRecord, validateProfileInput } from "./validation";
import type { DepartmentRecord, FacultyRecord } from "./types";

export interface ProfileActionResult {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export async function saveProfileAction(input: {
  displayName: string;
  homeCampusId: string | null;
  facultyId: string | null;
  departmentId: string | null;
  level: string | null;
  matricNumber: string | null;
}): Promise<ProfileActionResult> {
  const check = validateProfileInput({
    displayName: input.displayName,
    homeCampusId: input.homeCampusId,
    level: input.level,
    matricNumber: input.matricNumber,
  });

  if (!check.ok) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: check.fieldErrors,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { status: "error", message: "Log in required." };
  }

  const { error } = await supabase.from("profiles_profiles").upsert(
    {
      user_id: userData.user.id,
      display_name: check.displayName,
      home_campus_id: check.homeCampusId,
      faculty_id: input.facultyId || null,
      department_id: input.departmentId || null,
      level: check.level,
      matric_number: check.matricNumber,
      home_campus_prompt_dismissed: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    return {
      status: "error",
      message: "Could not save your profile right now. Try again.",
    };
  }

  revalidatePath("/me");
  revalidatePath("/me/posts");
  revalidatePath("/me/saved");
  revalidatePath("/");
  revalidatePath("/posts", "layout");
  revalidatePath("/places", "layout");
  revalidatePath("/transport", "layout");
  revalidatePath("/complaints");
  revalidatePath("/notifications");
  revalidatePath("/admin");
  revalidatePath("/moderator");
  return { status: "success", message: "Profile saved." };
}

export async function setHomeCampusPromptAction(
  campusId: string | null,
  dismissOnly: boolean
): Promise<ProfileActionResult> {
  if (!dismissOnly && !isValidCampusId(campusId)) {
    return { status: "error", message: "Choose a campus first." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { status: "error", message: "Log in required." };
  }

  const payload = dismissOnly
    ? { home_campus_prompt_dismissed: true, updated_at: new Date().toISOString() }
    : {
        home_campus_id: campusId,
        home_campus_prompt_dismissed: true,
        updated_at: new Date().toISOString(),
      };

  const { error } = await supabase
    .from("profiles_profiles")
    .update(payload)
    .eq("user_id", userData.user.id);

  if (error) {
    return { status: "error", message: "Could not update home campus." };
  }

  revalidatePath("/me");
  revalidatePath("/");
  return { status: "success" };
}

export async function createFacultyRecordAction(input: {
  campusId: string;
  name: string;
}): Promise<{ ok: true; record: FacultyRecord } | { ok: false; message: string }> {
  if (!isValidCampusId(input.campusId)) {
    return { ok: false, message: "Pick your home campus before adding a faculty." };
  }
  const check = validateNewNameRecord(input.name);
  if (!check.ok) {
    return { ok: false, message: check.error };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { data, error } = await supabase
    .from("profiles_faculties")
    .insert({
      campus_id: input.campusId,
      name: check.name,
      normalized_name: check.normalizedName,
      review_status: "unreviewed",
      created_by: userData.user.id,
    })
    .select("id, campus_id, name, normalized_name, review_status")
    .single();

  if (error || !data) {
    return {
      ok: false,
      message: "That faculty may already exist on this campus. Pick it from suggestions.",
    };
  }

  return {
    ok: true,
    record: {
      id: data.id,
      campusId: data.campus_id,
      name: data.name,
      normalizedName: data.normalized_name,
      reviewStatus: data.review_status,
    },
  };
}

export async function createDepartmentRecordAction(input: {
  campusId: string;
  facultyId: string | null;
  name: string;
}): Promise<{ ok: true; record: DepartmentRecord } | { ok: false; message: string }> {
  if (!isValidCampusId(input.campusId)) {
    return { ok: false, message: "Pick your home campus before adding a department." };
  }
  const check = validateNewNameRecord(input.name);
  if (!check.ok) {
    return { ok: false, message: check.error };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { data, error } = await supabase
    .from("profiles_departments")
    .insert({
      campus_id: input.campusId,
      faculty_id: input.facultyId || null,
      name: check.name,
      normalized_name: check.normalizedName,
      review_status: "unreviewed",
      created_by: userData.user.id,
    })
    .select("id, campus_id, faculty_id, name, normalized_name, review_status")
    .single();

  if (error || !data) {
    return {
      ok: false,
      message: "That department may already exist on this campus. Pick it from suggestions.",
    };
  }

  return {
    ok: true,
    record: {
      id: data.id,
      campusId: data.campus_id,
      facultyId: data.faculty_id,
      name: data.name,
      normalizedName: data.normalized_name,
      reviewStatus: data.review_status,
    },
  };
}

/**
 * Deletes/anonymises the caller's own profile (subject to NDPA 2023 legal review).
 * Removes profile details, clears saved items, signs out the session.
 * Note: deleting the auth.users email row also requires a server-side admin
 * auth call when SUPABASE_SERVICE_ROLE_KEY is configured in production.
 */
export async function deleteOwnAccountAction(input: {
  confirmText: string;
  password: string;
}): Promise<ProfileActionResult> {
  if (input.confirmText.trim() !== "DELETE") {
    return {
      status: "error",
      message: "Type DELETE exactly to confirm account deletion.",
    };
  }
  if (!input.password) {
    return {
      status: "error",
      message: "Enter your current password to confirm account deletion.",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: "error", message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user?.email) {
    return { status: "error", message: "Log in required." };
  }

  // Reauthenticate before performing irreversible anonymisation.
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: userData.user.email,
    password: input.password,
  });
  if (reauthError) {
    return {
      status: "error",
      message: "Password verification failed. Account was not deleted.",
    };
  }

  // Full auth.users erasure is opt-in and only safe once retained content has
  // been reassigned to a retention sentinel (content FKs are ON DELETE CASCADE).
  const erasure = getAccountErasureConfig();
  const adminClient = getSupabaseAdminClient();
  const fullErasureArmed =
    erasure.enabled && Boolean(erasure.sentinelUserId) && Boolean(adminClient);

  if (fullErasureArmed && erasure.sentinelUserId) {
    // Reassign posts/comments/reports/complaints/reviews to the sentinel and
    // anonymise the profile in one transactional RPC. Abort before any auth
    // deletion if this fails.
    const { error: prepError } = await supabase.rpc(
      "profiles_prepare_identity_erasure",
      { p_sentinel_id: erasure.sentinelUserId }
    );
    if (prepError) {
      return {
        status: "error",
        message:
          "Could not complete account deletion. Your content was not changed. Please try again or contact support.",
      };
    }

    // Content is now retained under "Deleted student"; personal rows cascade.
    const { error: authDeleteError } = await adminClient!.auth.admin.deleteUser(
      userData.user.id
    );
    if (authDeleteError) {
      // The auth row (and its email) remains, but content is already safe.
      return {
        status: "error",
        message:
          "Your posts and comments were anonymised, but removing the login identity failed. Please contact support to finish account erasure.",
      };
    }
  } else {
    // Default self-serve deletion: anonymise profile + content attribution.
    // The auth.users row (login email) is retained for security/legal records;
    // see the Privacy page and supabase/migrations/0022 for full identity erasure.
    const { error } = await supabase.rpc("profiles_anonymize_own_account");
    if (error) {
      return {
        status: "error",
        message: "Could not delete your account right now. Try again.",
      };
    }
  }

  revalidatePath("/me");
  revalidatePath("/");
  revalidatePath("/posts", "layout");
  revalidatePath("/places", "layout");
  revalidatePath("/transport", "layout");
  revalidatePath("/complaints");

  await supabase.auth.signOut();
  redirect("/");
}

/**
 * Toggles a saved post, place, or complaint in profiles_saved (RLS own-row only).
 */
export async function toggleSavedItemAction(input: {
  targetType: "post" | "place" | "complaint";
  targetId: string;
}): Promise<{ ok: true; isSaved: boolean } | { ok: false; message: string }> {
  const cleanId = input.targetId.trim();
  if (!cleanId) return { ok: false, message: "Invalid item." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false, message: "Log in required to save items." };

  const { data: existing } = await supabase
    .from("profiles_saved")
    .select("id")
    .eq("user_id", userData.user.id)
    .eq("target_type", input.targetType)
    .eq("target_id", cleanId)
    .maybeSingle();

  let isSaved = false;
  if (existing) {
    const { error } = await supabase
      .from("profiles_saved")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", userData.user.id);
    if (error) return { ok: false, message: "Could not remove saved item." };
    isSaved = false;
  } else {
    const { error } = await supabase.from("profiles_saved").insert({
      user_id: userData.user.id,
      target_type: input.targetType,
      target_id: cleanId,
    });
    if (error) return { ok: false, message: "Could not save item." };
    isSaved = true;
  }

  revalidatePath("/me");
  revalidatePath("/me/saved");
  if (input.targetType === "post") revalidatePath(`/posts/${cleanId}`);
  if (input.targetType === "place") revalidatePath(`/places/${cleanId}`);

  return { ok: true, isSaved };
}
