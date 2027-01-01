# StudentPulse Status Log

> Reconciled after the comprehensive audit, stabilisation patch, UI/UX daylight refactor, and hidden complaints moderation update (**30 Dec 2026**).
> Official deployment: **`https://studentpulse-sooty.vercel.app`** (`studentpulse` — now **Git-linked** to `PrincewillRf/StudentPulse` branch `main`). Duplicate `https://student-pulse-pi.vercel.app` kept temporarily until post-deploy verification; **do NOT delete/archive it yet**.
> Supabase development project: **`studentpulse-dev`** (`itsaklrnwybsyjfkdfja.supabase.co`). **`studentpulse-live`** (`yerzggrcmjrqtcqiytsy`) is untouched.

## Status legend

- **Implemented & verified** — Built, automated tests pass, and live-verified against `studentpulse-dev`.
- **Implemented (not fully verified)** — Built and unit-tested, migration applied on `studentpulse-dev` (unless noted), pending full multi-account live testing.
- **Proposed (not applied)** — File exists in repo, **NOT yet executed** against any database or pushed/deployed.
- **Disabled in v1** — Registered OFF per `StudentPulseDes.md`.

## 3.1 Build & verification progress

| Area / Step | What it delivers | Status | Evidence & remaining work |
| --- | --- | --- | --- |
| Plan | Technical plan written (`PROJECT_HANDOFF.docx` Section 7) | Implemented & verified | Product authority: `StudentPulseDes.md`; secondary design ref: `unvibe.md`. |
| Setup | Next.js 16 App Router, TypeScript, Tailwind, PWA, CI, 12 module folders | Implemented & verified | Official Vercel project `studentpulse` (`studentpulse-sooty.vercel.app`) verified pointing to `itsaklrnwybsyjfkdfja` (dev), `NEXT_PUBLIC_INSTITUTION_ID=ebsu` added (Prod + Preview), `NEXT_PUBLIC_SITE_URL` added (Prod), and Git-linked to `PrincewillRf/StudentPulse` (`main`). |
| 1 | Foundation: email login, guest vs student, terms at sign-up, campus chips | Implemented & verified | Live email sign-in/out verified against `studentpulse-dev`. `AuthProvider` re-syncs on route change and focus (`8caf71a`). **Stabilisation:** centralized validated `resolveTrustedOrigin()` in `redirect.ts`. |
| 2 | Core structure: roles, scopes, module switches, audit log, soft-delete rules | Implemented & verified | `0001_core_structure.sql` applied on `studentpulse-dev`. `core_modules.messages` set back to `is_enabled = false` (`2026-12-27 14:34:33+00`). `core_get_role` revoked from `PUBLIC, anon`. |
| 3 | Profiles: home campus, faculty/dept records, level, optional matric, `/me/posts`, `/me/saved` | Implemented & verified | Live profile creation & editing verified on `studentpulse-dev`. `/me/posts`, `/me/saved`, and `SaveButton` wired (`76476bb`). **Stabilisation:** `profiles_merge_*` auth-before-lookup & `bulk_name_cleanup` grant added in proposed `0015`. |
| 4 | Feed: lean post form, audience row, filters, cards | Implemented (not fully verified) | `0003_feed.sql` applied (`feed_public_posts` returns `HTTP 200`, 2 posts on dev). **Stabilisation:** fixed `narrowFacultyName`/`narrowDepartmentName` in `feed-service.ts` and hid `For you` tab from guests in `FeedScreen.tsx`. Pending: live create/filter/edit/delete test. |
| 5 | Comments & reports: nested replies, poster hide, report intake, 3-report auto-hide | Implemented (not fully verified) | `0004_comments_reports.sql` applied (1 comment on dev). **Stabilisation:** proposed `0015` adds missing `core_is_module_enabled('comments')` guard and auto-hide notifications. Pending: live 3-account report test. |
| 5b | Confirm and Dispute on Notice posts | Implemented (not fully verified) | `0005_feed_votes.sql` applied. Pending: live multi-account Confirm/Dispute & disputed-notice test. |
| 6 | Admin console (`/admin`): scoped queue, disputed notices, name renaming/merging | Implemented (not fully verified) | `0006_admin_actions.sql` applied; faculty/department rename verified live. **Stabilisation:** uncommitted `AdminScreen.tsx` / `admin-actions.ts` reset-link error/loading UI preserved & updated to log outcome **after** email send (requires proposed `0015`). |
| 7 | Transport: 6 routes, 7-day fare poll, outlier-resistant calculation, fare complaints | Implemented (not fully verified) | `0007_transport.sql` applied (6 routes, 4 votes, 3 fare complaints on dev). Fare complaint hide/restore wired in `RouteDetailScreen.tsx` AND shared **Complaints** tab on `/admin` & `/moderator` (hidden items show Undo hide / Keep hidden; visible items show Hide / Leave visible). `0019` applied on `studentpulse-dev` (`FOR UPDATE`, `removal_source` protection, author notifications). Pending: live voting/complaint test. |
| Audit | Pre-pilot Permission Audit & Isolation fixes | Implemented (not fully verified) | `0008_audit_fixes.sql` applied on `studentpulse-dev`. Duplicate root `run_all_0001_to_0006.sql` removed. |
| Layout | Responsive tablet & desktop layout (`DesktopSideNav`, `BottomNav`, `max-w-6xl`) | Implemented (not fully verified) | Built & deployed (`ad1a471`). Pending: live visual check at `360px`, `768px`, and `1280px`. |
| 8 | Moderator console (`/moderator`): modules, admins, temp access, audit log, undo, purge | Implemented (not fully verified) | `0009_moderator_actions.sql` applied (fixed `current_role` → `user_role`, `c5a3add`). **Stabilisation:** proposed `0015` prevents double-undoing the same audit log row. Pending: live test of all 5 tabs. |
| 9 | Places & reviews (`/places`, `/places/new`, `/places/[id]`) | Implemented (not fully verified) | `0010_places.sql` applied (1 place on dev). **Stabilisation:** proposed `0015` fixes `places_admin_set_verified` auth-before-lookup leak (`anon` previously received `500 P0002`). Pending: live multi-account review/verify test. |
| 10 | Complaints with optional anonymity (`/complaints`, `/me/complaints`, logged mod lookup) | Implemented (not fully verified) | `0011_complaints.sql` applied (1 complaint on dev). **Stabilisation:** `0015` fixed auth-before-lookup. **Moderation dashboards:** shared **Complaints** tab added on `/admin` & `/moderator` (hidden/visible filter, Undo hide / Keep hidden / Hide / Leave visible); `0019_complaints_moderation_queue.sql` applied on `studentpulse-dev` (scoped `complaints_list_for_moderation()` RPC, anonymous authors masked to `NULL`, admin restore of `admin_hide` rows). Pending: live anonymity/escalation test. |
| 11 | Follow, `"For you"` feed tab, in-app notifications (`/notifications`) | Implemented (not fully verified) | `0012_follow.sql` **is already applied** on `studentpulse-dev` (verified via live probe). **Stabilisation:** proposed `0015` wires `follow_create_notification()` for hidden content & temp-grant limit hits; `For you` hidden from guests. Pending: live follow & notification test. |
| Full Wiring | All 5 report types, escalated complaints, verify button, extended undo/purge, temp-grant request RPC | Implemented (not fully verified) | `0013_admin_mod_full_wiring.sql` applied on `studentpulse-dev`. Pending: live end-to-end test across all 5 report types. |
| Temp Grant UX | Active temp-grant countdown, request history, audited password reset link action | Implemented (not fully verified) | `0014_temp_grant_actions.sql` applied on `studentpulse-dev`. **Verification script created:** `supabase/verify_step14_temp_grant_actions.sql`. **Stabilisation:** splits auth check from post-send audit log (requires proposed `0015`). |
| Security Polish | Auth-before-lookup, `REVOKE ... FROM PUBLIC, anon`, comments module guard, double-undo guard, DB temp-grant enforcement, notifications | **Implemented & DB-verified** | `0015_security_and_notifications_polish.sql` **applied & verified on `studentpulse-dev`** (`verify_step15_security_polish.sql` + `core_get_role` revoke → `0` non-trigger non-helper RPCs callable by `anon`; live REST probes return `401 42501`; guest reads return `200`). Pending full multi-account manual checklist. |
| Messages (**Yarn**) | Lightweight 1-on-1 text chats with 24h auto-wipe (`/messages`, reported-only moderator review) | **Built dormant (OFF)** | Built behind `core_modules.messages` (`is_enabled = false`). Placement wired per owner choice (**Option 4 + inline after author name**): top-header `HeaderYarnSlot` in `AppShell` (keeps 5-tab `BottomNav` intact) + inline `YarnInlineButton` after student author names on all `PostCard` types and `PostDetailView` + `/messages?to=<id>&name=<name>` deep-link (all hidden while OFF). `0020_messages_yarn.sql` applied on `studentpulse-dev` (1 Jan 2027; `studentpulse-live` untouched). Pushed to `main` (`002c2d3`). Update Terms & Privacy Policy before switching ON. |
| Pilot | One-campus controlled pilot (~20 students) | Not started | Blocked on: 15-point multi-account manual testing checklist, seeding 15–20 places per campus, backup moderator + 2FA, NDPA 2023 legal review, `studentpulse.ng` custom domain. |

