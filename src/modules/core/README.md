# Module: `core`

> **Status:** Step 1 (Foundation) complete. Step 2 (DB roles, module switches, audit log, soft-delete rules) is next.

## What it does
Shared foundation for StudentPulse:
- **Step 1 (built):** Supabase browser/server auth clients, email sign-up/login/logout/password reset Server Actions, safe open-redirect guard, guest vs. student session context, login prompt sheet, bottom navigation (`Feed | Places | Transport | Complaints | Me`), campus tab feed placeholder (`All` default), and reusable loading/empty/error/offline views.
- **Step 2 (next):** Database roles (`student`, `admin`, `moderator`), admin scopes, module registry/switches, audit log, `last_active_at`, and soft-delete rules.

## Files in this module
- `config.ts` — app identity, campus list constants (moves to DB in Step 2), and safe public env loader.
- `redirect.ts` — `sanitizeReturnPath` and `buildAuthLink` (blocks open-redirect attacks).
- `validation.ts` — shared email, password, and Terms acceptance validation (re-run on the server).
- `supabase-browser.ts` / `supabase-server.ts` — Supabase SSR/browser clients (gracefully return `null` until `.env.local` is added).
- `auth-actions.ts` — Server Actions for sign-up, login, logout, password reset, and password update.
- `auth-context.tsx` — `AuthProvider` and `useAuth()` hook with `requireAuth(actionLabel)`.
- `components/` — `BrandHeader`, `BottomNav`, `AppShell`, `StateViews`, `LoginPromptSheet`, `CampusFeedPlaceholder`, `AuthForms`, `MeScreen`.
- `setup.test.ts` / `step1.test.ts` — Vitest unit tests.

## Data it owns
Planned for Step 2: `core_campuses`, `core_roles`, `core_admin_scopes`, `core_modules`, `core_temp_grants`, `core_audit_log`.

## Contract
- **Offers other modules:** `useAuth()` / `requireAuth(actionLabel)`, `AppShell`, `BrandHeader`, `BottomNav`, state components (`LoadingState`, `EmptyState`, `ErrorState`, `OfflineBanner`), `sanitizeReturnPath`, and Supabase client helpers. (Step 2 adds role, scope, module switch, audit log, and soft-delete helpers.)
- **Needs from core / other modules:** Supabase Auth (`.env.local` dev keys) and Postgres RLS (Step 2).
- **Tables owned:** `core_*` (created in Step 2).

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
All modules (through named interfaces only).

## Security & isolation notes
- Uses the public anon key with cookie sessions so Postgres RLS enforces permissions.
- Never reads or exposes `SUPABASE_SERVICE_ROLE_KEY` in client code.
- Validates all auth inputs on the server and sanitizes post-login redirect targets to relative in-app paths only.
- Uses neutral error messages on login and password reset to avoid leaking whether an email exists.
- Parameterize all database queries — never concatenate user input into SQL strings.

## How to extend
Keep new core helpers, UI shell pieces, and Vitest tests inside `src/modules/core/`. Update this README and contract whenever behavior or interfaces change.
