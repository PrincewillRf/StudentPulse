import { describe, expect, it } from "vitest";
import {
  computeTodayCounts,
  filterFeedPosts,
  formatNarrowedLine,
  formatPostAge,
  formatVisibilitySummary,
  shuffleRecentPosts,
} from "./feed-utils";
import { validateCreatePostInput } from "./validation";
import type { FeedPost } from "./types";

const NOW = new Date("2026-12-26T12:00:00Z");

const SAMPLE_POSTS: FeedPost[] = [
  {
    id: "p1",
    authorId: "u1",
    authorName: "Ada",
    type: "notice",
    body: "CSC exam timetable posted on the board.",
    whereCampusId: "permsite",
    whereSpot: null,
    eventDate: null,
    eventTime: null,
    eventEndDate: null,
    eventVenue: null,
    lostKind: null,
    lostDate: null,
    lostContact: null,
    isAllCampuses: false,
    audienceCampuses: ["permsite"],
    narrowFacultyId: "fac-sci",
    narrowFacultyName: "Faculty of Science",
    narrowDepartmentId: "dept-csc",
    narrowDepartmentName: "Computer Science",
    narrowLevels: [200],
    hasPhoto: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: "2026-12-26T10:00:00Z",
    updatedAt: "2026-12-26T10:00:00Z",
  },
  {
    id: "p2",
    authorId: "u2",
    authorName: "Emeka",
    type: "event",
    body: "Open meetup hosted at Ishieke for all campuses.",
    whereCampusId: "ishieke",
    whereSpot: "Hall B",
    eventDate: "2026-12-29",
    eventTime: "2:00 PM",
    eventEndDate: null,
    eventVenue: "Hall B",
    lostKind: null,
    lostDate: null,
    lostContact: null,
    isAllCampuses: true,
    audienceCampuses: [],
    narrowFacultyId: null,
    narrowFacultyName: null,
    narrowDepartmentId: null,
    narrowDepartmentName: null,
    narrowLevels: [],
    hasPhoto: false,
    reportCount: 0,
    isHiddenByReports: false,
    removedAt: null,
    removalSource: null,
    createdAt: "2026-12-26T08:00:00Z",
    updatedAt: "2026-12-26T08:00:00Z",
  },
  {
    id: "p3",
    authorId: "u3",
    authorName: "Chidi",
    type: "deal",
    body: "Hidden post should not appear.",
    whereCampusId: "cas",
    whereSpot: null,
    eventDate: null,
    eventTime: null,
    eventEndDate: null,
    eventVenue: null,
    lostKind: null,
    lostDate: null,
    lostContact: null,
    isAllCampuses: false,
    audienceCampuses: ["cas"],
    narrowFacultyId: null,
    narrowFacultyName: null,
    narrowDepartmentId: null,
    narrowDepartmentName: null,
    narrowLevels: [],
    hasPhoto: false,
    reportCount: 3,
    isHiddenByReports: true,
    removedAt: null,
    removalSource: null,
    createdAt: "2026-12-26T11:00:00Z",
    updatedAt: "2026-12-26T11:00:00Z",
  },
];

describe("feed validation", () => {
  it("enforces 500-char body cap, Event date required, Lost kind required, and audience", () => {
    expect(
      validateCreatePostInput({
        type: "notice",
        body: "a".repeat(501),
        isAllCampuses: true,
        audienceCampuses: [],
      }).ok
    ).toBe(false);

    const missingEventDate = validateCreatePostInput({
      type: "event",
      body: "Department dinner",
      isAllCampuses: true,
      audienceCampuses: [],
    });
    expect(missingEventDate.ok).toBe(false);

    const badEventRange = validateCreatePostInput({
      type: "event",
      body: "Orientation week",
      eventDate: "2026-12-28",
      eventEndDate: "2026-12-27",
      isAllCampuses: true,
      audienceCampuses: [],
    });
    expect(badEventRange.ok).toBe(false);

    const missingAudience = validateCreatePostInput({
      type: "other",
      body: "Hello campus",
      isAllCampuses: false,
      audienceCampuses: [],
    });
    expect(missingAudience.ok).toBe(false);

    const valid = validateCreatePostInput({
      type: "event",
      body: "Tech meetup at Ishieke open to all campuses",
      whereCampusId: "ishieke",
      eventDate: "2026-12-30",
      isAllCampuses: true,
      audienceCampuses: [],
      narrowLevels: [200, 100, 200, 999],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.narrowLevels).toEqual([100, 200]);
      expect(valid.data.whereCampusId).toBe("ishieke");
    }
  });
});

describe("feed formatting, filtering, and shuffling", () => {
  it("formats post age and narrowed audience lines cleanly", () => {
    expect(formatPostAge("2026-12-26T11:55:00Z", NOW)).toBe("5m ago");
    expect(formatPostAge("2026-12-24T12:00:00Z", NOW)).toBe("2d ago");
    expect(formatNarrowedLine(SAMPLE_POSTS[0])).toBe("Computer Science · 200L");
    expect(formatNarrowedLine(SAMPLE_POSTS[1])).toBeNull();
    expect(
      formatVisibilitySummary({
        isAllCampuses: false,
        audienceCampuses: ["permsite"],
        narrowDepartmentName: "Computer Science",
        narrowLevels: [200],
      })
    ).toBe("Permsite (Computer Science · 200L)");
  });

  it("filters by campus tab (respecting All campuses audience) and hides reported posts", () => {
    const all = filterFeedPosts(SAMPLE_POSTS, {
      tab: "all",
      homeCampusId: "permsite",
      facultyId: null,
      departmentId: null,
      searchQuery: "",
    });
    expect(all.map((p) => p.id)).toEqual(["p1", "p2"]);

    // Event at Ishieke with isAllCampuses = true shows up on CAS tab too!
    const cas = filterFeedPosts(SAMPLE_POSTS, {
      tab: "cas",
      homeCampusId: null,
      facultyId: null,
      departmentId: null,
      searchQuery: "",
    });
    expect(cas.map((p) => p.id)).toEqual(["p2"]);

    const narrowed = filterFeedPosts(SAMPLE_POSTS, {
      tab: "my-campus",
      homeCampusId: "permsite",
      facultyId: null,
      departmentId: "dept-csc",
      searchQuery: "",
    });
    expect(narrowed.map((p) => p.id)).toEqual(["p1"]);
  });

  it("computes Today counts and shuffles recent posts deterministically", () => {
    expect(computeTodayCounts(SAMPLE_POSTS, NOW)).toEqual({
      notices: 1,
      events: 1,
    });
    const shuffled = shuffleRecentPosts(SAMPLE_POSTS.slice(0, 2), 42, NOW);
    expect(shuffled).toHaveLength(2);
    expect(shuffleRecentPosts(SAMPLE_POSTS.slice(0, 2), 42, NOW)).toEqual(
      shuffled
    );
  });
});
