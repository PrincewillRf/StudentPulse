# Module: `profiles`

> **Status:** Implemented & verified on `studentpulse-dev` (`0002_profiles.sql` and `0015_security_and_notifications_polish.sql` applied; live profile editing verified; `/me/posts`, `/me/saved`, and `SaveButton` wired). **Stabilisation (27 Dec 2026):** `profiles_merge_*` enforce auth-before-lookup and `bulk_name_cleanup` grant checks.

## What it does
- User profiles linked to **name records** (`faculty_id`, `department_id`) instead of copied text.
- Crowdsourced faculty and department records (NOT preset) with live duplicate-prevention suggestions (e.g., typing `"comp sci"` or `"csc"` suggests `"Computer Science"`). New student-added entries are flagged `unreviewed` so admins can rename or merge them in Step 6.
- Optional matric number that displays an `"EBSU student"` badge (kept private from other students and admins; removable anytime).
- One-time skippable home campus prompt after login that adds a `"My campus"` tab next to `"All"` in the feed.
- **My posts** (`/me/posts`) and **Saved** (`/me/saved`) wired to `feed_public_posts`, `places_places`, and `profiles_saved` with a reusable `SaveButton` on posts and places.
- **Delete my account** confirmation dialog calling `profiles_anonymize_own_account()` (removes profile details/saved items and anonymises the display name as `"Deleted student"`, subject to NDPA 2023 legal review).
- Interactive local preview mode when `.env.local` is not configured yet.

## Files in this module
- `types.ts` — `UserProfile`, `FacultyRecord`, `DepartmentRecord`, `PublicProfileSummary`, `STUDY_LEVELS`.
- `name-matching.ts` — zero-dependency name normalizer, alias-aware fuzzy matcher, and exact-duplicate detector.
- `validation.ts` — client + server checks for display name, campus, level (100–500), matric number, and new name records.
- `profiles-service.ts` — parameterized server-side Supabase query helpers.
- `profiles-actions.ts` — Server Actions for saving profile, home campus prompt, adding unreviewed faculties/departments, and deleting/anonymising own account.
- `preview-store.ts` — internal browser-only preview data used solely when `.env.local` is absent.
- `public-preview.ts` — named interface exposing preview helpers to other modules (`admin`, `feed`) without importing internal `preview-store.ts`.
- `components/` — `ProfileScreen`, `NameSuggestField`, `HomeCampusPrompt`, `FeedWithHomeCampus`.
- `step3.test.ts` — Vitest unit tests.

## Data it owns
- `profiles_profiles`
- `profiles_faculties`
- `profiles_departments`
- `profiles_saved`
- View: `profiles_public_directory` (exposes `display_name` and boolean `has_ebsu_badge` ONLY — no email or matric number).

## Contract
- **Offers other modules:** `fetchMyProfile()`, `fetchMyHomeCampusId()`, `fetchPublicDisplayNames(userIds)`, `fetchActiveFaculties(campusId?)`, `fetchActiveDepartments(campusId?)`, `public-preview.ts` (preview-mode helpers), `ProfileScreen`, `FeedWithHomeCampus`. In SQL: `profiles_public_directory`, `profiles_admin_list_member_summary(campus_id)`, `profiles_moderator_view_private(target_user_id, reason)` (logged to `core_audit_log`), `profiles_merge_faculties(...)`, `profiles_merge_departments(...)`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_write_audit_log()`, `core_campuses`, `useAuth()`, `signOutAction`, `CampusFeedPlaceholder`).
- **Tables owned:** `profiles_profiles`, `profiles_faculties`, `profiles_departments`, `profiles_saved`.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
- **Guests:** Read `profiles_public_directory` (display name + badge boolean only) and active faculty/department names.
- **Students:** Read/edit own profile in full, add unreviewed faculty/department names, manage own saved items, delete/anonymise own account.
- **Admins:** Display name, campus, faculty, department, level via `profiles_admin_list_member_summary` (NO email or matric number). Rename/merge names only on their assigned campuses.
- **Moderators:** Can view email and matric number via `profiles_moderator_view_private(user_id, reason)` — every view writes an immutable entry to `core_audit_log`.

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- RLS is enabled on all 4 `profiles_*` tables; hard `DELETE` is revoked on profiles and name records.
- Every `SECURITY DEFINER` function pins `SET search_path = ''` and uses parameterized arguments only.
- Note on full email deletion from `auth.users`: `profiles_anonymize_own_account()` anonymises the profile and signs out; deleting the underlying Auth email row in production should also call the server-side admin auth API once `SUPABASE_SERVICE_ROLE_KEY` is configured and lawyer-reviewed.

## How to extend
Keep new profile logic, UI components, data access helpers, and Vitest tests inside `src/modules/profiles/`. Update this README and contract whenever behavior or interfaces change.
