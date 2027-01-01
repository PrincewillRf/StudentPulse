"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { getRateLimitMessage } from "@/modules/core/errors";
import { validateCreatePlaceInput } from "./places-utils";
import type { PlaceCheckKind } from "./types";

/**
 * Server Actions for Step 9 Places & reviews.
 * All writes go through strictly parameterized SECURITY DEFINER RPCs.
 */

export async function createPlaceAction(input: {
  name: string;
  category: string;
  campusId: string;
  locationType: string;
  spot: string;
  priceNote?: string;
  hoursNote?: string;
  phoneNumber?: string;
  mapUrl?: string;
  photoUrls?: string[];
}): Promise<{ ok: true; placeId: string } | { ok: false; message: string }> {
  const check = validateCreatePlaceInput(input);
  if (!check.ok) return { ok: false, message: check.message };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const cleanPhotos = (input.photoUrls ?? []).map((u) => u.trim()).filter(Boolean).slice(0, 5);

  const { data, error } = await supabase.rpc("places_create_place", {
    p_name: input.name.trim(),
    p_category: input.category,
    p_campus_id: input.campusId,
    p_location_type: input.locationType,
    p_spot: input.spot.trim(),
    p_price_note: input.priceNote?.trim() || null,
    p_hours_note: input.hoursNote?.trim() || null,
    p_phone_number: input.phoneNumber?.trim() || null,
    p_map_url: input.mapUrl?.trim() || null,
    p_photo_urls: cleanPhotos,
  });

  if (error || !data) {
    return { ok: false, message: error?.message || "Could not add this place." };
  }

  revalidatePath("/places");
  return { ok: true, placeId: String(data) };
}

export async function submitPlaceReviewAction(input: {
  placeId: string;
  rating: number;
  comment: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    return { ok: false, message: "Choose 1 to 5 stars." };
  }
  const comment = input.comment.trim();
  if (comment.length < 2 || comment.length > 500) {
    return { ok: false, message: "Write a short review (2 to 500 characters)." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("places_upsert_review", {
    p_place_id: input.placeId,
    p_rating: input.rating,
    p_comment: comment,
  });

  if (error) {
    return {
      ok: false,
      message:
        getRateLimitMessage(error) ??
        error.message ??
        "Could not save your review.",
    };
  }

  revalidatePath(`/places/${input.placeId}`);
  revalidatePath("/places");
  return { ok: true };
}

export async function submitPlaceCheckAction(input: {
  placeId: string;
  kind: PlaceCheckKind;
  note?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("places_submit_check", {
    p_place_id: input.placeId,
    p_check_kind: input.kind,
    p_note: input.note?.trim() || null,
  });

  if (error) {
    return { ok: false, message: error.message || "Could not save confirmation." };
  }

  revalidatePath(`/places/${input.placeId}`);
  revalidatePath("/places");
  return { ok: true };
}

/**
 * Verifies or unverifies a place (scoped admin or moderator; audited in Postgres).
 */
export async function setPlaceVerifiedAction(input: {
  placeId: string;
  verified: boolean;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, message: "Supabase is not configured yet." };

  const { error } = await supabase.rpc("places_admin_set_verified", {
    p_place_id: input.placeId,
    p_verified: Boolean(input.verified),
  });

  if (error) {
    return { ok: false, message: error.message || "Could not update verification status." };
  }

  revalidatePath(`/places/${input.placeId}`);
  revalidatePath("/places");
  return { ok: true };
}
