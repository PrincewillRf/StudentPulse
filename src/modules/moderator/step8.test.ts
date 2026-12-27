import { describe, expect, it } from "vitest";
import {
  canUndoAuditRow,
  formatAdminStatusLabel,
  formatDurationLabel,
  formatRequestLimitLabel,
  formatRollbackSummary,
  isAtRequestLimit,
  paginateAuditRows,
  parseModuleSettingsJson,
} from "./moderator-utils";
import type { ModeratorAuditRow } from "./types";

function makeAuditRow(overrides: Partial<ModeratorAuditRow> = {}): ModeratorAuditRow {
  return {
    logId: "log-1",
    actorId: "admin-1",
    actorName: "Chidi",
    actorRole: "admin",
    action: "hide_post",
    targetModule: "reports",
    targetTable: "feed_posts",
    targetId: "post-1",
    campusId: "permsite",
    beforeState: { removed_at: null },
    afterState: { removed_at: "2026-12-26T00:00:00Z" },
    isReversible: true,
    note: "Spam",
    createdAt: "2026-12-26T00:00:00Z",
    totalCount: 1,
    ...overrides,
  };
}

describe("Step 8 moderator utils", () => {
  it("detects when an admin reaches daily or weekly temp-grant limit", () => {
    expect(
      isAtRequestLimit({
        requestsLast24h: 2,
        dailyRequestLimit: 3,
        requestsLast7d: 10,
        weeklyRequestLimit: 20,
      })
    ).toBe(false);

    expect(
      isAtRequestLimit({
        requestsLast24h: 3,
        dailyRequestLimit: 3,
        requestsLast7d: 10,
        weeklyRequestLimit: 20,
      })
    ).toBe(true);

    expect(
      formatRequestLimitLabel({
        requestsLast24h: 3,
        dailyRequestLimit: 3,
        requestsLast7d: 12,
        weeklyRequestLimit: 20,
      })
    ).toBe("3/3 today · 12/20 this week");
  });

  it("checks single-action undo eligibility accurately", () => {
    expect(canUndoAuditRow(makeAuditRow())).toBe(true);
    expect(canUndoAuditRow(makeAuditRow({ isReversible: false }))).toBe(false);
    expect(canUndoAuditRow(makeAuditRow({ beforeState: null }))).toBe(false);
    expect(canUndoAuditRow(makeAuditRow({ action: "undo_hide_post" }))).toBe(false);
  });

  it("formats rollback preview summaries cleanly", () => {
    expect(
      formatRollbackSummary({
        posts: 0,
        comments: 0,
        fareComplaints: 0,
        places: 0,
        complaints: 0,
        nameEdits: 0,
        total: 0,
      })
    ).toBe("No reversible admin actions found since that date.");

    expect(
      formatRollbackSummary({
        posts: 2,
        comments: 1,
        fareComplaints: 1,
        places: 0,
        complaints: 0,
        nameEdits: 3,
        total: 7,
      })
    ).toBe("Will undo 7 actions (2 posts, 1 comment, 1 fare complaint, 3 name edits).");
  });

  it("validates module settings JSON objects and rejects arrays or invalid JSON", () => {
    expect(parseModuleSettingsJson("")).toEqual({ ok: true, value: {} });
    expect(parseModuleSettingsJson('{"maxPerDay": 5}')).toEqual({
      ok: true,
      value: { maxPerDay: 5 },
    });
    expect(parseModuleSettingsJson("[1,2,3]").ok).toBe(false);
    expect(parseModuleSettingsJson("{bad").ok).toBe(false);
  });

  it("paginates audit rows 15 at a time", () => {
    const rows = Array.from({ length: 20 }, (_, i) =>
      makeAuditRow({ logId: `log-${i + 1}`, totalCount: 20 })
    );
    const page1 = paginateAuditRows(rows, 15, 0);
    expect(page1.items).toHaveLength(15);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(15);

    const page2 = paginateAuditRows(rows, 15, 15);
    expect(page2.items).toHaveLength(5);
    expect(page2.hasMore).toBe(false);
  });

  it("formats admin status and temp-grant durations", () => {
    const now = Date.parse("2026-12-26T12:00:00Z");
    expect(formatAdminStatusLabel({ role: "moderator", isFrozen: false, expiresAt: null }, now)).toBe("Moderator");
    expect(formatAdminStatusLabel({ role: "admin", isFrozen: true, expiresAt: null }, now)).toBe("Frozen");
    expect(
      formatAdminStatusLabel(
        { role: "admin", isFrozen: false, expiresAt: "2026-12-25T00:00:00Z" },
        now
      )
    ).toBe("Expired");
    expect(formatAdminStatusLabel({ role: "admin", isFrozen: false, expiresAt: null }, now)).toBe("Active");

    expect(formatDurationLabel(1)).toBe("1 hour");
    expect(formatDurationLabel(24)).toBe("24 hours");
    expect(formatDurationLabel(168)).toBe("7 days");
    expect(formatDurationLabel(null)).toBe("—");
  });
});
