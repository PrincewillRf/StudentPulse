import {
  AUDIT_PAGE_SIZE,
  type ModeratorAdminRow,
  type ModeratorAuditRow,
  type RollbackPreviewCounts,
} from "./types";

/**
 * Pure helper functions for the Step 8 Moderator module.
 */

export function isAtRequestLimit(admin: {
  requestsLast24h: number;
  dailyRequestLimit: number;
  requestsLast7d: number;
  weeklyRequestLimit: number;
}): boolean {
  return (
    admin.requestsLast24h >= admin.dailyRequestLimit ||
    admin.requestsLast7d >= admin.weeklyRequestLimit
  );
}

export function formatRequestLimitLabel(admin: {
  requestsLast24h: number;
  dailyRequestLimit: number;
  requestsLast7d: number;
  weeklyRequestLimit: number;
}): string {
  const daily = `${admin.requestsLast24h}/${admin.dailyRequestLimit} today`;
  const weekly = `${admin.requestsLast7d}/${admin.weeklyRequestLimit} this week`;
  return `${daily} · ${weekly}`;
}

export function canUndoAuditRow(row: Pick<ModeratorAuditRow, "isReversible" | "beforeState" | "action">): boolean {
  if (!row.isReversible || !row.beforeState) return false;
  if (row.action.startsWith("undo_")) return false;
  return true;
}

export function collectUndoneLogIds(
  rows: readonly Pick<ModeratorAuditRow, "action" | "afterState" | "note">[]
): Set<string> {
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row.action.startsWith("undo_")) continue;
    const raw = row.afterState?.undone_log_id;
    if (typeof raw === "string" && raw.trim()) {
      ids.add(raw.trim());
    }
    if (typeof row.note === "string" && row.note.trim()) {
      const directMatch = row.note.match(/Undid audit entry\s+([0-9a-f-]{8,64})/i);
      if (directMatch?.[1]) ids.add(directMatch[1]);
      const tagMatch = row.note.match(/\[log:([0-9a-f-]{8,64})\]/i);
      if (tagMatch?.[1]) ids.add(tagMatch[1]);
    }
  }
  return ids;
}

export function formatRollbackSummary(counts: RollbackPreviewCounts): string {
  if (counts.total === 0) {
    return "No reversible admin actions found since that date.";
  }
  const parts: string[] = [];
  if (counts.posts > 0) parts.push(`${counts.posts} ${counts.posts === 1 ? "post" : "posts"}`);
  if (counts.comments > 0) parts.push(`${counts.comments} ${counts.comments === 1 ? "comment" : "comments"}`);
  if (counts.fareComplaints > 0) {
    parts.push(`${counts.fareComplaints} fare ${counts.fareComplaints === 1 ? "complaint" : "complaints"}`);
  }
  if (counts.places > 0) {
    parts.push(`${counts.places} ${counts.places === 1 ? "place/review" : "places/reviews"}`);
  }
  if (counts.complaints > 0) {
    parts.push(`${counts.complaints} ${counts.complaints === 1 ? "complaint" : "complaints"}`);
  }
  if (counts.nameEdits > 0) {
    parts.push(`${counts.nameEdits} name ${counts.nameEdits === 1 ? "edit" : "edits"}`);
  }
  return `Will undo ${counts.total} ${counts.total === 1 ? "action" : "actions"} (${parts.join(", ")}).`;
}

export function parseModuleSettingsJson(raw: string):
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: {} };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, message: "Settings must be a JSON object (e.g. {})." };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, message: "Settings must be valid JSON." };
  }
}

export function paginateAuditRows(
  rows: ModeratorAuditRow[],
  pageSize = AUDIT_PAGE_SIZE,
  offset = 0
): { items: ModeratorAuditRow[]; hasMore: boolean; nextOffset: number } {
  const safeSize = Math.max(1, Math.min(pageSize, 50));
  const safeOffset = Math.max(0, offset);
  const items = rows.slice(safeOffset, safeOffset + safeSize);
  const nextOffset = safeOffset + items.length;
  return {
    items,
    hasMore: nextOffset < rows.length,
    nextOffset,
  };
}

export function formatAdminStatusLabel(
  admin: Pick<ModeratorAdminRow, "role" | "isFrozen" | "expiresAt">,
  nowMs: number
): string {
  if (admin.role === "moderator") return "Moderator";
  if (admin.isFrozen) return "Frozen";
  if (admin.expiresAt) {
    const exp = Date.parse(admin.expiresAt);
    if (Number.isFinite(exp) && exp <= nowMs) return "Expired";
  }
  return "Active";
}

export function formatDurationLabel(hours: number | null): string {
  if (hours === 1) return "1 hour";
  if (hours === 24) return "24 hours";
  if (hours === 168) return "7 days";
  return "—";
}
