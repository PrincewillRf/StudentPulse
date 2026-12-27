import { createSupabaseServerClient } from "./supabase-server";
import { isForbiddenTempPrivilege } from "./access";
import {
  TEMP_GRANT_DEFAULTS,
  type AdminScopeRecord,
  type CampusRecord,
  type ModuleRecord,
  type RoleRecord,
  type TempGrantDurationHours,
  type TempGrantStatus,
} from "./types";

/**
 * Parameterized data-access helpers for the core module.
 * Always uses the Supabase query builder or parameterized RPC calls — never
 * concatenates user input into SQL strings.
 *
 * Returns safe empty/null fallbacks when .env.local is not configured yet.
 */

export async function fetchActiveCampuses(): Promise<CampusRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("core_campuses")
    .select(
      "id, institution_id, label, dot_color_hex, sort_order, is_active, verification_enabled"
    )
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    institutionId: row.institution_id,
    label: row.label,
    dotColorHex: row.dot_color_hex,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    verificationEnabled: row.verification_enabled,
  }));
}

export async function fetchModules(): Promise<ModuleRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("core_modules")
    .select("id, label, description, is_enabled, permission_slot, settings")
    .order("sort_order", { ascending: true });

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    label: row.label,
    description: row.description,
    isEnabled: row.is_enabled,
    permissionSlot: row.permission_slot,
    settings: (row.settings as Record<string, unknown>) ?? {},
  }));
}

export async function fetchMyRole(): Promise<RoleRecord | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const { data, error } = await supabase
    .from("core_roles")
    .select("user_id, role, last_active_at")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (error || !data) return null;

  return {
    userId: data.user_id,
    role: data.role,
    lastActiveAt: data.last_active_at,
  };
}

export async function fetchMyAdminScope(): Promise<AdminScopeRecord | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const { data, error } = await supabase
    .from("core_admin_scopes")
    .select(
      "user_id, campuses, modules, expires_at, is_frozen, frozen_at, daily_request_limit, weekly_request_limit"
    )
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (error || !data) return null;

  return {
    userId: data.user_id,
    campuses: data.campuses ?? [],
    modules: data.modules ?? [],
    expiresAt: data.expires_at,
    isFrozen: data.is_frozen,
    frozenAt: data.frozen_at,
    dailyRequestLimit: data.daily_request_limit ?? TEMP_GRANT_DEFAULTS.dailyLimit,
    weeklyRequestLimit:
      data.weekly_request_limit ?? TEMP_GRANT_DEFAULTS.weeklyLimit,
  };
}

/**
 * Updates last_active_at on session start at most once per 24 hours.
 * Logged-in users only; enforced inside the database function.
 */
export async function touchLastActive(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return false;

  const { data, error } = await supabase.rpc("core_touch_last_active");
  if (error) return false;
  return Boolean(data);
}

/**
 * Submits a temporary privilege request for an active admin.
 * The database enforces the 3/day and 20/week cap and forbidden privileges.
 */
export async function submitTempPrivilegeRequest(input: {
  privilege: string;
  reason: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const privilege = input.privilege.trim();
  const reason = input.reason.trim();

  if (!privilege || isForbiddenTempPrivilege(privilege)) {
    return {
      ok: false,
      message: "That privilege cannot be requested temporarily.",
    };
  }
  if (reason.length < 5 || reason.length > 500) {
    return {
      ok: false,
      message: "Provide a short reason (5 to 500 characters).",
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured yet." };
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { ok: false, message: "Log in required." };
  }

  const { error } = await supabase.from("core_temp_grants").insert({
    admin_id: userData.user.id,
    privilege,
    reason,
    status: "pending",
  });

  if (error) {
    return {
      ok: false,
      message: "Could not submit request. Check your active scope or daily/weekly limit.",
    };
  }

  return { ok: true };
}

export interface OwnTempGrantRecord {
  id: string;
  privilege: string;
  reason: string;
  status: TempGrantStatus;
  durationHours: TempGrantDurationHours | null;
  expiresAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

/**
 * Fetches the signed-in admin's own temporary privilege requests & grants.
 * Strictly scoped to the caller by RLS on core_temp_grants.
 */
export async function fetchMyTempGrants(limit = 25): Promise<OwnTempGrantRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return [];

  const safeLimit = Math.max(1, Math.min(limit, 50));
  const { data, error } = await supabase
    .from("core_temp_grants")
    .select(
      "id, privilege, reason, status, duration_hours, expires_at, review_note, created_at"
    )
    .eq("admin_id", userData.user.id)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    privilege: row.privilege,
    reason: row.reason,
    status: row.status as TempGrantStatus,
    durationHours: row.duration_hours
      ? (Number(row.duration_hours) as TempGrantDurationHours)
      : null,
    expiresAt: row.expires_at,
    reviewNote: row.review_note,
    createdAt: row.created_at,
  }));
}
