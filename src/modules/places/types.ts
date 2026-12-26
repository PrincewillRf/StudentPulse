export const PLACE_CATEGORIES = [
  "Hostels",
  "Food",
  "Print",
  "Laundry",
  "Health",
  "Hangouts",
] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];
export type PlaceLocationType = "inside" | "around";
export type PlaceCheckKind = "accurate" | "changed";

export const MIN_REVIEWS_FOR_AVERAGE = 3;
export const OUTDATED_AFTER_DAYS = 60;

export interface PlacePhoto {
  id: string;
  placeId: string;
  photoUrl: string;
  caption: string | null;
}

export interface PlaceReview {
  id: string;
  placeId: string;
  authorId: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaceRecord {
  id: string;
  name: string;
  normalizedName: string;
  category: PlaceCategory;
  campusId: string;
  locationType: PlaceLocationType;
  spot: string;
  priceNote: string | null;
  hoursNote: string | null;
  phoneNumber: string | null;
  mapUrl: string | null;
  isVerified: boolean;
  addedBy: string | null;
  lastConfirmedAt: string | null;
  changedFlagCount: number;
  createdAt: string;
  photos: PlacePhoto[];
  reviewCount: number;
  averageRating: number | null;
}