## 3.2 Migration status summary (`studentpulse-dev`)

| Migration | State on `studentpulse-dev` | Notes |
| --- | --- | --- |
| `0001_core_structure.sql` – `0008_audit_fixes.sql` | Applied (live-probed) | Older files `0001`–`0005`, `0007`, and parts of `0008` are **not idempotent** — never rerun them on dev. |
| `0009_moderator_actions.sql` – `0011_complaints.sql` | Applied (live-probed) | `0010` and `0011` use `DROP POLICY IF EXISTS` (idempotent). |
| `0012_follow.sql` | Applied (live-probed) | Previously listed as pending in older notes; verified present on dev. |
| `0013_admin_mod_full_wiring.sql` | Applied (live-probed) | All 5 report types & escalated complaints RPCs present. |
| `0014_temp_grant_actions.sql` | Applied & verified | Verified via `verify_step14_temp_grant_actions.sql` checks (`SECURITY DEFINER`, `search_path=""`, check constraints); initial `anon` `EXECUTE` closed by `0015`. |
| `0015_security_and_notifications_polish.sql` | **Applied & verified on dev** | Applied to `studentpulse-dev` only (`studentpulse-live` untouched). Verified via `verify_step15_security_polish.sql` + live REST probes (`401 42501` on all sensitive RPCs, `200` on guest reads). |
| `0019_complaints_moderation_queue.sql` | **Applied on dev** | User confirmed applied on `studentpulse-dev` (30 Dec 2026); `studentpulse-live` untouched. Adds scoped `complaints_list_for_moderation()` (hidden + visible general complaints, anonymous authors masked), hardens `complaints_set_visibility()` and `transport_set_fare_complaint_visibility()` (`FOR UPDATE`, `removal_source` protection so admins can only restore `admin_hide` rows, full reversible audit logs with `removed_by`, author notifications on hide/restore). |
| `0020_messages_yarn.sql` | **Applied on dev** | User confirmed applied on `studentpulse-dev` (1 Jan 2027); `studentpulse-live` untouched. Dormant **Yarn** 1-on-1 text chat module (keeps `core_modules.messages.is_enabled = false`). Adds 4 `messages_*` tables, 24h auto-wipe with evidence hold on reported threads, Block + Report, 60/day limit, and moderator-only audited review of reported threads. Other agent's pending migrations renumbered to `0021` (`abuse_rate_limits`) and `0022` (`account_identity_erasure`). |
| `0021_abuse_rate_limits.sql` | **Applied & verified on dev** | User applied 1 Jan 2027; `supabase/verify_0019_0022_one_shot.sql` returned `ok=true` (function `SECURITY DEFINER` + pinned `search_path`, **8/8** `trg_%_rate_%` triggers). DB-enforced rolling-window insert limits on posts/comments/reports/complaints/fare-complaints/reviews; friendly `getRateLimitMessage()` mapping wired into the six create actions. Voting caps remain the stricter `0017` rules. |
| `0022_account_identity_erasure.sql` | **Applied & verified on dev (dormant)** | Same one-shot verified `profiles_prepare_identity_erasure()` definer+pinned and `anon EXECUTE=false`. Safe opt-in full `auth.users` deletion: it reassigns retained content to a "Deleted student" sentinel first because content FKs are `ON DELETE CASCADE`. Activates only when `SUPABASE_SERVICE_ROLE_KEY` + `ACCOUNT_ERASURE_ENABLED=true` + `ACCOUNT_ERASURE_SENTINEL_USER_ID` are set; default self-serve deletion stays anonymise-only. |
| `0023_photo_uploads.sql` | **Applied on dev (user-confirmed 1 Jan 2027; read-only probe)** | Creates `feed-photos` (private) + `places-photos` (public) Storage buckets (1.5 MB, JPEG/PNG/WebP), `feed_post_photos` table with RLS, Storage object policies, and `feed_attach_post_photos()` (authenticated; owner-folder + own-post checks; max 3). Probe: public bucket returns `NoSuchKey` (bucket exists), private bucket hidden from the public route (`NoSuchBucket` expected), `feed_post_photos` anon `401 permission denied`, attach RPC anon `PGRST202`. Pending live authenticated upload + guest-block/signed-URL test. |
| `0024_yarn_read_state_live.sql` | **Applied on dev (user-confirmed 1 Jan 2027; read-only probe)** | Per-thread `messages_thread_reads` table + `messages_mark_thread_read(uuid)`, `messages_thread_unread_counts()`, `messages_unread_total()`; all `SECURITY DEFINER` with pinned `search_path`, module/participant checks, `REVOKE ... FROM PUBLIC, anon` + grant to `authenticated`. Code fails soft (zero badges) until applied. |

