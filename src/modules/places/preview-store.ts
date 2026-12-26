import type { PlaceRecord, PlaceReview } from "./types";

/**
 * Sample Places data used ONLY when .env.local (Supabase) is not connected.
 */
export const SEED_PREVIEW_PLACES: PlaceRecord[] = [
  {
    id: "preview-place-1",
    name: "Blessed hands Print & Bind",
    normalizedName: "blessed hands print bind",
    category: "Print",
    campusId: "permsite",
    locationType: "around",
    spot: "Beside main gate plaza",
    priceNote: "₦50/page",
    hoursNote: "Mon–Sat, 8am–6pm",
    phoneNumber: null,
    mapUrl: null,
    isVerified: false,
    addedBy: "preview-user-2",
    lastConfirmedAt: "2026-12-12T10:00:00Z",
    changedFlagCount: 0,
    createdAt: "2026-11-20T10:00:00Z",
    photos: [],
    reviewCount: 3,
    averageRating: 4.3,
  },
  {
    id: "preview-place-2",
    name: "Campus Cafeteria Hub",
    normalizedName: "campus cafeteria hub",
    category: "Food",
    campusId: "ishieke",
    locationType: "inside",
    spot: "Near Faculty of Education block",
    priceNote: "₦800–₦1,500",
    hoursNote: "Daily, 7:30am–7pm",
    phoneNumber: null,
    mapUrl: null,
    isVerified: true,
    addedBy: "preview-user-3",
    lastConfirmedAt: "2026-09-10T10:00:00Z",
    changedFlagCount: 1,
    createdAt: "2026-08-15T10:00:00Z",
    photos: [],
    reviewCount: 2,
    averageRating: null,
  },
];

export const SEED_PREVIEW_REVIEWS: PlaceReview[] = [
  {
    id: "preview-rev-1",
    placeId: "preview-place-1",
    authorId: "preview-user-3",
    authorName: "Ada",
    rating: 5,
    comment: "Fast printing before morning lectures.",
    createdAt: "2026-12-10T09:00:00Z",
    updatedAt: "2026-12-10T09:00:00Z",
  },
];
