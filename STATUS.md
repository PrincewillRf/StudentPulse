# StudentPulse Status Log

> Synced with `PROJECT_HANDOFF.docx` Section 3 (last updated **26 Dec 2026**).

## 3.1 Build progress

| Step | What it delivers | Status | Notes |
| --- | --- | --- | --- |
| Plan | Technical plan written (Section 7) | Done | Confirmed items recorded below |
| Setup | Project folder, Git/GitHub, app skeleton, CI, PWA basics, module folders | In progress | Next.js 16.5.3 (0 vulns), PWA, CI, 12 modules, `StudentPulseDes.md`, `unvibe.md` done and pushed to GitHub (`origin/main`). Owner to add `.env.local` (dev Supabase). |
| 1 | Foundation: email login, guest vs student, terms at sign-up, campus chips | In progress | Auth screens/actions, guest login prompt, open-redirect guard, `/terms`, `/privacy`, `/about`, bottom nav, campus tabs, states built & browser-verified. Live email auth pending `.env.local`. |
| 2 | Core structure: roles, module list, audit log, soft-delete rule | In progress | Portable PostgreSQL migration (`0001_core_structure.sql`), RLS, append-only audit log, scopes, temp-grant limits, soft-delete (14d/21d/30d), TS helpers, tests pass. Owner to run SQL in dev Supabase. |
| 3 | Profiles: home campus, faculty/department records, level, optional matric | In progress | Migration `0002_profiles.sql` + RLS + logged mod private view, fuzzy matcher (`comp sci` → `Computer Science`), `ProfileScreen`, `HomeCampusPrompt`, `"My campus"` feed tab bridge, preview mode, tests pass. Owner to run SQL in dev Supabase. |
| 4 | Feed: lean post form, audience row, filters, cards | In progress | Migration `0003_feed.sql` + RLS (14d admin / 21d mod author-deleted visibility, guest Lost contact masking), compact cards, Today bar, campus tabs, faculty/dept filter, PostComposer (`Where` vs `For:`, preview, Posted screen), edit/delete own post, preview mode, tests pass. Owner to run SQL in dev Supabase. |
| 5 | Comments: nested, hide, reports | In progress | `0004_comments_reports.sql` (RLS, poster hide-only, author delete, 3-report auto-hide), `comments` + `reports` modules, `Continue thread` route, `show hidden (n)`, `ReportDialog`, 32/32 tests pass. Owner to run SQL in dev Supabase. |
| 5b | Confirm and Dispute on Notice posts | In progress | `0005_feed_votes.sql` (`feed_votes`, aggregate view, `feed_cast_notice_vote` & `feed_list_disputed_notices` RPCs), `NoticeVoteBar` (optimistic + rollback, amber Disputed state), Report moved to More (`⋯`) menu, unit tests. Owner to run SQL in dev Supabase. |
| 6 | Minimal admin: reports queue, hide/restore, name merging | In progress | `0006_admin_actions.sql` (scoped Hide/Keep, disputed notice hide, rename RPCs, audited), `admin` module (`/admin` scope banner, queue with separate disputed notices, Names rename/merge, no freeze/rollback), preview mode, unit tests. Owner to run SQL in dev Supabase. |
| 7 | Transport: fare board, vote poll, fare complaints | Not started | Next build step |
| Pilot | One campus, about 20 students | Not started | |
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
- Create **dev** and **live** hosted Supabase projects (owner step — region closest to Nigeria, e.g., EU West / Frankfurt), run migrations `0001`–`0006` on **dev**, and paste **dev** keys into `.env.local`.

## 3.3 Session log

| Date | Who | What changed | Next |
| --- | --- | --- | --- |
| 17–20 Oct 2026 | Claude (chat) | Design, brief v3, Section 7 technical plan, stack locked. No code written. | Start Setup |
| 26 Dec 2026 | Antigravity (Gemini) | Completed Setup (`cd29b39`), renamed `CLAUDE.md` → `StudentPulseDes.md` (`8984829`), Next.js `16.5.3` security upgrade (`02cd484`), Step 1 Foundation (`b1e05e3`), Step 2 Core structure (`4e74e85`), Step 3 Profiles (`7d8b7d7`), Step 4 Feed (`b9223eb`), Step 5 Comments & Reports (`9fca5d7`), Step 5b Confirm & Dispute (`59509fa`), Step 6 Minimal admin (`0006_admin_actions.sql`, `/admin`). | Add dev Supabase `.env.local`, run SQL `0001`–`0006`, then Step 7 (Transport) |
