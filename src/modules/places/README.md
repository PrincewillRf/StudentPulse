# Module: `places`

> **Status:** Implemented — not fully live-verified (`0010_places.sql` and `0015` applied on `studentpulse-dev`). **Stabilisation (27 Dec 2026):** `places_admin_set_verified` enforces auth-before-lookup and revokes `anon` `EXECUTE` (`401 42501` verified live). **Section 3.7 Stage 2 (GAP-01, pending push & `0023_photo_uploads.sql`):** added mobile `PhotoPicker` uploading compressed JPEG/PNG/WebP photos to public `places-photos` bucket (HTTPS link fallback kept collapsed). Pending multi-account live testing.

## What it does
- Local directory (`/places`) with **campus chips**, one **Inside campus / Around campus** toggle, **category chips** (`Hostels`, `Food`, `Print`, `Laundry`, `Health`, `Hangouts`), and search.
- Place detail page (`/places/[id]`): **photos visible to guests**, spot, price, hours, map/call links, **Still accurate?** / **Changed** confirmations, **Report** (reusing `ReportDialog`), and **1–5 star reviews**.
- Add place page (`/places/new`): required name/category/campus/inside-or-around/spot, collapsed optional price/hours/phone/map/mobile photo upload (plus fallback HTTPS URLs), and live **duplicate suggestions**.
- Student-added until verified; unconfirmed for 60+ days displays **`may be outdated`** instead of hiding the place.
- One editable review per student per place; students **cannot review a place they added** (enforced in Postgres); average rating displays only with **3+ reviews**, otherwise **`few reviews`**.

## Files in this module
- `types.ts` — `PLACE_CATEGORIES`, `PlaceRecord`, `PlacePhoto`, `PlaceReview`, constants (`MIN_REVIEWS_FOR_AVERAGE = 3`, `OUTDATED_AFTER_DAYS = 60`).
- `places-utils.ts` — normalization, duplicate matching, URL/tel validators, confirmation label, rating summary, filtering.
- `places-service.ts` — parameterized server-side reads (`places_places`, `places_photos`, `places_reviews`).
- `places-actions.ts` — Server Actions calling `places_create_place`, `places_upsert_review`, `places_submit_check` RPCs.
- `preview-store.ts` — sample data used solely when `.env.local` is absent.
- `components/` — `PlacesDirectory`, `PlaceDetailScreen`, `AddPlaceForm`.
- `step9.test.ts` — Vitest unit tests.

## Data it owns
- `places_places`
- `places_photos` (public read, including guests)
- `places_reviews` (unique per `place_id`, `author_id`)
- `places_checks` (unique per `place_id`, `user_id`, Lagos `check_date`)

## Contract
- **Offers other modules:** `fetchPlacesList()`, `fetchPlaceDetail(placeId)`, `PlacesDirectory`, `PlaceDetailScreen`, `AddPlaceForm`. In SQL: `places_admin_set_verified(place_id, verified)` (audited).
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_is_module_enabled('places')`, `core_write_audit_log()`, `core_campuses`, `useAuth()`, `PhotoPicker`, `media-utils.ts`, `media-client.ts`), `profiles` (`fetchPublicDisplayNames()`, `fetchMyHomeCampusId()`), `reports` (`ReportDialog`).
- **Tables owned:** `places_places`, `places_photos`, `places_reviews`, `places_checks`.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read including Places photos), Students (add, confirm, review non-owned places, report), Admins/Moderators (verify via audited RPC; hide/restore via reports).

## Security & isolation notes
- RLS enabled on all 4 `places_*` tables; direct `INSERT`/`UPDATE`/`DELETE` revoked — all writes go through parameterized `SECURITY DEFINER` RPCs (`SET search_path = ''`).
- `map_url` requires `http(s)://` and `photo_url` requires `https://` in both TS and Postgres CHECK constraints to prevent `javascript:` XSS links.
- Enforces `core_is_module_enabled('places')` on writes.

## How to extend
Keep new places logic, UI components, data helpers, and Vitest tests inside `src/modules/places/`. Update this README and contract whenever behavior or interfaces change.
