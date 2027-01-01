import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { clampLimit, LIST_LIMITS } from "@/modules/core/pagination";
import { fetchPublicDisplayNames } from "@/modules/profiles/profiles-service";
import { summarizeRatings } from "./places-utils";
import type {
  PlaceCategory,
  PlaceLocationType,
  PlacePhoto,
  PlaceRecord,
  PlaceReview,
} from "./types";

/**
 * Parameterized server-side reads for Step 9 Places & reviews.
 * Places photos stay readable to guests (confirmed by owner).
 */

export function getPlacesTimestampMs(): number {
  return Date.now();
}

export async function fetchPlacesList(
  options: { limit?: number } = {}
): Promise<PlaceRecord[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const limit = clampLimit(options.limit, LIST_LIMITS.placesDirectory);

  const { data: placesData, error } = await supabase
    .from("places_places")
    .select(
      "id, name, normalized_name, category, campus_id, location_type, spot, price_note, hours_note, phone_number, map_url, is_verified, added_by, last_confirmed_at, changed_flag_count, created_at"
    )
    .is("removed_at", null)
    .order("is_verified", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !placesData || placesData.length === 0) return [];

  const placeIds = placesData.map((p) => p.id);

  const [photosRes, reviewsRes] = await Promise.all([
    supabase
      .from("places_photos")
      .select("id, place_id, photo_url, caption")
      .in("place_id", placeIds)
      .is("removed_at", null),
    supabase
      .from("places_reviews")
      .select("place_id, rating")
      .in("place_id", placeIds)
      .is("removed_at", null),
  ]);

  const photosByPlace = new Map<string, PlacePhoto[]>();
  for (const ph of photosRes.data ?? []) {
    const arr = photosByPlace.get(ph.place_id) ?? [];
    arr.push({
      id: ph.id,
      placeId: ph.place_id,
      photoUrl: ph.photo_url,
      caption: ph.caption,
    });
    photosByPlace.set(ph.place_id, arr);
  }

  const ratingsByPlace = new Map<string, number[]>();
  for (const rv of reviewsRes.data ?? []) {
    const arr = ratingsByPlace.get(rv.place_id) ?? [];
    arr.push(Number(rv.rating));
    ratingsByPlace.set(rv.place_id, arr);
  }

  return placesData.map((row) => {
    const summary = summarizeRatings(ratingsByPlace.get(row.id) ?? []);
    return {
      id: row.id,
      name: row.name,
      normalizedName: row.normalized_name,
      category: row.category as PlaceCategory,
      campusId: row.campus_id,
      locationType: row.location_type as PlaceLocationType,
      spot: row.spot,
      priceNote: row.price_note,
      hoursNote: row.hours_note,
      phoneNumber: row.phone_number,
      mapUrl: row.map_url,
      isVerified: Boolean(row.is_verified),
      addedBy: row.added_by,
      lastConfirmedAt: row.last_confirmed_at,
      changedFlagCount: Number(row.changed_flag_count ?? 0),
      createdAt: row.created_at,
      photos: photosByPlace.get(row.id) ?? [],
      reviewCount: summary.reviewCount,
      averageRating: summary.averageRating,
    };
  });
}

export async function fetchPlaceDetail(placeId: string): Promise<{
  place: PlaceRecord | null;
  reviews: PlaceReview[];
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { place: null, reviews: [] };

  const { data: row, error } = await supabase
    .from("places_places")
    .select(
      "id, name, normalized_name, category, campus_id, location_type, spot, price_note, hours_note, phone_number, map_url, is_verified, added_by, last_confirmed_at, changed_flag_count, created_at"
    )
    .eq("id", placeId)
    .is("removed_at", null)
    .maybeSingle();

  if (error || !row) return { place: null, reviews: [] };

  const [photosRes, reviewsRes] = await Promise.all([
    supabase
      .from("places_photos")
      .select("id, place_id, photo_url, caption")
      .eq("place_id", placeId)
      .is("removed_at", null)
      .order("created_at", { ascending: true }),
    supabase
      .from("places_reviews")
      .select("id, place_id, author_id, rating, comment, created_at, updated_at")
      .eq("place_id", placeId)
      .is("removed_at", null)
      .order("updated_at", { ascending: false }),
  ]);

  const rawReviews = reviewsRes.data ?? [];
  const authorIds = Array.from(new Set(rawReviews.map((r) => r.author_id)));
  const profiles = await fetchPublicDisplayNames(authorIds);
  const nameMap = new Map(profiles.map((p) => [p.userId, p.displayName]));

  const reviews: PlaceReview[] = rawReviews.map((r) => ({
    id: r.id,
    placeId: r.place_id,
    authorId: r.author_id,
    authorName: nameMap.get(r.author_id) ?? "Student",
    rating: Number(r.rating),
    comment: r.comment,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const summary = summarizeRatings(reviews.map((r) => r.rating));

  const place: PlaceRecord = {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
    category: row.category as PlaceCategory,
    campusId: row.campus_id,
    locationType: row.location_type as PlaceLocationType,
    spot: row.spot,
    priceNote: row.price_note,
    hoursNote: row.hours_note,
    phoneNumber: row.phone_number,
    mapUrl: row.map_url,
    isVerified: Boolean(row.is_verified),
    addedBy: row.added_by,
    lastConfirmedAt: row.last_confirmed_at,
    changedFlagCount: Number(row.changed_flag_count ?? 0),
    createdAt: row.created_at,
    photos: (photosRes.data ?? []).map((ph) => ({
      id: ph.id,
      placeId: ph.place_id,
      photoUrl: ph.photo_url,
      caption: ph.caption,
    })),
    reviewCount: summary.reviewCount,
    averageRating: summary.averageRating,
  };

  return { place, reviews };
}

/**
 * Fetches lightweight place summaries by ID. Used by /me/saved.
 */
export async function fetchPlacesByIds(
  placeIds: string[]
): Promise<{ id: string; name: string; category: PlaceCategory; campusId: string }[]> {
  if (placeIds.length === 0) return [];
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("places_places")
    .select("id, name, category, campus_id")
    .in("id", placeIds)
    .is("removed_at", null);

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category as PlaceCategory,
    campusId: row.campus_id,
  }));
}
