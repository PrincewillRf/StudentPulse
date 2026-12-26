import { CAMPUSES } from "@/modules/core/config";
import type { AdminScopeBannerInfo } from "./types";

const CAMPUS_LABELS = new Map(CAMPUSES.map((c) => [c.id, c.label]));

/**
 * Formats the scope banner text naming the exact campuses and modules
 * an admin may act on.
 */
export function formatAdminScopeBanner(scope: AdminScopeBannerInfo): string {
  if (scope.role === "moderator") {
    return "Scope: All campuses · All modules (Moderator)";
  }
  const campusesText =
    scope.campuses.length > 0
      ? scope.campuses.map((id) => CAMPUS_LABELS.get(id) ?? id).join(", ")
      : "No campuses assigned";
  const modulesText =
    scope.modules.length > 0 ? scope.modules.join(", ") : "No modules assigned";

  return `Scope: ${campusesText} · Modules: ${modulesText}`;
}

/**
 * Filters a list of records down to the admin's allowed campuses
 * (moderators see all campuses).
 */
export function filterByAdminCampusScope<T extends { campusId: string | null }>(
  items: readonly T[],
  scope: AdminScopeBannerInfo
): T[] {
  if (scope.role === "moderator") return [...items];
  const allowed = new Set(scope.campuses);
  return items.filter((item) => item.campusId !== null && allowed.has(item.campusId));
}

export function truncatePreview(text: string | null, max = 90): string {
  if (!text) return "(No text preview available)";
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}
