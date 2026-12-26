# StudentPulse Status Log

> Synced with `PROJECT_HANDOFF.docx` Section 3 (last updated **26 Dec 2026**).

## 3.1 Build progress

| Step | What it delivers | Status | Notes |
| --- | --- | --- | --- |
| Plan | Technical plan written (Section 7) | Done | Confirmed items recorded below |
| Setup | Project folder, Git/GitHub, app skeleton, CI, PWA basics, module folders | Done | Next.js 16.5.3 (0 vulns), PWA, CI, 12 modules, `StudentPulseDes.md`, `unvibe.md`, Vercel live publicly (`studentpulse-sooty.vercel.app`, Vercel auth OFF), Supabase **`studentpulse-dev`** (`itsaklrnwybsyjfkdfja`) connected & SQL `0001`–`0006` verified (`HTTP 200`). **`studentpulse-live`** (`yerzggrcmjrqtcqiytsy`) untouched. |
| 1 | Foundation: email login, guest vs student, terms at sign-up, campus chips | Done | Live email sign-in & sign-out verified locally against `studentpulse-dev`. Next.js 16 `io()` request-time fix (`d6a9aff`) cleared `Date.now()` prerender warnings; build & tests pass. |
| 2 | Core structure: roles, module list, audit log, soft-delete rule | Done | PostgreSQL migration `0001_core_structure.sql` applied on `studentpulse-dev` (4 campuses, 12 modules, `messages = false`, RLS active, append-only audit log, soft-delete 14d/21d/30d). |
| 3 | Profiles: home campus, faculty/department records, level, optional matric | Done | Live test passed on `studentpulse-dev`: home campus prompt, creating `Computer Science` & `Science`, and saving profile. |
| 4 | Feed: lean post form, audience row, filters, cards | In progress | Migration `0003_feed.sql` applied on `studentpulse-dev` (non-recursive RLS & moderation-column guard verified). Pending: live post/filter test. |
| 5 | Comments: nested, hide, reports | In progress | Migration `0004_comments_reports.sql` applied on `studentpulse-dev` (RLS verified). Pending: live 3-report test. |
| 5b | Confirm and Dispute on Notice posts | In progress | Migration `0005_feed_votes.sql` applied on `studentpulse-dev` (`feed_votes` & aggregate view verified). Pending: live multi-account vote test. |
| 6 | Minimal admin: reports queue, hide/restore, name merging | In progress | Migration `0006_admin_actions.sql` applied; moderator account verified live renaming faculty & department on `/admin` (`65d8b6c` checks admin expiry in Postgres). Pending: test Hide/Keep report queue live. |
| 7 | Transport: fare board, vote poll, fare complaints | In progress | `0007_transport.sql` (6 routes, 1/day Lagos vote cap, outlier-safe view omitting `user_id`, fare complaints), `/transport` & `/transport/[slug]` (spread bars, optimistic vote + rollback), live fare range in Feed Today bar, unit tests. Owner to run `0007_transport.sql` in `studentpulse-dev`. |
| Pilot | One campus, about 20 students | Not started | Next after Step 7 SQL + Permission Audit + Isolation Check |
| 8 | Moderator screen: modules, admins, temporary access, audit log, undo | Not started | |
| 9 | Places and reviews | Not started | |
| 10 | Complaints with optional anonymity | Not started | |
| 11 | Follow, "For you", notifications | Not started | |

## 3.2 Confirmed decisions & open items