> **Migrations `0016`–`0019`:** Applied on **`studentpulse-dev`** (`0016` confirmed 29 Dec 2026; `0017`, `0018`, `verify_0017_0018.sql`, and `0019` confirmed 30 Dec 2026). `studentpulse-live` remains untouched. Stale `supabase/run_all_0001_to_0006.sql` removed.
>
> **Migrations `0020`–`0022`:** All applied on **`studentpulse-dev`** and verified 1 Jan 2027 with `supabase/verify_0019_0022_one_shot.sql` — **all 11 checks `ok=true`** (`0020` Yarn tables + `messages=false`; `0021` 8/8 rate triggers; `0022` erasure function locked from anon; RLS 9/9; public views readable). `studentpulse-live` remains untouched.

## 3.3 Confirmed decisions & open items

**Confirmed:**
- **Official deployment:** `https://studentpulse-sooty.vercel.app` (`studentpulse`). Duplicate `https://student-pulse-pi.vercel.app` (`student-pulse`) retained temporarily until `studentpulse` is verified and Git-linked.
- **Database safety:** Use `studentpulse-dev` (`itsaklrnwybsyjfkdfja`) only. Do NOT modify `studentpulse-live` (`yerzggrcmjrqtcqiytsy`).
- **Messages module:** Remains OFF / disabled in v1.
- **`unvibe.md`:** Secondary design reference behind `StudentPulseDes.md`.
- **Places photos stay visible to guests:** Yes.
- **Retention & privacy:** 30-day retention before moderator purge; account deletion anonymises posts/comments (subject to legal review); moderator viewing of email/matric/anonymous author is permanently audited; author-deleted posts visible 14 days to admins / 21 days to moderators.
- **Security baseline:** Parameterized queries only, RLS everywhere, `SET search_path = ''` on all `SECURITY DEFINER` functions, validated origin allowlist, no secrets in Git.
- **Database portability:** Standard PostgreSQL schema (`core_current_user_id()` wraps `auth.uid()`).

