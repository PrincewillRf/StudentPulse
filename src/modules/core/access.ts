import {
  ACTIVITY_UPDATE_INTERVAL_MS,
  FORBIDDEN_TEMP_PRIVILEGES,
  RETENTION_DAYS,
  TEMP_GRANT_DEFAULTS,
  type AdminScopeRecord,
  type SoftDeleteMeta,
  type UserRole,
} from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure UX-layer access helpers.
 * NOTE: Database RLS is always the real source of enforcement.
 */

export function isAdminOrModerator(role: UserRole | null): boolean {
  return role === "admin" || role === "moderator";
}

export function isAdminScopeActive(
  scope: AdminScopeRecord | null,
  now: Date = new Date()
): boolean {
  if (!scope || scope.isFrozen) return false;
  if (!scope.expiresAt) return true;
  return new Date(scope.expiresAt).getTime() > now.getTime();
}

export function hasAdminScope(
  role: UserRole | null,
  scope: AdminScopeRecord | null,
  required: { campusId?: string; moduleId?: string },
  now: Date = new Date()
): boolean {
  if (role === "moderator") return true;
  if (role !== "admin") return false;
  if (!isAdminScopeActive(scope, now) || !scope) return false;

  if (required.campusId && !scope.campuses.includes(required.campusId)) {
    return false;
  }
  if (required.moduleId && !scope.modules.includes(required.moduleId)) {
    return false;
  }
  return true;
}

export function isForbiddenTempPrivilege(privilege: string): boolean {
  const normalized = privilege.trim().toLowerCase();
  return (FORBIDDEN_TEMP_PRIVILEGES as readonly string[]).includes(normalized);
}

/**
 * Enforces the default 3/day and 20/week request caps (denied requests count).
 */
export function canRequestTempPrivilege(
  counts: { last24h: number; last7d: number },
  limits?: { daily?: number; weekly?: number }
): { allowed: boolean; reason?: string } {
  const daily = limits?.daily ?? TEMP_GRANT_DEFAULTS.dailyLimit;
  const weekly = limits?.weekly ?? TEMP_GRANT_DEFAULTS.weeklyLimit;

  if (counts.last24h >= daily) {
    return {
      allowed: false,
      reason: `Daily limit reached (${daily} requests per 24 hours).`,
    };
  }
  if (counts.last7d >= weekly) {
    return {
      allowed: false,
      reason: `Weekly limit reached (${weekly} requests per 7 days).`,
    };
  }
  return { allowed: true };
}

/**
 * Returns true if last_active_at should be refreshed (at most once per 24h).
 */
export function shouldUpdateLastActive(
  lastActiveAt: string | null,
  now: Date = new Date()
): boolean {
  if (!lastActiveAt) return true;
  const lastMs = new Date(lastActiveAt).getTime();
  if (Number.isNaN(lastMs)) return true;
  return now.getTime() - lastMs >= ACTIVITY_UPDATE_INTERVAL_MS;
}

/**
 * Determines whether a soft-deleted record is visible to the caller's role.
 * Author-deleted posts stay visible to admins for 14 days and moderators for 21 days.
 */
export function canViewSoftDeleted(
  meta: SoftDeleteMeta,
  viewerRole: UserRole | null,
  now: Date = new Date()
): boolean {
  if (!meta.removedAt) return true;
  if (!viewerRole || viewerRole === "student") return false;

  const ageMs = now.getTime() - new Date(meta.removedAt).getTime();
  if (Number.isNaN(ageMs)) return false;

  if (meta.removalSource === "author_delete") {
    const windowDays =
      viewerRole === "moderator"
        ? RETENTION_DAYS.authorDeletedModeratorVisible
        : RETENTION_DAYS.authorDeletedAdminVisible;
    return ageMs <= windowDays * DAY_MS;
  }

  // Hidden/removed by admin or moderator remains visible inside moderation tools.
  return true;
}

/**
 * Returns true once a hidden/removed record has passed its waiting period
 * and may be permanently purged by a moderator.
 */
export function canModeratorPurge(
  meta: SoftDeleteMeta,
  viewerRole: UserRole | null,
  now: Date = new Date()
): boolean {
  if (viewerRole !== "moderator" || !meta.removedAt) return false;
  const ageMs = now.getTime() - new Date(meta.removedAt).getTime();
  if (Number.isNaN(ageMs)) return false;

  const requiredDays =
    meta.removalSource === "author_delete"
      ? RETENTION_DAYS.authorDeletedModeratorVisible
      : RETENTION_DAYS.hiddenContentPurge;

  return ageMs >= requiredDays * DAY_MS;
}
