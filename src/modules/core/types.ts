/**
 * Core types and confirmed retention/limit constants for StudentPulse.
 * Mirror the database schema in supabase/migrations/0001_core_structure.sql.
 */

export type UserRole = "student" | "admin" | "moderator";

export type TempGrantStatus =
  | "pending"
  | "approved"
  | "denied"
  | "expired"
  | "revoked";

export type TempGrantDurationHours = 1 | 24 | 168;

export interface CampusRecord {
  id: string;
  institutionId: string;
  label: string;
  dotColorHex: string;
  sortOrder: number;
  isActive: boolean;
  verificationEnabled: boolean;
}

export interface ModuleRecord {
  id: string;
  label: string;
  description: string;
  isEnabled: boolean;
  permissionSlot: string;
  settings: Record<string, unknown>;
}

export interface RoleRecord {
  userId: string;
  role: UserRole;
  lastActiveAt: string | null;
}

export interface AdminScopeRecord {
  userId: string;
  campuses: string[];
  modules: string[];
  expiresAt: string | null;
  isFrozen: boolean;
  frozenAt: string | null;
  dailyRequestLimit: number;
  weeklyRequestLimit: number;
}

export type RemovalSource = "admin_hide" | "moderator_hide" | "author_delete";

/**
 * Standard soft-delete metadata attached to content tables in later steps.
 * Records are never hard-deleted by non-moderators.
 */
export interface SoftDeleteMeta {
  removedAt: string | null;
  removedBy: string | null;
  removedReason: string | null;
  removalSource?: RemovalSource | null;
}

export const RETENTION_DAYS = {
  /** Hidden or removed content kept before a moderator may purge it. */
  hiddenContentPurge: 30,
  /** Author-deleted posts stay visible to admins for 14 days. */
  authorDeletedAdminVisible: 14,
  /** Author-deleted posts stay visible to moderators for 21 days. */
  authorDeletedModeratorVisible: 21,
} as const;

export const TEMP_GRANT_DEFAULTS = {
  dailyLimit: 3,
  weeklyLimit: 20,
  allowedDurationsHours: [1, 24, 168] as readonly TempGrantDurationHours[],
} as const;

/** Privileges that may NEVER be granted temporarily. */
export const FORBIDDEN_TEMP_PRIVILEGES = [
  "manage_admins",
  "grant_permanent_role",
  "freeze_admin",
  "rollback_actions",
  "purge_deleted",
] as const;

export const ACTIVITY_UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