**Still open / pilot-readiness blockers:**
- Complete the 15-point multi-account manual live-testing checklist on `https://studentpulse-sooty.vercel.app`.
- **Supabase Auth advisor note:** Enable **Leaked Password Protection** in Supabase Auth settings (when on a plan that supports it).
- **Known caveat — Freeze admin:** Freezing sets `is_frozen = true` and immediately blocks all admin DB actions via `core_is_active_admin()`, but does **not** revoke Supabase Auth JWT/refresh sessions (student-level access stays valid until session expiry/sign-out).
- **Transport complaint moderation UI:** Wired via `setFareComplaintVisibilityAction()` in `RouteDetailScreen.tsx` (pending live multi-account check).
- **Domain reminder:** Buy and move to **`studentpulse.ng`** (pointed to Vercel `76.76.21.21` or Cloudflare to avoid the `*.vercel.app` ISP timeout in Nigeria).
- Trademark/domain check, pilot campus selection, NDPA 2023 legal review of Terms & Privacy Policy, EBSU crest/motto permission, seed 15–20 places per campus, add a second backup moderator + enable 2FA.
- *(Later)* Decide when to retire duplicate `student-pulse-pi.vercel.app` after `studentpulse-sooty.vercel.app` auto-deploy is verified.
- *(Optional)* Revoke temporary Vercel automation bypass secret under Project Settings → Deployment Protection.

## 3.4 Completed SQL action: disable `messages` in `studentpulse-dev`

Applied on `2026-12-27 14:34:33+00` (`is_enabled = false`):

```sql
UPDATE public.core_modules
SET is_enabled = false,
    updated_at = now()
WHERE id = 'messages';
```

## 3.5 Session log

