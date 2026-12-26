import {
  MIN_REVIEWS_FOR_AVERAGE,
  OUTDATED_AFTER_DAYS,
  PLACE_CATEGORIES,
  type PlaceCategory,
  type PlaceLocationType,
  type PlaceRecord,
} from "./types";

/**
 * Pure helper utilities for Step 9 Places & reviews.
 */

export function normalizePlaceName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findDuplicatePlaces(
  query: string,
  campusId: string,
  places: readonly Pick<PlaceRecord, "id" | "name" | "normalizedName" | "campusId" | "category" | "spot">[]
) {
  const norm = normalizePlaceName(query);
  if (norm.length < 2) return [];
  const tokens = norm.split(" ").filter((t) => t.length >= 2);

  return places
    .filter((p) => {
      if (campusId && p.campusId !== campusId) return false;
      if (p.normalizedName.includes(norm) || norm.includes(p.normalizedName)) return true;
      return tokens.some((t) => p.normalizedName.includes(t));
    })
    .slice(0, 5);
}

export function isValidHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /^https?:\/\/[^\s/]+/i.test(trimmed);
}

export function isValidHttpsUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /^https:\/\/[^\s/]+/i.test(trimmed);
}

export function isSafeTelNumber(phone: string): boolean {
  return /^[+\d][\d\s()-]{5,24}$/.test(phone.trim());
}

export function getPlaceConfirmationLabel(
  place: Pick<PlaceRecord, "isVerified" | "lastConfirmedAt">,
  nowMs: number
): { label: string; isOutdated: boolean } {
  if (!place.lastConfirmedAt) {
    return {
      label: place.isVerified ? "Verified" : "STUDENT-ADDED",
      isOutdated: false,
    };
  }
  const confirmedMs = Date.parse(place.lastConfirmedAt);
  if (!Number.isFinite(confirmedMs)) {
    return { label: "STUDENT-ADDED", isOutdated: false };
  }
  const daysAgo = Math.floor((nowMs - confirmedMs) / (24 * 60 * 60 * 1000));
  if (daysAgo >= OUTDATED_AFTER_DAYS) {
    return { label: "may be outdated", isOutdated: true };
  }
  if (daysAgo <= 0) return { label: "confirmed today", isOutdated: false };
  if (daysAgo < 7) return { label: `confirmed ${daysAgo}d ago`, isOutdated: false };
  const weeks = Math.floor(daysAgo / 7);
  return { label: `confirmed ${weeks} ${weeks === 1 ? "week" : "weeks"} ago`, isOutdated: false };
}

export function summarizeRatings(ratings: number[]): {
  reviewCount: number;
  averageRating: number | null;
  label: string;
} {
  const valid = ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  const count = valid.length;
  if (count === 0) {
    return { reviewCount: 0, averageRating: null, label: "No reviews yet" };
  }
  if (count < MIN_REVIEWS_FOR_AVERAGE) {
    return { reviewCount: count, averageRating: null, label: `few reviews (${count})` };
  }
  const avg = Math.round((valid.reduce((sum, n) => sum + n, 0) / count) * 10) / 10;
  return { reviewCount: count, averageRating: avg, label: `${avg.toFixed(1)} ★ (${count})` };
}

export function filterPlaces(
  places: PlaceRecord[],
  filters: {
    campusId?: string;
    locationType?: PlaceLocationType | "all";
    category?: PlaceCategory | "all";
    query?: string;
  }
): PlaceRecord[] {
  const q = normalizePlaceName(filters.query ?? "");
  return places.filter((p) => {
    if (filters.campusId && filters.campusId !== "all" && p.campusId !== filters.campusId) {
      return false;
    }
    if (filters.locationType && filters.locationType !== "all" && p.locationType !== filters.locationType) {
      return false;
    }
    if (filters.category && filters.category !== "all" && p.category !== filters.category) {
      return false;
    }
    if (q) {
      const hay = `${p.normalizedName} ${normalizePlaceName(p.spot)} ${p.category.toLowerCase()}`;
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function validateCreatePlaceInput(input: {
  name: string;
  category: string;
  campusId: string;
  locationType: string;
  spot: string;
  mapUrl?: string;
  photoUrls?: string[];
}): { ok: true } | { ok: false; message: string } {
  if (normalizePlaceName(input.name).length < 2) {
    return { ok: false, message: "Enter a place name (at least 2 letters or numbers)." };
  }
  if (!PLACE_CATEGORIES.includes(input.category as PlaceCategory)) {
    return { ok: false, message: "Pick a valid category." };
  }
  if (!input.campusId.trim()) {
    return { ok: false, message: "Pick a campus." };
  }
  if (input.locationType !== "inside" && input.locationType !== "around") {
    return { ok: false, message: "Choose Inside campus or Around campus." };
  }
  if (input.spot.trim().length < 2) {
    return { ok: false, message: "Describe the spot (e.g. near the main gate)." };
  }
  if (input.mapUrl && input.mapUrl.trim() && !isValidHttpUrl(input.mapUrl)) {
    return { ok: false, message: "Map link must start with https:// or http://." };
  }
  const badPhoto = (input.photoUrls ?? []).find((u) => u.trim() && !isValidHttpsUrl(u));
  if (badPhoto) {
    return { ok: false, message: "Photo links must start with https://." };
  }
  return { ok: true };
}
