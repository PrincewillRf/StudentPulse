import {
  COMPLAINT_CATEGORIES,
  type ComplaintCategory,
  type ComplaintRecord,
  type ComplaintStatus,
} from "./types";

/**
 * Pure helper utilities for Step 10 Complaints.
 */

export function getComplaintStatusLabel(status: ComplaintStatus): string {
  switch (status) {
    case "looking_at":
      return "Being looked at";
    case "resolved":
      return "Resolved";
    default:
      return "Open";
  }
}

export function getComplaintAuthorLabel(
  isAnonymous: boolean,
  resolvedDisplayName: string | null | undefined
): string {
  if (isAnonymous) return "Anonymous";
  const clean = resolvedDisplayName?.trim();
  return clean && clean.length > 0 ? clean : "Student";
}

export function sortComplaintsBySupport(items: ComplaintRecord[]): ComplaintRecord[] {
  return [...items].sort((a, b) => {
    if (b.plusoneCount !== a.plusoneCount) return b.plusoneCount - a.plusoneCount;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

export function filterComplaints(
  items: ComplaintRecord[],
  filters: {
    campusId?: string;
    category?: ComplaintCategory | "all";
  }
): ComplaintRecord[] {
  const filtered = items.filter((item) => {
    if (filters.campusId && filters.campusId !== "all" && item.campusId !== filters.campusId) {
      return false;
    }
    if (filters.category && filters.category !== "all" && item.category !== filters.category) {
      return false;
    }
    return true;
  });
  return sortComplaintsBySupport(filtered);
}

export function applyOptimisticPlusone(item: ComplaintRecord): ComplaintRecord {
  const nextHas = !item.hasMyPlusone;
  const nextCount = Math.max(0, item.plusoneCount + (nextHas ? 1 : -1));
  return {
    ...item,
    hasMyPlusone: nextHas,
    plusoneCount: nextCount,
  };
}

export function validateCreateComplaintInput(input: {
  category: string;
  campusId: string;
  body: string;
}): { ok: true } | { ok: false; message: string } {
  if (!COMPLAINT_CATEGORIES.includes(input.category as ComplaintCategory)) {
    return { ok: false, message: "Pick a valid category." };
  }
  if (!input.campusId.trim()) {
    return { ok: false, message: "Pick a campus." };
  }
  const cleanBody = input.body.trim();
  if (cleanBody.length < 5) {
    return { ok: false, message: "Describe the issue (at least 5 characters)." };
  }
  if (cleanBody.length > 600) {
    return { ok: false, message: "Keep it under 600 characters." };
  }
  return { ok: true };
}