| Date | Who | What changed | Next |
| --- | --- | --- | --- |
| 17–20 Oct 2026 | Claude (chat) | Design, brief v3, Section 7 technical plan, stack locked. | Start Setup |
| 26 Dec 2026 | Antigravity (Gemini) | Steps 1–11 built, migrations `0001`–`0012` applied on dev, responsive layout, Vercel deployed. | Full wiring & audit |
| 27 Dec 2026 | Antigravity (Gemini) | Applied approved stabilisation sequence on `studentpulse-dev`: disabled `messages` (`is_enabled = false`), verified & Git-linked official Vercel project `studentpulse` (`studentpulse-sooty.vercel.app`, `NEXT_PUBLIC_INSTITUTION_ID=ebsu`, `NEXT_PUBLIC_SITE_URL`), verified `0014`, applied & verified `0015_security_and_notifications_polish.sql` (incl. `core_get_role` revoke from `anon`), kept `studentpulse-live` and duplicate Vercel project untouched. | Complete 15-point manual checklist, seed places, buy `studentpulse.ng`, legal review. |
| 28 Dec 2026 | Antigravity (Gemini) | Phase 2 pushed to `origin/main` (`8e328eb`, `214bd9e`, `911e298`). | Apply & verify `0016` on `studentpulse-dev`. |
| 29 Dec 2026 | Antigravity (Gemini) | User confirmed `0016` applied on `studentpulse-dev`. Phase 3 pushed (`b7f5f08`). Phase 4 completed: 30-min post edit window (trigger + RPC + UI countdown/expiry), voting limits (1 initial + 2 changes/day Africa/Lagos with advisory locks on notice & fare votes + remaining counter UI), frozen Admin console exact notice with zero privileged data fetch, proposed `0017_phase4_business_rules.sql`. | Push Phase 4; apply `0017` on `studentpulse-dev`; proceed to Phase 5. |
| 29 Dec 2026 | Antigravity (Gemini) | Controlled Header & Feed Redesign (`REDESIGN.md`) Phases 0–4 complete: Phase 0–3 (`7c06055`, `3649cb9`, `47a0ea1`, `b6b8403`) verified in headless Chrome (`320`–`1440px` + 8 secondary routes); fixed `FeedScreen.tsx` ESLint `set-state-in-effect` error, desktop filter-bar `64px` alignment, mobile summary CTA wrapping, and `320px` `BottomNav` `Complaints` truncation. `lint` (0 errors), `typecheck`, `test` (110/110), `build` (28/28 routes) green. | Apply `0017` on `studentpulse-dev`; run live multi-account checks; continue `STATUS.md` Phases 5–7. |
| 29 Dec 2026 | Antigravity (Gemini) | Phase 5 (partial, 2 items): audited double-undo race & notification callers; added proposed `0018_phase5_undo_and_notifications.sql` (advisory lock + unique partial index on `undone_log_id`, `removal_source` restore on posts/comments, `FOR UPDATE` in `admin_hide_disputed_notice`, `=` threshold on temp-grant cap), `collectUndoneLogIds` + `Already undone` UI state in `ModeratorScreen.tsx`, and `phase5.test.ts`. | Apply `0017` + `0018` on `studentpulse-dev`; continue remaining Phases 5–7 items. |
| 30 Dec 2026 | AI Studio | Audit hardening pushed (`0cbddcb`): `0017` + `0018` + `verify_0017_0018.sql` applied on `studentpulse-dev`; `/me/complaints` added; `PlaceDetailScreen` HTTPS guard + `44px` polish. UI/UX daylight refactor pushed (`c7178ad`, 29 files): high-contrast tokens, flat `.sp-skeleton` loaders, `OfflineBanner`, transit board UX, `44px+` targets & `12px+` type. | Live visual check on mobile devices & continue Phases 5–7. |
| 30 Dec 2026 | AI Studio | Hidden complaints moderation dashboards: added shared `ComplaintsModerationPanel` (**All / Hidden / Visible** filters, **Undo hide (Restore) / Keep hidden / Hide / Leave visible**) on both `/admin` and `/moderator` **Complaints** tabs (with **Open Audit log & Undo** shortcut on `/moderator`). Added `fetchFareComplaintsForModeration`, `fetchGeneralComplaintsForModeration`, `setComplaintVisibilityAction`, `revalidatePath("/admin")`, and `0019_complaints_moderation_queue.sql` (user confirmed applied on `studentpulse-dev`). Added `complaints-moderation.test.ts`. | Live-verify hidden fare/general complaints + Audit log Undo; decide on dormant `messages` module design. |
| 30 Dec 2026 | AI Studio | Built dormant **Yarn** (`messages`) module kept **OFF** in `core_modules.messages`: added proposed `0020_messages_yarn.sql` (4 tables, 24h auto-wipe + evidence hold on reported threads, Block + Report, 60/24h cap, audited moderator-only reported-thread view), `/messages` route & `YarnScreen`, `ModeratorYarnPanel` in `/moderator` → **Lookup & purge**, README, and `yarn.test.ts`. No nav item added yet pending placement decision. | Deliberate on Yarn nav placement; apply `0020_messages_yarn.sql` on `studentpulse-dev` only; update Terms & Privacy Policy before switching Yarn ON. |
| 30 Dec 2026 | AI Studio | Wired **Yarn** placement (**Option 4 + inline after post author name**, strictly gated on `core_modules.messages.is_enabled = true`): added `YarnHeaderIcon` + `YarnInlineButton` (`YarnEntryPoints.tsx`), `HeaderYarnSlot` in `AppShell` (mobile/tablet/desktop; 5-tab `BottomNav` untouched), inline `Yarn` after author name on all `PostCard` types and `PostDetailView`, and `?to=<id>&name=<name>` deep-linking with SSR message preload in `/messages` (`YarnScreen.tsx`). Updated `yarn.test.ts` and `README.md`. | Apply `0020_messages_yarn.sql` on `studentpulse-dev` only; update Terms & Privacy Policy before switching Yarn ON. |
| 1 Jan 2027 | AI Studio | Pushed `002c2d3` to `origin/main` (37 files: hidden complaints moderation queue + dormant **Yarn** module & Option 4 placement). User confirmed `0020_messages_yarn.sql` applied on **`studentpulse-dev`** (`studentpulse-live` untouched; Yarn kept OFF) and confirmed other agent renumbered pending migrations to **`0021`** & **`0022`**. Updated `STATUS.md` and `messages/README.md`. | Complete live multi-account verification & update Terms/Privacy before switching Yarn ON. |
| 1 Jan 2027 | AI Studio | **Section 3.7 Stage 1 implemented:** `GAP-02` Share/Copy link button (`ShareButton.tsx`, `share-utils.ts`, `share.test.ts`) + OG `generateMetadata` on `/posts/[id]`, `/places/[id]`, `/transport/[slug]`; `GAP-03` signed-in header notifications bell + unread badge (`HeaderNotificationsSlot.tsx` in `AppShell.tsx`); `GAP-08` partial (Skip to main content link + `id="main-content"` in `AppShell.tsx`). | Commit & push Stage 1 to `origin/main` before starting Stage 2 (`GAP-01` photo uploads). |
| 1 Jan 2027 | AI Studio | **Section 3.7 Stage 2 implemented, pushed (`2148d56`) & 0023 applied on dev:** `GAP-01` mobile photo uploads via Supabase Storage (`0023_photo_uploads.sql`, `media-utils.ts`, `media-client.ts`, `PhotoPicker.tsx`, `media.test.ts`) with client-side WebP/JPEG compression, private signed URLs for Feed/Lost photos, and public URLs for Places photos. | Live authenticated upload + private signed-URL/guest-block + public place-photo test pending; then Stage 3 (`GAP-04`). |
| 1 Jan 2027 | OpenCode / Crux | Security & quality pass (uncommitted; parallel AI Studio commits `002c2d3`,`a8db90b` left intact): added CSP + HSTS to `next.config.ts` (preserving `output:"standalone"`), Next 16 refresh-only `src/proxy.ts`, DB rate-limit triggers `0021` and safe sentinel-based account erasure `0022` (both applied & one-shot verified on dev), `supabase/tests/01_security_rls.sql` (26 pgTAP) wired into a manual migration-rehearsal CI, 17 new Vitest tests (**suite 143/143 green**, typecheck/lint/build green), `.gitattributes` LF fix (2 Windows CRLF contract tests), `/logs/` ignored while keeping `logs/trades.csv`, `scripts/check-first-load.mjs` (~263 KB gzip `/` vs 150 KB budget), core `pagination.ts` helper, `StudentPulseDes.md` reconciliation addendum, `PILOT_SECURITY_OPS_RUNBOOK.md`. | Load-more UI for Places/Complaints (reminder scheduled 14:21 WAT); multi-account live checklist; apply `0019`–`0022` to **live** only after pilot hardening; NDPA review, `studentpulse.ng`, MFA + backup mod, seed places. |
| 1 Jan 2027 | OpenCode / Crux | Completed & pushed Stage 2 as `2148d56` (17 files): fixed the single failing contract test by re-merging `getRateLimitMessage` into the Stage-2 `feed-actions.ts` (the copied file had reverted it), made `blob:` + `https://*.supabase.co` explicit in CSP `img-src`; verified typecheck/lint/build and **150/150 tests**; user applied `0023` to dev and a read-only probe confirmed both buckets, the `feed_post_photos` anon deny, and RPC revoke. | Live photo-upload test with a real account (private signed URL vs guest; public place photo); then Stage 3. |
| 1 Jan 2027 | OpenCode / Crux | **Stage 3 / GAP-04 implemented (`0024` pending apply on dev):** Yarn live updates + true unread — `0024_yarn_read_state_live.sql` (read-state table + mark-read/unread-count/total RPCs), polling merge/dedupe in `YarnScreen` (7s open thread, 20s list unread, visibility-aware), mark-read on open, unread pills on thread rows + live header badge (`HeaderYarnSlot`/`YarnHeaderIcon`), SSR initial counts, 11 new tests (**161/161 green**; typecheck/lint/build clean). | Apply `0024` to `studentpulse-dev`; live two-account Yarn + photo-upload tests; then GAP-05 (public mini-profile). |
| 1 Jan 2027 | OpenCode / Crux | **GAP-05 public mini-profile implemented:** new `/users/[id]` page (public-directory fields only — name/EBSU badge/campus/level; no email/matric), campus `FollowButton` with initial follow state + gated `YarnInlineButton`, public-posts list via new `fetchPublicPostsByAuthor` (public view + enrichment), discussion author name in `PostCard` links to the profile; 6 new contract tests (**167/167 green**; typecheck/lint/build clean). User applied `0024` to dev — probe confirms `messages_thread_reads` + all 3 RPCs return `42501` for anon. | Live profile/author-link browser check; two-account Yarn + photo tests; next GAP-06 (service worker/offline). |