**Confirmed (26 Dec 2026):**
- `unvibe.md` committed as a secondary design reference behind `StudentPulseDes.md` (`StudentPulseDes.md` wins on conflicts).
- `studentpulse-scaffold/` kept as a backup outside the repo for now.
- **Places photos stay visible to guests:** Yes.
- **Retention before moderator purge:** 30 days for hidden/removed content.
- **Account deletion:** Removes profile and email and anonymises posts/comments (subject to legal review).
- **Moderator viewing of email / matric:** Allowed when needed, with every view written to the audit log.
- **Author edit / delete own posts:** Allowed; author-deleted posts are soft-deleted and remain visible to **admins for 14 days** and **moderators for 21 days**.
- **Security baseline:** Parameterized queries everywhere (no raw concatenated SQL), RLS on all tables, server-side input validation, open-redirect protection, security headers, XSS/CSRF/IDOR guards, no secrets in code/Git, `search_path = ''` on SQL security-definer functions.
- **Database portability:** Standard PostgreSQL schema (`core_current_user_id()` wrapper around `auth.uid()`) so the database can migrate from Supabase to another Postgres host later via `pg_dump`/`pg_restore`.

**Still open:**
- App name `StudentPulse` domain/trademark/app-store check.
- Pilot campus selection.
- Legal review of Terms of Use & Privacy Policy (NDPA 2023).
- Permission for EBSU crest/motto (placeholder emblem stays until granted).
- **Supabase `studentpulse-dev` live & verified (26 Dec 2026):** All migrations `0001`–`0006` applied on `itsaklrnwybsyjfkdfja` (EU West 3, Postgres 17.11); all 15 REST endpoints return `HTTP 200`, 4 campuses seeded, 12 modules seeded (`messages = false`), zero RLS recursion. `studentpulse-live` (`yerzggrcmjrqtcqiytsy`) remains untouched.
- **Vercel public link live:** `https://studentpulse-sooty.vercel.app` redeployed (`dpl_7dChG8GN5DxAty9y2Uuf7Mmhko8u`) with `studentpulse-dev` connected and Vercel Authentication disabled (`ssoProtection: off`) so friends can open it without logging in to Vercel.
- **Next.js 16 `Date.now()` fixes applied & pushed (`65d8b6c`, `d6a9aff`):** Replaced JS expiry check with `core_is_active_admin` RPC in `admin-service.ts`, and added `io()` from `next/cache` in `supabase-server.ts` and feed client views. `typecheck`, `lint`, `39/39` tests, and `next build` all pass cleanly (`◐ Partial Prerender`).
- **Vercel ISP routing finding:** `studentpulse-sooty.vercel.app` resolves to `216.198.79.x`/`64.29.17.131` (timed out on owner's ISP), while Vercel's `76.76.21.21` returns `HTTP 200` on all 11 routes. Recommend custom domain pointed to `76.76.21.21` or fronted by Cloudflare before the Pilot.
- **Next owner actions:** Redeploy Vercel with `d6a9aff`, finish live Feed/Comments/Vote/Admin queue tests (Steps 4–6), add a second backup moderator account before launch, and set Supabase Auth Redirect URLs for password recovery.
- *(Optional)* Revoke the temporary automation bypass secret created during CLI checks under Vercel → Project Settings → Deployment Protection.

## 3.3 Session log

| Date | Who | What changed | Next |
| --- | --- | --- | --- |
| 17–20 Oct 2026 | Claude (chat) | Design, brief v3, Section 7 technical plan, stack locked. No code written. | Start Setup |
| 26 Dec 2026 | Antigravity (Gemini) | Completed Setup (`cd29b39`), `StudentPulseDes.md` rename (`8984829`), Next.js `16.5.3` (`02cd484`), Steps 1–6 (`b1e05e3`..`46629a2`), RLS fixes (`2587548`), `studentpulse-dev` SQL `0001`–`0006` live (15/15 endpoints HTTP 200), Vercel public (`studentpulse-sooty.vercel.app`). Owner verified live sign-in/out, campus prompt, dept/faculty creation, profile save, and `/admin` rename. Fixed Next.js 16 `Date.now()` prerender warnings (`65d8b6c`, `d6a9aff`); diagnosed `*.vercel.app` ISP routing (`76.76.21.21` OK). Built Step 7 Transport (`0007_transport.sql`, `/transport`, `/transport/[slug]`, Today bar fare range). | Run `0007_transport.sql` in `studentpulse-dev`, redeploy Vercel, run pre-pilot Permission Audit & Isolation Check |
