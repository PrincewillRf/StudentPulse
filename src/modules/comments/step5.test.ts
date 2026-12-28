import { describe, expect, it } from "vitest";
import { mapReportSubmissionError, validateReportInput } from "@/modules/reports/validation";
import {
  buildCommentTree,
  countDescendants,
  countHiddenByPoster,
  validateCommentBody,
} from "./tree-utils";
import type { CommentRecord } from "./types";

const SAMPLE: CommentRecord[] = [
  {
    id: "c1",
    postId: "p1",
    parentId: null,
    authorId: "u1",
    authorName: "Ada",
    body: "Top level",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: "2026-12-26T10:00:00Z",
  },
  {
    id: "c2",
    postId: "p1",
    parentId: "c1",
    authorId: "u2",
    authorName: "Chidi",
    body: "Reply level 1",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: "2026-12-26T10:05:00Z",
  },
  {
    id: "c3",
    postId: "p1",
    parentId: "c2",
    authorId: "u3",
    authorName: "Ngozi",
    body: "Reply level 2 (Continue thread)",
    hiddenByPoster: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: "2026-12-26T10:10:00Z",
  },
  {
    id: "c4",
    postId: "p1",
    parentId: null,
    authorId: "u4",
    authorName: "Hidden demo",
    body: "Hidden by poster",
    hiddenByPoster: true,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    createdAt: "2026-12-26T10:15:00Z",
  },
  {
    id: "c5",
    postId: "p1",
    parentId: null,
    authorId: "u5",
    authorName: "Reported demo",
    body: "Hidden by 3 reports",
    hiddenByPoster: false,
    reportCount: 3,
    isHiddenByReports: true,
    removedAt: null,
    createdAt: "2026-12-26T10:20:00Z",
  },
];

describe("comments tree, hide count, and validation", () => {
  it("builds nested reply tree and excludes report-hidden items", () => {
    const tree = buildCommentTree(SAMPLE);
    expect(tree.map((n) => n.id)).toEqual(["c1", "c4"]);
    expect(tree[0].replies.map((r) => r.id)).toEqual(["c2"]);
    expect(tree[0].replies[0].replies.map((r) => r.id)).toEqual(["c3"]);
    expect(countDescendants(tree[0])).toBe(2);
  });

  it("counts active poster-hidden comments accurately for 'show hidden (n)'", () => {
    expect(countHiddenByPoster(SAMPLE)).toBe(1);
  });

  it("validates comment body length (1..500)", () => {
    expect(validateCommentBody("   ").ok).toBe(false);
    expect(validateCommentBody("a".repeat(501)).ok).toBe(false);
    expect(validateCommentBody("Helpful update!").ok).toBe(true);
  });
});

describe("reports validation and safe RPC error mapping", () => {
  it("maps known RPC errors safely without leaking SQL internals", () => {
    expect(
      mapReportSubmissionError({
        code: "42501",
        message: "You cannot report a place you added.",
      })
    ).toBe("You cannot report a place you added.");

    expect(
      mapReportSubmissionError({
        code: "P0001",
        message: "The reports module is currently switched off.",
      })
    ).toBe("Reporting is currently turned off by a moderator.");

    expect(
      mapReportSubmissionError({
        code: "42P01",
        message: 'relation "public.reports_reports" does not exist',
      })
    ).toBe("Could not submit your report right now. Please try again.");
  });

  it("validates report reason and target type", () => {
    expect(
      validateReportInput({
        targetType: "comment",
        targetId: "c1",
        reason: "Spam",
      }).ok
    ).toBe(true);

    expect(
      validateReportInput({
        targetType: "comment",
        targetId: "   ",
        reason: "Spam",
      }).ok
    ).toBe(false);
  });
});
