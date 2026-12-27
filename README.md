# StudentPulse

Unofficial student app for Ebonyi State University (EBSU).
**Tagline:** Updates • Places • Fares • Voice

**Official preview deployment:** https://studentpulse-sooty.vercel.app
*(Note: `https://student-pulse-pi.vercel.app` is a duplicate project retained temporarily until post-deploy verification.)*

## Documentation

- [StudentPulseDes.md](StudentPulseDes.md) — full product brief and engineering rules (source of truth).
- [STATUS.md](STATUS.md) — reconciled current build, migration, security, and pilot-readiness status log.
- [PROJECT_HANDOFF.docx](PROJECT_HANDOFF.docx) — handoff brief, prompts, pre-pilot checklist, and technical plan.
- [unvibe.md](unvibe.md) — secondary UI/design reference (`StudentPulseDes.md` wins wherever they conflict).

## Tech stack

- Next.js 16 (App Router), React, TypeScript, Tailwind CSS
- Hosted Supabase (dev: `studentpulse-dev`; live: `studentpulse-live` — untouched)
- Vitest for unit and static security-contract tests; GitHub Actions CI on every push and pull request
- Installable web app (PWA)

## Running locally

1. Copy `.env.example` to `.env.local` and add your **dev** Supabase keys.
2. Install packages: `npm install` (on Windows PowerShell with restricted script policy, use `npm.cmd install`).
3. Start the dev server: `npm run dev` (or `npm.cmd run dev`).
4. Open `http://localhost:3000`.

## Database migrations

Migrations live under `supabase/migrations/` (`0001_core_structure.sql` through `0015_security_and_notifications_polish.sql`).
Run numbered migrations in order against **dev** only — never rerun older non-idempotent migrations (`0001`–`0005`, `0007`, parts of `0008`), and never test against **live**.
See [STATUS.md](STATUS.md) for the exact applied vs. proposed status of each migration.

> `supabase/run_all_0001_to_0006.sql` is stale (stops at `0006`) and should not be used to set up new environments.

## Quality checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Performance budget

- Target **~150KB of JavaScript on first load**.
- System fonts only (serif is reserved for the `StudentPulse` wordmark).
- Images compressed to WebP and lazy-loaded (no heavy UI libraries).
- Test on a low-cost Android phone over a slow connection before the pilot.

## Module layout

Each module lives under `src/modules/<module-name>/` with its own data, screens, tests, and `README.md` contract.
Modules never reach into each other's internals or database tables — only through small, named interfaces.

- `core` — login, roles, admin scopes, module switches, audit log, soft-delete rules, trusted origin helper
- `profiles` — display name, home campus, faculty/department records, level, optional matric, saved items
- `feed` — posts (Notice, Event, Deal, Lost, Other), audience targeting, Confirm/Dispute votes
- `comments` — nested comments, hide by poster, author delete, comment reporting
- `reports` — cross-module reporting intake and status tracking (all 5 target types)
- `transport` — 6 inter-campus routes, fare poll, outlier-resistant median/mode, fare complaints
- `places` — hostels/food/print/laundry/health/hangouts directory, confirmations, reviews
- `complaints` — Fares and General complaints, +1 support, optional anonymity
- `follow` — following departments, levels, campuses, places, posts; in-app notifications
- `admin` — scoped admin queue, disputed notices, name renaming/merging, temp-grant requests & password-reset link action
- `moderator` — module switches, admin management, temp access, audit log, rollback, purge, escalated complaints
- `messages` — reserved module slot (OFF and unbuilt in v1)

## Security rules

- Enforce permissions in the database (Supabase RLS & RPC auth-before-lookup), not only in screens.
- Revoke `EXECUTE` from `PUBLIC` and `anon` on all non-public RPCs.
- Parameterize all database queries (use the Supabase query builder or parameterized RPCs — never concatenate user input into SQL strings).
- Validate and sanitize user input on the server; avoid raw HTML injection (`dangerouslySetInnerHTML`), enforce trusted-origin allowlists for auth links, keep secrets out of client bundles and Git, and apply rate limits on auth, posting, voting, and reporting.
