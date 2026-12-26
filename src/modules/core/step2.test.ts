import { describe, expect, it } from "vitest";
import {
  canModeratorPurge,
  canRequestTempPrivilege,
  canViewSoftDeleted,
  hasAdminScope,
  isAdminOrModerator,
  isAdminScopeActive,
  isForbiddenTempPrivilege,
  shouldUpdateLastActive,
} from "./access";
import type { AdminScopeRecord, SoftDeleteMeta } from "./types";

const BASE_NOW = new Date("2026-12-26T12:00:00Z");

const ACTIVE_SCOPE: AdminScopeRecord = {
  userId: "admin-1",
  campuses: ["permsite", "ishieke"],
  modules: ["feed", "comments"],
  expiresAt: "2027-01-10T00:00:00Z",
  isFrozen: false,
  frozenAt: null,
  dailyRequestLimit: 3,
  weeklyRequestLimit: 20,
};

describe("Step 2 role & admin scope checks", () => {
  it("recognizes admin and moderator roles only", () => {
    expect(isAdminOrModerator("moderator")).toBe(true);
    expect(isAdminOrModerator("admin")).toBe(true);
    expect(isAdminOrModerator("student")).toBe(false);
    expect(isAdminOrModerator(null)).toBe(false);
  });

  it("enforces campus, module, expiry, and freeze state for admins", () => {
    expect(isAdminScopeActive(ACTIVE_SCOPE, BASE_NOW)).toBe(true);
    expect(
      hasAdminScope("admin", ACTIVE_SCOPE, { campusId: "permsite", moduleId: "feed" }, BASE_NOW)
    ).toBe(true);
    // Out-of-scope campus or module denied
    expect(
      hasAdminScope("admin", ACTIVE_SCOPE, { campusId: "cas", moduleId: "feed" }, BASE_NOW)
    ).toBe(false);
    expect(
      hasAdminScope("admin", ACTIVE_SCOPE, { campusId: "permsite", moduleId: "places" }, BASE_NOW)
    ).toBe(false);
    // Frozen admin denied everywhere
    const frozen = { ...ACTIVE_SCOPE, isFrozen: true };
    expect(
      hasAdminScope("admin", frozen, { campusId: "permsite", moduleId: "feed" }, BASE_NOW)
    ).toBe(false);
    // Expired admin denied
    const expired = { ...ACTIVE_SCOPE, expiresAt: "2026-12-25T00:00:00Z" };
    expect(isAdminScopeActive(expired, BASE_NOW)).toBe(false);
    // Moderators bypass campus/module scope limits
    expect(
      hasAdminScope("moderator", null, { campusId: "cas", moduleId: "moderator" }, BASE_NOW)
    ).toBe(true);
  });
});

describe("Step 2 temporary privilege rules", () => {
  it("blocks forbidden admin-management and permanent-role privileges", () => {
    expect(isForbiddenTempPrivilege("manage_admins")).toBe(true);
    expect(isForbiddenTempPrivilege("grant_permanent_role")).toBe(true);
    expect(isForbiddenTempPrivilege("freeze_admin")).toBe(true);
    expect(isForbiddenTempPrivilege("rollback_actions")).toBe(true);
    expect(isForbiddenTempPrivilege("purge_deleted")).toBe(true);
    expect(isForbiddenTempPrivilege("send_password_reset_link")).toBe(false);
  });

  it("enforces 3/day and 20/week request caps (including denied requests)", () => {
    expect(canRequestTempPrivilege({ last24h: 2, last7d: 5 }).allowed).toBe(true);
    expect(canRequestTempPrivilege({ last24h: 3, last7d: 5 }).allowed).toBe(false);
    expect(canRequestTempPrivilege({ last24h: 0, last7d: 20 }).allowed).toBe(false);
    // Raised custom limit by moderator works
    expect(
      canRequestTempPrivilege({ last24h: 3, last7d: 20 }, { daily: 5, weekly: 30 }).allowed
    ).toBe(true);
  });
});

describe("Step 2 last_active_at rule", () => {
  it("updates last_active_at at most once per 24 hours", () => {
    expect(shouldUpdateLastActive(null, BASE_NOW)).toBe(true);
    expect(shouldUpdateLastActive("2026-12-26T01:00:00Z", BASE_NOW)).toBe(false);
    expect(shouldUpdateLastActive("2026-12-25T11:59:59Z", BASE_NOW)).toBe(true);
  });
});

describe("Step 2 soft-delete retention rules (14d admin / 21d mod / 30d purge)", () => {
  it("keeps author-deleted posts visible to admins for 14 days and moderators for 21 days", () => {
    const day10: SoftDeleteMeta = {
      removedAt: "2026-12-16T12:00:00Z",
      removedBy: "author-1",
      removedReason: "author deleted",
      removalSource: "author_delete",
    };
    const day16: SoftDeleteMeta = {
      ...day10,
      removedAt: "2026-12-10T12:00:00Z",
    };
    const day25: SoftDeleteMeta = {
      ...day10,
      removedAt: "2026-12-01T12:00:00Z",
    };

    expect(canViewSoftDeleted(day10, "student", BASE_NOW)).toBe(false);
    expect(canViewSoftDeleted(day10, "admin", BASE_NOW)).toBe(true);
    expect(canViewSoftDeleted(day16, "admin", BASE_NOW)).toBe(false);
    expect(canViewSoftDeleted(day16, "moderator", BASE_NOW)).toBe(true);
    expect(canViewSoftDeleted(day25, "moderator", BASE_NOW)).toBe(false);
  });

  it("allows moderator purge only after waiting period (30d hidden, 21d author-deleted)", () => {
    const hiddenDay20: SoftDeleteMeta = {
      removedAt: "2026-12-06T12:00:00Z",
      removedBy: "admin-1",
      removedReason: "Spam",
      removalSource: "admin_hide",
    };
    const hiddenDay31: SoftDeleteMeta = {
      ...hiddenDay20,
      removedAt: "2026-11-25T12:00:00Z",
    };
    const authorDelDay21: SoftDeleteMeta = {
      removedAt: "2026-12-05T12:00:00Z",
      removedBy: "author-1",
      removedReason: "author deleted",
      removalSource: "author_delete",
    };

    expect(canModeratorPurge(hiddenDay20, "moderator", BASE_NOW)).toBe(false);
    expect(canModeratorPurge(hiddenDay31, "admin", BASE_NOW)).toBe(false);
    expect(canModeratorPurge(hiddenDay31, "moderator", BASE_NOW)).toBe(true);
    expect(canModeratorPurge(authorDelDay21, "moderator", BASE_NOW)).toBe(true);
  });
});