## 3.6 Persistent master checklist (Phases 1–7)

### Phase 1 — Reconnaissance & baseline (no standalone Phase 1 report file in repo)
- [x] Prior audit & stabilisation reconciled in Sections 3.1–3.5 (`0001`–`0015` verified on `studentpulse-dev`, `messages` disabled, Vercel `studentpulse-sooty.vercel.app` protected & Git-linked)
- [x] Phase 2 entry baseline captured (clean `main` at `33e0f5a`; `npm run build` failed on `/admin` `Date.now()` under Next.js 16.5.3 Cache Components)
- [ ] **Missing artifact:** No standalone Phase 1 findings report document (from the master prompt) exists in this repository — only Sections 3.1–3.5 above and the 27 Dec 2026 session log.

### Phase 2 — Pushed (`8e328eb`, `214bd9e`, `911e298`); `0016` applied on dev
- [x] Fix Next.js 16.5.3 Cache Components production build (`/admin` `await io()`, `fetchFareBoardSummaries()` empty guard + `await io()`)
- [x] Remove signed-in email from feed bar (`FeedScreen.tsx`)
- [x] Exclude author-deleted / removed posts from My Posts & post detail (`feed-service.ts`, `/me/posts`, `PostDetailView.tsx`, `feed-actions.ts`)
- [x] Fix auth confirmation callback (`code`, `token_hash`, existing session recovery, clear login recovery copy)
- [x] Fix Places reporting UI & safe RPC error mapping (`PlaceDetailScreen.tsx`, `reports-actions.ts`, `ReportDialog.tsx`, `validation.ts`)
- [x] Remove 3-report auto-hide policy (UI + preview store + `0016_phase2_reports_and_cleanup.sql`)
- [x] Add shared grouped `ReportQueueList` and Moderator **Reports** tab (`/moderator` & `/admin`)
- [x] Apply `supabase/migrations/0016_phase2_reports_and_cleanup.sql` on **`studentpulse-dev`** (user confirmed 29 Dec 2026)
- [ ] Live multi-account verification of Phase 2 flows on dev (incl. live Places report failure path)

