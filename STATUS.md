# StudentPulse Status Log

> Synced with `PROJECT_HANDOFF.docx` Section 3 (last updated **26 Dec 2026**).

## 3.1 Build progress

| Step | What it delivers | Status | Notes |
| --- | --- | --- | --- |
| Plan | Technical plan written (Section 7) | Done | Confirmed items recorded below |
| Setup | Project folder, Git/GitHub, app skeleton, CI, PWA basics, module folders | Done | Next.js 16.5.3 (0 vulns), PWA, CI, 12 modules, `StudentPulseDes.md`, `unvibe.md`, Vercel live publicly (`studentpulse-sooty.vercel.app`, Vercel auth OFF), Supabase **`studentpulse-dev`** (`itsaklrnwybsyjfkdfja`) connected & SQL `0001`–`0006` verified (`HTTP 200`). **`studentpulse-live`** (`yerzggrcmjrqtcqiytsy`) untouched. |
| 1 | Foundation: email login, guest vs student, terms at sign-up, campus chips | Done | Live email sign-in & sign-out verified locally against `studentpulse-dev`. Next.js 16 `io()` request-time fix (`d6a9aff`) cleared `Date.now()` prerender warnings; build & tests pass. |
| 2 | Core structure: roles, module list, audit log, soft-delete rule | Done | PostgreSQL migration `0001_core_structure.sql` applied on `studentpulse-dev` (4 campuses, 12 modules, `messages = false`, RLS active, append-only audit log, soft-delete 14d/21d/30d). |
| 3 | Profiles: home campus, faculty/department records, level, optional matric | Done | Live test passed on `studentpulse-dev`. Wired `/me/posts` (`My posts`), `/me/saved` (`Saved`), and `SaveButton` on posts & places (replaced the leftover `"Coming in Step 4"` labels). |
| 4 | Feed: lean post form, audience row, filters, cards | In progress | Migration `0003_feed.sql` applied on `studentpulse-dev` (non-recursive RLS & moderation-column guard verified). Pending: live post/filter test. |
| 5 | Comments: nested, hide, reports | In progress | Migration `0004_comments_reports.sql` applied on `studentpulse-dev` (RLS verified). Pending: live 3-report test. |
| 5b | Confirm and Dispute on Notice posts | In progress | Migration `0005_feed_votes.sql` applied on `studentpulse-dev` (`feed_votes` & aggregate view verified). Pending: live multi-account vote test. |
| 6 | Minimal admin: reports queue, hide/restore, name merging | In progress | Migration `0006_admin_actions.sql` applied; moderator account verified live renaming faculty & department on `/admin` (`65d8b6c` checks admin expiry in Postgres). Pending: test Hide/Keep report queue live. |
| 7 | Transport: fare board, vote poll, fare complaints | In progress | `0007_transport.sql` live on `studentpulse-dev` (all 3 endpoints `HTTP 200`), Vercel deployed (`dpl_2tCiDXEyAxpzx8cgRmki4pCijbTm`), `/transport` & `/transport/[slug]`, live fare range in Feed Today bar, unit tests. Pending: live voting/complaint test + run `0008_audit_fixes.sql`. |
| Audit | Pre-pilot Permission Audit & Isolation Check | Done | Read-only audit completed; `0008_audit_fixes.sql` applied & verified by owner on `studentpulse-dev`; `public-preview.ts` cleanup & duplicate root SQL removed (`f18430d`). |
| Layout | Responsive tablet & desktop layout | Done | Sticky left sidebar (`DesktopSideNav`) on `md+`, fixed `BottomNav` kept on mobile (`< md`), wider `max-w-6xl` app frame, 2-column `TransportBoard` grid on `md+`, balanced centered layouts on auth/legal pages. |
| Pilot | One campus, about 20 students | Not started | Next after Step 7 SQL + Permission Audit + Isolation Check |
| 8 | Moderator screen: modules, admins, temporary access, audit log, undo | In progress | Built `/moderator`, `ModeratorScreen`, `0009_moderator_actions.sql` (fixed reserved keyword `current_role` → `user_role`, `c5a3add`), `verify_step8_moderator.sql`, `step8.test.ts`, Vercel deployed (`dpl_9zfJFUFiePMdip6s1Yqj3Ci2D3sf`). Pending: live test of all 5 tabs. |
| 9 | Places and reviews | Done | `0010_places.sql` applied & verified in `studentpulse-dev`; `/places`, `/places/new`, `/places/[id]` live on Vercel (`dpl_CyZ5dNv6Df5xBzPAiu74T8UWPYKn`). |
| 10 | Complaints with optional anonymity | Done | `0011_complaints.sql` applied & verified in `studentpulse-dev`; `/complaints` and logged anonymous author lookup in `/moderator` live on Vercel. |
| 11 | Follow, "For you", notifications | In progress | Built `0012_follow.sql`, `verify_step11_follow.sql`, `/notifications`, `FollowButton` on posts & places, live `"For you"` feed tab, unread badge on `/me`, `step11.test.ts`. Pending: owner runs `0012_follow.sql` in `studentpulse-dev`. |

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
- **Still open — Domain reminder:** Buy and move the app to custom domain **`studentpulse.ng`** (pointed to Vercel `76.76.21.21` or fronted by Cloudflare to fix the `*.vercel.app` ISP timeout in Nigeria).
- App name `StudentPulse` domain/trademark/app-store check.
- Pilot campus selection.
- Legal review of Terms of Use & Privacy Policy (NDPA 2023).
- Permission for EBSU crest/motto (placeholder emblem stays until granted).
- **Supabase `studentpulse-dev` live & verified (26 Dec 2026):** Migrations `0001`–`0008` applied on `itsaklrnwybsyjfkdfja` (EU West 3, Postgres 17.11); owner confirmed `0008_audit_fixes.sql` + `verify_step8_audit_fixes.sql` done. `studentpulse-live` (`yerzggrcmjrqtcqiytsy`) remains untouched.
- **Vercel public link live:** `https://studentpulse-sooty.vercel.app` (Vercel Authentication OFF). Ready to redeploy with responsive layout after Step 8 or immediately on request.
- **Pre-pilot Audit decisions confirmed (26 Dec 2026):** Single-campus admins stay allowed to act on `All campuses` items and `transport` admins across all 6 routes (both audited so moderators can undo changes in Step 8); duplicate root `run_all_0001_to_0006.sql` deleted.
- **Next owner actions:** Run `0012_follow.sql` (then `verify_step11_follow.sql`) in `studentpulse-dev`, test `"For you"` & `/notifications` live, buy & move to **`studentpulse.ng`**, seed 15–20 places per campus, add a second backup moderator + enable 2FA, and complete legal review before switching to `studentpulse-live`.
- *(Optional)* Revoke the temporary automation bypass secret created during CLI checks under Vercel → Project Settings → Deployment Protection.

## 3.3 Session log

| Date | Who | What changed | Next |
| --- | --- | --- | --- |
| 17–20 Oct 2026 | Claude (chat) | Design, brief v3, Section 7 technical plan, stack locked. No code written. | Start Setup |
| 27 Dec 2026 | Antigravity (Gemini) | Fixed stale client `AuthProvider` state (`8caf71a`). Built `0013_admin_mod_full_wiring.sql` + `verify_step12_full_wiring.sql` wiring all 5 report types (`post`, `comment`, `place`, `review`, `complaint`) into `/admin`, adding `Request access` temp-privilege form on `/admin`, **Escalated complaints** list on `/moderator`, **Verify/Unverify** button on `/places/[id]`, and extending undo/rollback/30-day purge to `places_places`, `places_reviews`, and `complaints_complaints`. | Run `0013_admin_mod_full_wiring.sql` in `studentpulse-dev`, verify live, seed places, buy `studentpulse.ng` |
