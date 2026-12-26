# Module: `places`

> **Status:** Scaffold only (planned for Step 9 (Places and reviews)).

## What it does
Local directory (Hostels, Food, Print, Laundry, Health, Hangouts), Inside/Around toggle, duplicate suggestions, confirmations ('may be outdated'), and 1-5 star reviews (no self-review; average shown with 3+ reviews). Places photos stay visible to guests.

## Data it owns
places_places, places_photos, places_reviews, places_checks

## Contract
- **Offers other modules:** Places lookup for Feed/Follow; verify/edit/hide interfaces for Admin.
- **Needs from core / other modules:** core (session, roles, campus list, soft delete, audit log).
- **Tables owned:** places_places, places_photos, places_reviews, places_checks

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read, including Places photos), Students (read, add, confirm, review), Admins/Moderators (verify, edit, hide/restore).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/places/`. Update this README and contract whenever behavior or interfaces change.