### Phase 3 — Pushed (`b7f5f08`)
- [x] `/me` profile redesign (collapsed-by-default editing, collapses on save, clean IA hierarchy, email moved to Account settings)
- [x] Move account deletion into protected Danger Zone inside Account settings with `DELETE` confirmation + server-side password reauthentication
- [x] Display-name propagation audit & fix (verified zero snapshot columns; added full layout/path revalidation in `saveProfileAction`; verified anonymous complaints masked)
- [ ] Note: full `auth.users` email row removal still requires server-side admin auth API (`SUPABASE_SERVICE_ROLE_KEY`) + NDPA review
- [ ] Live multi-account verification of profile edit, display-name propagation across older activities, and Danger Zone deletion on `studentpulse-dev`

### Phase 4 — Product business rules (`0017` applied on dev)
- [x] Strict 30-minute post edit deadline (SQL trigger `feed_enforce_edit_window` + RPC `feed_edit_own_post` + UI countdown/expiry lock)
- [x] Voting rules: 1 initial vote + max 2 changes per item per `Africa/Lagos` calendar day (DB advisory locks on `feed_votes` & `transport_votes` + remaining counter UI)
- [x] Frozen Admin console displaying exact message: `Admin console access freezed, Contact relevant authorities for resolution` (zero privileged data fetched or exposed)
- [x] Apply `supabase/migrations/0017_phase4_business_rules.sql` on **`studentpulse-dev`** only (user confirmed 30 Dec 2026; NOT `studentpulse-live`)
- [ ] Live multi-account verification of 30-min edit expiry, vote change caps, and frozen Admin console

### Phase 5 (`0018` applied on dev) & remaining Phases 6–7
- [x] Moderator inspection & undo double-undo race hardening (`0018_phase5_undo_and_notifications.sql`: `pg_advisory_xact_lock`, unique partial index on `undone_log_id`, `removal_source` restore on posts/comments; `ModeratorScreen.tsx`: `Already undone` UI state) — *pending live concurrency check*
- [x] Notification event wiring audit & duplicate prevention (verified 4 live callers: `complaints_set_visibility`, `admin_resolve_report`, `admin_hide_disputed_notice`, `admin_request_temp_privilege`; confirmed `0016` removed obsolete 3-report auto-hide callers; added `FOR UPDATE` in `admin_hide_disputed_notice` and exact `=` cap check in `admin_request_temp_privilege`)
- [x] Audit fixes applied to `0017` (module kill-switches restored + audience/photo 30-min edit guards) and `0018` (disputed-notice type & all-campus scope guard, temp-grant validation, reversible `complaints_admin_escalate`, `resolved_report_ids` reopen on undo, full faculty/dept merge restoration, rollback skips already-undone entries)
- [x] Apply `supabase/migrations/0018_phase5_undo_and_notifications.sql` and run `supabase/verify_0017_0018.sql` on **`studentpulse-dev`** only (user confirmed 30 Dec 2026; NOT `studentpulse-live`)
- [x] Private **My complaints** view added (`/me/complaints`, linked under **My activity** on `/me`, using existing `complaints_read_own_or_mod` RLS)
- [x] Transport fare complaint moderation UI (`transport_set_fare_complaint_visibility()` wired in `RouteDetailScreen.tsx`)
- [x] Place photo `isValidHttpsUrl` render guard + broken-image fallback (`PlaceDetailScreen.tsx`) and `44px` tap-target polish across `/places` and `/complaints`
- [x] High-contrast daylight UI/UX refactor pushed (`c7178ad` — flat `.sp-skeleton` loading views, `OfflineBanner`, transit board UX, `12px+` type, `44px+` tap targets)
- [x] Hidden fare & general complaints visible on `/admin` and `/moderator` **Complaints** tabs with **Undo hide (Restore)**, **Keep hidden**, **Hide**, and **Leave visible** controls; Moderator **Audit log & Undo** shortcut wired (`ComplaintsModerationPanel.tsx`, `complaints-moderation.test.ts`)
- [x] Apply `supabase/migrations/0019_complaints_moderation_queue.sql` on **`studentpulse-dev`** only (user confirmed 30 Dec 2026; NOT `studentpulse-live`)
- [x] Dormant **Yarn** (`messages`) module built OFF by default (`/messages`, `YarnScreen`, `ModeratorYarnPanel`, `yarn.test.ts`; nav link withheld pending placement decision)
- [ ] Apply proposed `supabase/migrations/0020_messages_yarn.sql` on **`studentpulse-dev`** only (NOT `studentpulse-live`) and deliberate on Yarn entry-point placement
- [ ] Update Terms & Privacy Policy before switching **Yarn** ON in `/moderator`
- [ ] MFA and backup Moderator access review
- [ ] Places seed-data quality baseline (15–20 verified/clearly labelled dev places per campus)
- [ ] Live responsive/low-bandwidth testing on low-cost Android devices

