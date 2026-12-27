import { describe, expect, it } from "vitest";
import {
  applyOptimisticPlusone,
  filterComplaints,
  getComplaintAuthorLabel,
  getComplaintStatusLabel,
  sortComplaintsBySupport,
  validateCreateComplaintInput,
} from "./complaints-utils";
import type { ComplaintRecord } from "./types";

function makeComplaint(overrides: Partial<ComplaintRecord> = {}): ComplaintRecord {
  return {
    id: "c1",
    publicAuthorId: "u1",
    authorLabel: "Ada",
    category: "Facilities",
    campusId: "permsite",
    body: "Fans in Hall B are not working.",
    isAnonymous: false,
    status: "open",
    escalatedToModerator: false,
    plusoneCount: 3,
    hasMyPlusone: false,
    createdAt: "2026-12-26T10:00:00Z",
    updatedAt: "2026-12-26T10:00:00Z",
    ...overrides,
  };
}

describe("Step 10 complaints utils", () => {
  it("masks anonymous authors to 'Anonymous'", () => {
    expect(getComplaintAuthorLabel(true, "Ada")).toBe("Anonymous");
    expect(getComplaintAuthorLabel(false, "Ada")).toBe("Ada");
    expect(getComplaintAuthorLabel(false, null)).toBe("Student");
  });

  it("sorts by +1 count descending, then newest first", () => {
    const sorted = sortComplaintsBySupport([
      makeComplaint({ id: "low", plusoneCount: 2, createdAt: "2026-12-27T00:00:00Z" }),
      makeComplaint({ id: "high-old", plusoneCount: 10, createdAt: "2026-12-25T00:00:00Z" }),
      makeComplaint({ id: "high-new", plusoneCount: 10, createdAt: "2026-12-26T00:00:00Z" }),
    ]);
    expect(sorted.map((c) => c.id)).toEqual(["high-new", "high-old", "low"]);
  });

  it("filters by campus and category while keeping +1 sort order", () => {
    const items = [
      makeComplaint({ id: "c1", campusId: "permsite", category: "Hostel", plusoneCount: 5 }),
      makeComplaint({ id: "c2", campusId: "ishieke", category: "Hostel", plusoneCount: 20 }),
      makeComplaint({ id: "c3", campusId: "permsite", category: "Facilities", plusoneCount: 8 }),
    ];
    expect(filterComplaints(items, { campusId: "permsite" }).map((c) => c.id)).toEqual([
      "c3",
      "c1",
    ]);
    expect(
      filterComplaints(items, { campusId: "permsite", category: "Hostel" }).map((c) => c.id)
    ).toEqual(["c1"]);
  });

  it("toggles optimistic +1 count cleanly without dropping below zero", () => {
    const added = applyOptimisticPlusone(makeComplaint({ plusoneCount: 0, hasMyPlusone: false }));
    expect(added.hasMyPlusone).toBe(true);
    expect(added.plusoneCount).toBe(1);

    const removed = applyOptimisticPlusone(added);
    expect(removed.hasMyPlusone).toBe(false);
    expect(removed.plusoneCount).toBe(0);
  });

  it("formats status labels and validates new complaint input", () => {
    expect(getComplaintStatusLabel("open")).toBe("Open");
    expect(getComplaintStatusLabel("looking_at")).toBe("Being looked at");
    expect(getComplaintStatusLabel("resolved")).toBe("Resolved");

    expect(
      validateCreateComplaintInput({ category: "Hostel", campusId: "permsite", body: "Hi" }).ok
    ).toBe(false);
    expect(
      validateCreateComplaintInput({ category: "Invalid", campusId: "permsite", body: "Valid text" }).ok
    ).toBe(false);
    expect(
      validateCreateComplaintInput({
        category: "Hostel",
        campusId: "permsite",
        body: "No water in Block C since Tuesday.",
      }).ok
    ).toBe(true);
  });
});
