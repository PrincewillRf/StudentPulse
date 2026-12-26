# StudentPulse

Unofficial student app for Ebonyi State University (EBSU).
**Tagline:** Updates • Places • Fares • Voice

## Documentation

- [StudentPulseDes.md](StudentPulseDes.md) — full product brief and engineering rules (source of truth).
- [PROJECT_HANDOFF.docx](PROJECT_HANDOFF.docx) — live status log, prompts, pre-pilot checklist, and technical plan.
- [unvibe.md](unvibe.md) — secondary UI/design reference (`StudentPulseDes.md` wins wherever they conflict).

## Tech stack

- Next.js (App Router), React, TypeScript, Tailwind CSS
- Hosted Supabase (dev and live projects — never run a local database on the 8GB laptop)
- Vitest for unit/logic tests; GitHub Actions CI on every push and pull request
- Installable web app (PWA)

## Running locally

1. Copy `.env.example` to `.env.local` and add your **dev** Supabase keys.
2. Install packages: `npm install` (on Windows PowerShell with restricted script policy, use `npm.cmd install`).
3. Start the dev server: `npm run dev` (or `npm.cmd run dev`).
4. Open `http://localhost:3000`.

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

- `core` — login, roles, admin scopes, module switches, audit log, soft-delete rules
- `profiles` — display name, home campus, faculty/department records, level, optional matric, saved posts
- `feed` — posts (Notice, Event, Deal, Lost, Other), audience targeting, Confirm/Dispute votes
- `comments` — nested comments, hide by poster, author delete, comment reporting
- `reports` — cross-module reporting intake and status tracking
- `transport` — 6 inter-campus routes, fare poll, outlier-resistant median/mode, fare complaints
- `places` — hostels/food/print/laundry/health/hangouts directory, confirmations, reviews
- `complaints` — Fares and General complaints, +1 support, optional anonymity
- `follow` — following departments, levels, campuses, places, posts; in-app notifications
- `admin` — scoped admin queue, Hide/Keep actions, name renaming/merging
- `moderator` — module switches, admin management, temp access, audit log, rollback, freeze
- `messages` — reserved module slot (OFF and unbuilt in v1)

## Security rules

- Enforce permissions in the database (Supabase RLS), not only in screens.
- Parameterize all database queries (use the Supabase query builder or parameterized RPCs — never concatenate user input into SQL strings).
- Validate and sanitize user input on the server; avoid raw HTML injection (`dangerouslySetInnerHTML`), enforce CSRF/origin checks, keep secrets out of client bundles and Git, and apply rate limits on auth, posting, voting, and reporting.
