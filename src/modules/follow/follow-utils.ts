import {
  FOLLOW_TARGET_TYPES,
  type FollowLookupSets,
  type FollowRecord,
  type FollowTargetType,
  type NotificationRecord,
} from "./types";

/**
 * Pure helper utilities for Step 11 Follow, "For you", & notifications.
 */

export function isValidFollowTargetType(value: string): value is FollowTargetType {
  return FOLLOW_TARGET_TYPES.includes(value as FollowTargetType);
}

export function buildFollowLookupSets(follows: readonly FollowRecord[]): FollowLookupSets {
  const campuses: string[] = [];
  const departments: string[] = [];
  const levels: number[] = [];
  const places: string[] = [];
  const posts: string[] = [];

  for (const f of follows) {
    if (f.targetType === "campus") campuses.push(f.targetId);
    else if (f.targetType === "department") departments.push(f.targetId);
    else if (f.targetType === "level") {
      const n = Number(f.targetId);
      if (Number.isFinite(n)) levels.push(n);
    } else if (f.targetType === "place") places.push(f.targetId);
    else if (f.targetType === "post") posts.push(f.targetId);
  }

  return { campuses, departments, levels, places, posts };
}

export function hasAnyFeedFollows(sets: FollowLookupSets): boolean {
  return (
    sets.campuses.length > 0 ||
    sets.departments.length > 0 ||
    sets.levels.length > 0 ||
    sets.posts.length > 0
  );
}

export function matchesForYouPost(
  post: {
    id: string;
    isAllCampuses: boolean;
    audienceCampuses: readonly string[];
    narrowDepartmentId: string | null;
    narrowLevels: readonly number[];
  },
  sets: FollowLookupSets
): boolean {
  if (sets.posts.includes(post.id)) return true;
  if (post.narrowDepartmentId && sets.departments.includes(post.narrowDepartmentId)) {
    return true;
  }
  if (post.narrowLevels.some((lvl) => sets.levels.includes(lvl))) {
    return true;
  }
  if (sets.campuses.length > 0) {
    if (post.isAllCampuses) return true;
    if (post.audienceCampuses.some((c) => sets.campuses.includes(c))) return true;
  }
  return false;
}

export function countUnreadNotifications(items: readonly NotificationRecord[]): number {
  return items.filter((n) => !n.isRead).length;
}

export function isSafeRelativeLinkPath(path: string | null | undefined): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  if (/^\/[^/]/.test(trimmed)) return trimmed;
  return null;
}

export function formatFollowTargetTypeLabel(targetType: FollowTargetType): string {
  switch (targetType) {
    case "department":
      return "Department";
    case "level":
      return "Level";
    case "campus":
      return "Campus";
    case "place":
      return "Place";
    case "post":
      return "Post";
  }
}
