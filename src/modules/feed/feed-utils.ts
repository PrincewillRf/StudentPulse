import { CAMPUSES } from "@/modules/core/config";
import type { FeedFilter, FeedPost, PostType } from "./types";

const CAMPUS_MAP = new Map(CAMPUSES.map((c) => [c.id, c]));

export function getCampusDisplay(campusId: string | null): {
  label: string;
  dotColorVar: string;
} {
  if (!campusId) {
    return { label: "All campuses", dotColorVar: "var(--brand-accent)" };
  }
  const found = CAMPUS_MAP.get(campusId);
  return found
    ? { label: found.label, dotColorVar: found.dotColorVar }
    : { label: campusId, dotColorVar: "var(--text-soft)" };
}

export function getPostTypeLabel(type: PostType): string {
  switch (type) {
    case "notice":
      return "Notice";
    case "event":
      return "Event";
    case "deal":
      return "Deal";
    case "lost":
      return "Lost";
    case "other":
      return "Other";
  }
}

/**
 * Compact relative age string. Posts never auto-expire; age is always shown.
 */
export function formatPostAge(
  createdAt: string,
  now: Date = new Date()
): string {
  const createdMs = new Date(createdAt).getTime();
  if (Number.isNaN(createdMs)) return "";

  const diffSec = Math.max(0, Math.floor((now.getTime() - createdMs) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths}mo ago`;
}

export const POST_EDIT_WINDOW_MINUTES = 30;
export const POST_EDIT_WINDOW_MS = POST_EDIT_WINDOW_MINUTES * 60 * 1000;

export function getPostEditWindowStatus(
  createdAt: string,
  nowMs: number = Date.now()
): { canEdit: boolean; remainingMinutes: number; label: string } {
  const createdMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) {
    return {
      canEdit: false,
      remainingMinutes: 0,
      label: "Editing window (30 minutes after posting) has expired.",
    };
  }
  const remainingMs = createdMs + POST_EDIT_WINDOW_MS - nowMs;
  if (remainingMs <= 0) {
    return {
      canEdit: false,
      remainingMinutes: 0,
      label: "Editing window (30 minutes after posting) has expired.",
    };
  }
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  return {
    canEdit: true,
    remainingMinutes,
    label: `Editable for ${remainingMinutes}m`,
  };
}

/**
 * One-line audience label when a post is narrowed (e.g. "Computer Science · 200L").
 * Returns null if the post is NOT narrowed.
 */
export function formatNarrowedLine(post: FeedPost): string | null {
  const parts: string[] = [];
  if (post.narrowDepartmentName) parts.push(post.narrowDepartmentName);
  else if (post.narrowFacultyName) parts.push(post.narrowFacultyName);

  if (post.narrowLevels.length > 0) {
    parts.push(post.narrowLevels.map((l) => `${l}L`).join(", "));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Describes where a newly published post is visible for the "Posted" success screen.
 */
export function formatVisibilitySummary(post: {
  isAllCampuses: boolean;
  audienceCampuses: string[];
  narrowDepartmentName?: string | null;
  narrowFacultyName?: string | null;
  narrowLevels?: number[];
}): string {
  const base = post.isAllCampuses
    ? "All campuses"
    : post.audienceCampuses
        .map((id) => getCampusDisplay(id).label)
        .join(", ");

  const extra: string[] = [];
  if (post.narrowDepartmentName) extra.push(post.narrowDepartmentName);
  else if (post.narrowFacultyName) extra.push(post.narrowFacultyName);
  if (post.narrowLevels && post.narrowLevels.length > 0) {
    extra.push(post.narrowLevels.map((l) => `${l}L`).join(", "));
  }
  return extra.length > 0 ? `${base} (${extra.join(" · ")})` : base;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates a keyset pagination cursor before sending it to a PostgREST filter.
 */
export function isValidFeedCursor(
  cursor: { createdAt: string; id: string } | null | undefined
): cursor is { createdAt: string; id: string } {
  if (!cursor) return false;
  if (typeof cursor.createdAt !== "string" || typeof cursor.id !== "string") {
    return false;
  }
  if (!UUID_PATTERN.test(cursor.id)) return false;
  const parsed = Date.parse(cursor.createdAt);
  return Number.isFinite(parsed);
}

/**
 * Sorts posts newest-first with deterministic descending id tie-breaking.
 * Matches the database ordering: ORDER BY created_at DESC, id DESC.
 */
export function sortFeedPostsNewestFirst(
  posts: readonly FeedPost[]
): FeedPost[] {
  return [...posts].sort((a, b) => {
    const aMs = Date.parse(a.createdAt);
    const bMs = Date.parse(b.createdAt);
    const aValid = Number.isFinite(aMs);
    const bValid = Number.isFinite(bMs);

    if (aValid && bValid && aMs !== bMs) {
      return bMs - aMs;
    }
    if (aValid !== bValid) {
      return aValid ? -1 : 1;
    }
    if (a.createdAt !== b.createdAt) {
      return a.createdAt < b.createdAt ? 1 : -1;
    }
    if (a.id === b.id) return 0;
    return a.id < b.id ? 1 : -1;
  });
}

/**
 * Filters feed posts by active campus tab and optional faculty/department filter.
 */
export function filterFeedPosts(
  posts: readonly FeedPost[],
  filter: FeedFilter
): FeedPost[] {
  const q = filter.searchQuery.trim().toLowerCase();

  return posts.filter((post) => {
    if (post.removedAt || post.isHiddenByReports) return false;

    if (filter.tab === "my-campus" && filter.homeCampusId) {
      const matchesHome =
        post.isAllCampuses || post.audienceCampuses.includes(filter.homeCampusId);
      if (!matchesHome) return false;
    } else if (
      filter.tab !== "all" &&
      filter.tab !== "for-you" &&
      filter.tab !== "my-campus"
    ) {
      const matchesCampus =
        post.isAllCampuses || post.audienceCampuses.includes(filter.tab);
      if (!matchesCampus) return false;
    }

    if (filter.facultyId && post.narrowFacultyId !== filter.facultyId) {
      return false;
    }
    if (filter.departmentId && post.narrowDepartmentId !== filter.departmentId) {
      return false;
    }
    if (q) {
      const haystack = [
        post.body,
        post.eventVenue ?? "",
        post.whereSpot ?? "",
        post.narrowFacultyName ?? "",
        post.narrowDepartmentName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

/**
 * Computes counts for the one-line "Today" bar under the header.
 */
export function computeTodayCounts(
  posts: readonly FeedPost[],
  now: Date = new Date()
): { notices: number; events: number } {
  const dayStartMs = now.getTime() - 24 * 60 * 60 * 1000;
  let notices = 0;
  let events = 0;

  for (const post of posts) {
    if (post.removedAt || post.isHiddenByReports) continue;
    const ms = new Date(post.createdAt).getTime();
    if (Number.isNaN(ms) || ms < dayStartMs) continue;
    if (post.type === "notice") notices += 1;
    if (post.type === "event") events += 1;
  }
  return { notices, events };
}
