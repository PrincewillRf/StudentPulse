import { describe, expect, it } from "vitest";
import {
  filterPlaces,
  findDuplicatePlaces,
  getPlaceConfirmationLabel,
  isSafeTelNumber,
  isValidHttpsUrl,
  isValidHttpUrl,
  normalizePlaceName,
  summarizeRatings,
  validateCreatePlaceInput,
} from "./places-utils";
import type { PlaceRecord } from "./types";

function makePlace(overrides: Partial<PlaceRecord> = {}): PlaceRecord {
  return {
    id: "p1",
    name: "Blessed Print Centre",
    normalizedName: "blessed print centre",
    category: "Print",
    campusId: "permsite",
    locationType: "around",
    spot: "Main gate",
    priceNote: "₦50/page",
    hoursNote: null,
    phoneNumber: null,
    mapUrl: null,
    isVerified: false,
    addedBy: "u1",
    lastConfirmedAt: null,
    changedFlagCount: 0,
    createdAt: "2026-12-01T00:00:00Z",
    photos: [],
    reviewCount: 0,
    averageRating: null,
    ...overrides,
  };
}

describe("Step 9 places utils", () => {
  it("normalizes names and finds duplicate candidates on the same campus", () => {
    expect(normalizePlaceName("  Blessed-Hands Print!  ")).toBe("blessed hands print");
    const list = [
      makePlace({ id: "p1", name: "Blessed Print Centre", normalizedName: "blessed print centre", campusId: "permsite" }),
      makePlace({ id: "p2", name: "Blessed Hostel", normalizedName: "blessed hostel", campusId: "cas" }),
    ];
    const matches = findDuplicatePlaces("blessed print", "permsite", list);
    expect(matches.map((m) => m.id)).toEqual(["p1"]);
  });

  it("shows outdated status after 60 days without confirmation", () => {
    const now = Date.parse("2026-12-27T00:00:00Z");
    expect(getPlaceConfirmationLabel({ isVerified: false, lastConfirmedAt: null }, now)).toEqual({
      label: "STUDENT-ADDED",
      isOutdated: false,
    });
    expect(
      getPlaceConfirmationLabel(
        { isVerified: true, lastConfirmedAt: "2026-12-13T00:00:00Z" },
        now
      )
    ).toEqual({
      label: "confirmed 2 weeks ago",
      isOutdated: false,
    });
    expect(
      getPlaceConfirmationLabel(
        { isVerified: true, lastConfirmedAt: "2026-10-01T00:00:00Z" },
        now
      )
    ).toEqual({
      label: "may be outdated",
      isOutdated: true,
    });
  });

  it("only displays average rating with 3 or more reviews", () => {
    expect(summarizeRatings([])).toEqual({
      reviewCount: 0,
      averageRating: null,
      label: "No reviews yet",
    });
    expect(summarizeRatings([5, 4])).toEqual({
      reviewCount: 2,
      averageRating: null,
      label: "few reviews (2)",
    });
    expect(summarizeRatings([5, 4, 4])).toEqual({
      reviewCount: 3,
      averageRating: 4.3,
      label: "4.3 ★ (3)",
    });
  });

  it("filters by campus, inside/around toggle, category, and search query", () => {
    const list = [
      makePlace({ id: "p1", campusId: "permsite", locationType: "around", category: "Print", spot: "Main gate" }),
      makePlace({ id: "p2", campusId: "ishieke", locationType: "inside", category: "Food", name: "Mama Put", normalizedName: "mama put", spot: "Hall A" }),
    ];
    expect(filterPlaces(list, { campusId: "ishieke", locationType: "inside", category: "Food" }).map((p) => p.id)).toEqual(["p2"]);
    expect(filterPlaces(list, { query: "hall a" }).map((p) => p.id)).toEqual(["p2"]);
  });

  it("validates URLs, phone numbers, and add-place form input", () => {
    expect(isValidHttpUrl("https://maps.google.com/?q=ebsu")).toBe(true);
    expect(isValidHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpsUrl("https://example.com/photo.jpg")).toBe(true);
    expect(isValidHttpsUrl("http://example.com/photo.jpg")).toBe(false);
    expect(isSafeTelNumber("+234 803 123 4567")).toBe(true);
    expect(isSafeTelNumber("tel:evil")).toBe(false);

    expect(
      validateCreatePlaceInput({
        name: "Test Food",
        category: "Food",
        campusId: "permsite",
        locationType: "inside",
        spot: "Near library",
        photoUrls: ["http://insecure.example/a.jpg"],
      }).ok
    ).toBe(false);

    expect(
      validateCreatePlaceInput({
        name: "Test Food",
        category: "Food",
        campusId: "permsite",
        locationType: "inside",
        spot: "Near library",
        mapUrl: "https://maps.example/pin",
        photoUrls: ["https://cdn.example/a.jpg"],
      }).ok
    ).toBe(true);
  });
});
