# Module: `moderator`

> **Status:** Implemented — not fully live-verified (`0009`, `0013`, and `0015` applied on `studentpulse-dev`). **Stabilisation (27 Dec 2026):** reuses `fetchModules()` from `core-service.ts`; `moderator_undo_audit_action` prevents double-undoing the same audit log entry. Pending live test of all 5 tabs.

## What it does
Moderator-only governance console at `/moderator` (linked from `/me` for moderators only; admins and students never see it):
- **Modules:** On/off switches and editable JSON settings for all modules in `core_modules` (new modules appear automatically; `Messages` stays listed and OFF).
- **Admins:** Add/look up users by email, assign/update campuses, modules, optional expiry, and daily/weekly request limits (default 3/day, 20/week), remove admin role.
- **Freeze & Roll back:** One-tap **Freeze / Unfreeze admin** (with confirm dialog, enforced immediately in Postgres) and **Roll back actions since…** (previews affected post/comment/fare-complaint/name-edit counts before executing).
- **Temporary access:** Review pending requests, approve with expiry (`1 hour`, `24 hours`, or `7 days`), deny, or revoke active grants; shows limit-reached alerts.
- **Audit log:** Filterable by admin, campus, and date; loads **15 entries at a time** with **Load 15 more**; before/after state preview; single-action **Undo** for reversible actions (appends a new `undo_*` entry; existing logs are never edited or deleted).
- **Private & anonymous lookup (logged):** View a user's email and matric number via `profiles_moderator_view_private()`, and view an anonymous complaint author via `complaints_moderator_view_author()` (`moderatorViewAnonymousAuthorAction`). Both require a reason and are permanently logged to `core_audit_log`.
- **30-day permanent purge:** Preview counts and permanently purge soft-deleted posts, comments, and fare complaints older than 30 days (requires typing `PURGE`).

## Files in this module
- `types.ts` — moderator row, filter, rollback, purge, and lookup types + `AUDIT_PAGE_SIZE = 15`.
- `moderator-utils.ts` — limit alerts, undo eligibility, rollback summary formatting, JSON validation, pagination, status/duration labels.
- `moderator-service.ts` — parameterized server-side reads (`core_modules` + `moderator_*` RPCs).
- `moderator-actions.ts` — Server Actions calling `moderator_*` and `profiles_moderator_view_private` RPCs.
- `preview-store.ts` — sample data used solely when `.env.local` is absent.
- `components/ModeratorScreen.tsx` — responsive tabbed Moderator console.
- `step8.test.ts` — Vitest unit tests.

## Data it owns
None directly — orchestrates `core`, `profiles`, `feed`, `comments`, and `transport` through strictly gated `SECURITY DEFINER` RPCs in `0009_moderator_actions.sql`.

## Contract
- **Offers other modules:** `isCurrentUserModerator()` (for `/me` moderator link slot) and `/moderator` UI screen.
- **Needs from core / other modules:** `core` (`core_is_moderator()`, `core_write_audit_log()`, `core_modules`, `core_roles`, `core_admin_scopes`, `core_temp_grants`, `core_audit_log`, `useAuth()`), `profiles` (`profiles_moderator_view_private()`).
- **Tables owned:** None directly.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Moderators only (`core_is_moderator()` enforced in Postgres on every RPC). At least two moderator accounts and Supabase 2FA (TOTP) are recommended before adding other admins.

## Security & isolation notes
- Every `moderator_*` RPC checks `public.core_is_moderator()`, pins `SET search_path = ''`, and uses parameterized arguments only (zero dynamic SQL).
- `EXECUTE` is revoked from `PUBLIC`/`anon`; only `authenticated` can call (still blocked inside Postgres unless moderator).
- Existing `core_audit_log` rows cannot be edited or deleted; Undo and Rollback append new audit entries.
- Permanent purge requires `p_confirm_text = 'PURGE'` and only deletes soft-deleted content older than 30 days.

## How to extend
Keep new moderator logic, UI components, data access helpers, and Vitest tests inside `src/modules/moderator/`. Update this README and contract whenever behavior or interfaces change.