## 3.7 Backlog — Identified Gaps & Next Improvements (ready for pickup)

> Actionable backlog from the 1 Jan 2027 codebase review. Check next free migration number past 0024 (0023 photo uploads, 0024 Yarn read-state) before adding SQL. Keep Yarn OFF in production until GAP-10 legal/live checks are done.

| ID | Priority | Category | Area / target files | Gap & concrete implementation notes |
| --- | --- | --- | --- | --- |
| GAP-01 | P1 | Functionality | Feed & Places photo uploads (0023_photo_uploads.sql, media-utils.ts, media-client.ts, PhotoPicker.tsx, media.test.ts, PostComposer.tsx, PostCard.tsx, PostDetailView.tsx, AddPlaceForm.tsx) | **Stage 2 implemented, pushed (`2148d56`) and 0023 applied on dev (1 Jan 2027); live upload test pending.** Mobile JPEG/PNG/WebP picker with client-side compression (EXIF-stripping), 1.5 MB limit, private signed URLs for Feed/Lost photos (hidden from guests), and public URLs for Places photos. |
| GAP-02 | P1 | Functionality | Share / Copy link (ShareButton.tsx, share-utils.ts, share.test.ts, PostCard.tsx, PostDetailView.tsx, PlaceDetailScreen.tsx, RouteDetailScreen.tsx, /posts/[id], /places/[id], /transport/[slug]) | **Stage 1 implemented.** One-tap navigator.share + clipboard fallback + inline confirmation + dynamic OpenGraph metadata for WhatsApp previews. |
| GAP-03 | P1 | UI/UX | Header notifications bell (HeaderNotificationsSlot.tsx, AppShell.tsx, follow-service.ts) | **Stage 1 implemented.** Signed-in 44px bell icon + unread count badge (9+ cap) beside HeaderYarnSlot (5-tab BottomNav intact). |
| GAP-04 | P1 | Functionality | Yarn live updates & unread state (`0024_yarn_read_state_live.sql`, `YarnScreen.tsx`, `HeaderYarnSlot.tsx`, `YarnEntryPoints.tsx`, `messages-*.ts`) | **Stage 3 implemented (pushed `df83b50`; `0024` applied on dev 1 Jan 2027):** lightweight polling (no Realtime dependency): 7s open-thread refresh with merge/dedupe, 20s per-thread unread refresh, 30s header badge, all paused when tab hidden / module OFF / guest; `messages_thread_reads.last_read_at` + mark-read/unread-count/total RPCs; unread pills on thread rows and a live header badge; server-rendered initial counts. Live two-account test pending. |
| GAP-05 | P2 | UI/UX | Public student mini-profile (`/users/[id]`, `profiles/`, `feed/`) | **Implemented (pushed in this session):** `/users/[id]` shows only `profiles_public_directory` fields (display name, EBSU badge, campus, level — the view intentionally withholds faculty/dept, email and matric), a campus `FollowButton` (initial state from follow sets) + gated `YarnInlineButton`, and the author's public posts via `fetchPublicPostsByAuthor`; discussion author names in `PostCard` link to the profile. Deleted accounts render an anonymised state. 6 contract tests. |
| GAP-06 | P2 | Functionality | Service worker & offline cache (public/sw.js, manifest.ts, OfflineBanner) | Add minimal app-shell caching and Android installability; never cache private/auth API payloads. |
| GAP-07 | P2 | Functionality | Web Push / email opt-in (follow_notifications, /me preferences) | Optional opt-in push or digest alerts after GAP-03 and pilot feedback. |
| GAP-08 | P2 | UI/UX & A11y | Shell, Feed & Yarn polish (AppShell.tsx, FeedScreen.tsx, YarnScreen.tsx) | **Skip-to-content link + id="main-content" done in Stage 1.** Remaining: verify 360px Yarn on low-end Android, consider subtle mobile New post trigger and clearer empty states. |
| GAP-09 | P3 | UI/UX | Optional dark/dim reading mode (globals.css, /me preference) | Keep daylight default; add optional dim/dark toggle via semantic CSS tokens only. |
| GAP-10 | P1 | Pilot / Ops | Launch & security checklist (Supabase, Vercel, legal, content) | Full multi-account live QA (360/768/1280px), apply & verify 0019-0022 on studentpulse-live (optional pg_cron for messages_purge_expired), seed 15-20 verified Places per campus, move to studentpulse.ng, backup moderator + 2FA, leaked-password protection, confirm full auth.users deletion path, NDPA 2023 legal review of /terms and /privacy. |
