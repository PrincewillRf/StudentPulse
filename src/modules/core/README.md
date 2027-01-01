# Module: `core`

> **Status:** Implemented & verified on `studentpulse-dev` (`0001_core_structure.sql`, `0008_audit_fixes.sql`, and `0015_security_and_notifications_polish.sql` applied). **Stabilisation (27 Dec 2026):** centralized `resolveTrustedOrigin()` in `redirect.ts`; added `fetchMyTempGrants()` helper; revoked `anon` `EXECUTE` on non-public RPCs (incl. `core_get_role`); `core_modules.messages` disabled (`is_enabled = false`). **Section 3.7 Stage 1 (`9369f03`):** `share-utils.ts`, `ShareButton`, `share.test.ts`, header notifications slot mount, skip-to-content link. **Section 3.7 Stage 2 (GAP-01, pending push & `0023`):** `media-utils.ts`, `media-client.ts`, `PhotoPicker`, `media.test.ts`.

## What it does
Shared foundation for StudentPulse:
- **Step 1:** Supabase browser/server auth clients, email sign-up/login/logout/password reset Server Actions, open-redirect protection, guest vs. student session context, login prompt sheet, responsive navigation (bottom bar on phones, sticky left sidebar on tablet/desktop for `Feed | Places | Transport | Complaints | Me`), campus tab feed placeholder (`All` default), and reusable loading/empty/error/offline views.
- **Step 2:** Database schema & RLS migration (`supabase/migrations/0001_core_structure.sql`), roles (`student`, `admin`, `moderator`), admin scopes with expiry & freeze flag, 12-module registry (`messages` OFF), append-only audit log (before/after state), temporary privilege grant limits (`3/day`, `20/week`, forbidden privileges blocked in DB), once-a-day `last_active_at`, and soft-delete retention helpers (`30d` hidden purge, `14d` admin / `21d` moderator visibility for author-deleted posts).
- **Section 3.7 Stage 1:** reusable `ShareButton` (native share sheet with clipboard fallback and safe relative path validation), `HeaderNotificationsSlot` mount beside `HeaderYarnSlot`, and keyboard skip-to-content link targeting `#main-content`.
- **Section 3.7 Stage 2:** reusable `PhotoPicker`, client-side WebP/JPEG compression (`media-client.ts`, strips EXIF/GPS metadata), and strict MIME/path validators (`media-utils.ts`) backed by proposed `0023_photo_uploads.sql`.

## Files in this module
- `config.ts` — app identity, fallback campus constants, and safe public env loader.
- `redirect.ts` — `sanitizeReturnPath` and `buildAuthLink` (blocks open-redirect attacks).
- `share-utils.ts` — `isSafeSharePath()`, `buildShareUrl()`, and `formatShareExcerpt()`.
- `media-utils.ts` — pure JPEG/PNG/WebP allowlist, UUID storage path confinement, and size validators.
- `media-client.ts` — browser canvas image compression (EXIF-stripping) and Supabase Storage upload/cleanup helpers.
- `validation.ts` — shared email, password, and Terms acceptance validation (re-run on the server).
- `types.ts` — shared types and retention/limit constants mirroring the DB schema.
- `access.ts` — pure UX-layer access, expiry/freeze, temp-grant cap, activity interval, and soft-delete visibility/purge helpers.
- `core-service.ts` — parameterized Supabase SDK/RPC wrappers for `core_*` tables.
- `supabase-browser.ts` / `supabase-server.ts` — Supabase SSR/browser clients (gracefully return `null` until `.env.local` is added).
- `auth-actions.ts` — Server Actions for sign-up, login, logout, password reset, and password update.
- `auth-context.tsx` — `AuthProvider` and `useAuth()` hook with `requireAuth(actionLabel)`.
- `components/` — `BrandHeader`, `BottomNav`, `AppShell`, `ShareButton`, `PhotoPicker`, `StateViews`, `LoginPromptSheet`, `CampusFeedPlaceholder`, `AuthForms`, `MeScreen`.
- `setup.test.ts`, `step1.test.ts`, `step2.test.ts`, `share.test.ts`, `media.test.ts` — Vitest unit tests.

## Data it owns
- `core_campuses` (multi-institution ready via `institution_id`)
- `core_roles` (with `last_active_at`)
- `core_admin_scopes` (campuses, modules, expiry, freeze flag, daily/weekly caps)
- `core_modules` (on/off switches, settings JSON, permission slots; `messages` starts OFF)
- `core_temp_grants` (requests/grants, 1h/24h/7d expiry, cap trigger, forbidden privileges check)
- `core_audit_log` (append-only; `UPDATE`/`DELETE` blocked for everyone)

## Portability note
All tables, constraints, triggers, and RLS policies use standard **PostgreSQL**. Only `public.core_current_user_id()` and the signup trigger reference Supabase's `auth` schema, so exporting with `pg_dump` and moving to another Postgres provider later is straightforward.

## Contract
- **Offers other modules:** `useAuth()` / `requireAuth(actionLabel)`, `AppShell`, `BrandHeader`, `BottomNav`, `DesktopSideNav`, `ShareButton`, `share-utils.ts`, `PhotoPicker`, `media-utils.ts`, `media-client.ts`, state views, `sanitizeReturnPath`, Supabase client helpers, `types.ts`, `access.ts`, and `core-service.ts` (campuses, module switches, roles, scopes, `touchLastActive`, temp privilege requests). In SQL: `core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin(campus, module)`, `core_write_audit_log(...)`.
- **Needs from core / other modules:** Supabase Auth (`.env.local` dev keys) and Postgres RLS.
- **Tables owned:** `core_campuses`, `core_roles`, `core_admin_scopes`, `core_modules`, `core_temp_grants`, `core_audit_log`.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
All modules (through named interfaces only).

## Security & isolation notes
- Permissions are enforced in Postgres RLS, not only in screens.
- All `SECURITY DEFINER` SQL functions pin `SET search_path = ''` and use parameterized inputs.
- Never reads or exposes `SUPABASE_SERVICE_ROLE_KEY` in client code.
- Hard `DELETE` grants are revoked on all `core_*` tables; audit log is strictly append-only.
- Students cannot escalate their own role or read admin/audit data.

## How to extend
Keep new core helpers, UI shell pieces, and Vitest tests inside `src/modules/core/`. Update this README and contract whenever behavior or interfaces change.
