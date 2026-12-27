import { describe, expect, it } from "vitest";
import {
  buildFollowLookupSets,
  countUnreadNotifications,
  formatFollowTargetTypeLabel,
  hasAnyFeedFollows,
  isSafeRelativeLinkPath,
  isValidFollowTargetType,
  matchesForYouPost,
} from "./follow-utils";
import type { FollowRecord, NotificationRecord } from "./types";

describe("Step 11 follow & notifications utils", () => {
  it("allows only the 5 approved target types and blocks following students", () => {
    expect(isValidFollowTargetType("department")).toBe(true);
    expect(isValidFollowTargetType("level")).toBe(true);
    expect(isValidFollowTargetType("campus")).toBe(true);
    expect(isValidFollowTargetType("place")).toBe(true);
    expect(isValidFollowTargetType("post")).toBe(true);
    expect(isValidFollowTargetType("student")).toBe(false);
    expect(isValidFollowTargetType("user")).toBe(false);
  });

  it("builds lookup sets and matches For you feed posts", () => {
    const follows: FollowRecord[] = [
      { id: "1", targetType: "campus", targetId: "permsite", label: "Permsite", createdAt: "" },
      { id: "2", targetType: "level", targetId: "200", label: "200L", createdAt: "" },
      { id: "3", targetType: "department", targetId: "dept-csc", label: "Computer Science", createdAt: "" },
      { id: "4", targetType: "post", targetId: "post-99", label: "Exam memo", createdAt: "" },
    ];
    const sets = buildFollowLookupSets(follows);
    expect(hasAnyFeedFollows(sets)).toBe(true);

    // Matches campus
    expect(
      matchesForYouPost(
        { id: "p1", isAllCampuses: false, audienceCampuses: ["permsite"], narrowDepartmentId: null, narrowLevels: [] },
        sets
      )
    ).toBe(true);

    // Matches level even on another campus
    expect(
      matchesForYouPost(
        { id: "p2", isAllCampuses: false, audienceCampuses: ["cas"], narrowDepartmentId: null, narrowLevels: [200] },
        sets
      )
    ).toBe(true);

    // Matches directly followed post
    expect(
      matchesForYouPost(
        { id: "post-99", isAllCampuses: false, audienceCampuses: ["ishieke"], narrowDepartmentId: null, narrowLevels: [] },
        sets
      )
    ).toBe(true);

    // Does not match unrelated post
    expect(
      matchesForYouPost(
        { id: "p3", isAllCampuses: false, audienceCampuses: ["cas"], narrowDepartmentId: "dept-law", narrowLevels: [500] },
        sets
      )
    ).toBe(false);
  });

  it("counts unread notifications and sanitizes relative link paths", () => {
    const items: NotificationRecord[] = [
      { id: "n1", kind: "info", title: "A", body: "b", linkPath: "/", isRead: false, createdAt: "" },
      { id: "n2", kind: "info", title: "C", body: "d", linkPath: null, isRead: true, createdAt: "" },
    ];
    expect(countUnreadNotifications(items)).toBe(1);

    expect(isSafeRelativeLinkPath("/posts/123")).toBe("/posts/123");
    expect(isSafeRelativeLinkPath("https://evil.example")).toBeNull();
    expect(isSafeRelativeLinkPath("//evil.example")).toBeNull();
    expect(formatFollowTargetTypeLabel("department")).toBe("Department");
  });
});
