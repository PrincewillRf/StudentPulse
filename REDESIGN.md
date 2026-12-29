# StudentPulse — Controlled Header & Feed Redesign

Branch: `redesign/header-feed` (merged/pushed on `main`).
Phase: **4 complete (Verification, lint, responsive audit & polish done — live Supabase multi-account checks still pending).**

## 1. Files in Scope

- **Tokens, shell, header, nav:** `src/app/globals.css`, `src/app/layout.tsx`, `src/app/manifest.ts`, `src/modules/core/config.ts`, `src/modules/core/components/AppShell.tsx`, `src/modules/core/components/BrandHeader.tsx`, `src/modules/core/components/BottomNav.tsx`
- **Motto destinations:** `src/app/about/page.tsx`, `src/app/signup/page.tsx`
- **Standalone `BrandHeader` pages (regression check):** `/login`, `/forgot-password`, `/reset-password`, `/privacy`, `/terms`
- **`AppShell` routes (16, regression check):** `/`, `/admin`, `/complaints`, `/me`, `/me/posts`, `/me/saved`, `/moderator`, `/new-post`, `/notifications`, `/places`, `/places/[id]`, `/places/new`, `/posts/[id]`, `/posts/[id]/thread/[commentId]`, `/transport`, `/transport/[slug]`
- **Feed:** `src/app/page.tsx`, `src/modules/feed/types.ts`, `src/modules/feed/feed-service.ts`, `src/modules/feed/feed-utils.ts`, `src/modules/feed/components/FeedScreen.tsx`, `src/modules/feed/components/PostCard.tsx`, `src/modules/feed/components/NoticeVoteBar.tsx`, `src/modules/feed/components/PostComposer.tsx` (preview caller), `src/modules/feed/preview-store.ts`, `src/modules/feed/step4.test.ts`
- **Comments read contract:** `src/modules/comments/comments-service.ts` (batched reply-count helper so `feed` never queries `comments_comments` directly)
- **RLS/SQL inspected (read-only):** `0002_profiles.sql` (`profiles_public_directory`), `0003_feed.sql` (`feed_posts`, `feed_public_posts`, `feed_post_audiences`, indexes), `0004_comments_reports.sql` (`comments_comments`, RLS, indexes), `0005_feed_votes.sql` (`feed_votes`, RLS)

## 2. Current Architecture & Data Facts

- **Stack:** Next.js 16.5.3 (App Router, `use(io())`), React 19.3, TypeScript 5, Tailwind CSS v4, Supabase SSR, Vitest.
- **Feed query (`fetchFeedPosts`):** Reads `feed_public_posts` (`security_invoker = true`, masks `lost_contact` for guests), filters `removed_at IS NULL` and `is_hidden_by_reports = false`, already orders `created_at DESC`, hard limit `50`.
  - **Missing secondary sort:** Add `.order("id", { ascending: false })` for deterministic tie-breaking.
  - **Random order cause:** `FeedScreen.tsx` runs `shuffleRecentPosts()` client-side, shuffling posts within 48h.
  - **Pagination gap:** No cursor/offset pagination exists yet (`src/app/page.tsx` fetches 50 rows; filters run client-side).
- **Schema reality (no schema/RLS changes allowed):**
  - `feed_posts` has **no `title`**, **no `is_pinned`**, and post types are `'notice' | 'event' | 'deal' | 'lost' | 'other'` (no `'discussion'` type; `'other'` serves as general community/discussion posts).
  - `profiles_public_directory` exposes only `user_id`, `institution_id`, `display_name` (or `'Deleted student'`), `has_ebsu_badge`, `home_campus_id`, `level` — granted `SELECT` to `anon, authenticated`. Zero emails or matric numbers exposed.
  - `comments_comments` RLS allows `SELECT` by `anon, authenticated` when `removed_at IS NULL AND is_hidden_by_reports = false`. `comments-service.ts` currently only exports `fetchCommentsForPost(postId)` (single post).
  - Disputed notice rule (`votes-utils.ts`): `total >= 5 && disputes >= 3 && disputes >= confirms`. Preserve intact.
  - `src/app/page.tsx` calls `fetchFareRangeSummary()` solely for the header Today strip.
- **Module boundary:** `comments` owns `comments_comments`; `feed` owns `feed_posts` / `feed_votes`; `profiles` exposes `fetchPublicDisplayNames()`.

## 3. Inconsistencies & UX Issues Found

1. **Stacked chrome on mobile:** `BrandHeader` (60px+) + Today strip + campus tabs + `New post` bar consumes ~190px before the first post.
2. **Shield crest & motto in header:** `BrandHeader` shows a shield SVG ("placeholder emblem until permission is granted for the real EBSU crest") and motto (`Excellence Through Hardwork`), implying institutional affiliation.
3. **Stats strip noise:** Always prints `Today: 0 notices · 0 events · Fares: not enough votes yet`.
4. **Identical feed cards:** `notice`, `event`, `deal`, `lost`, and `other` share one flat template; `authorName` is already fetched but never displayed; `"Other"` label is shown; no reply count shown.
5. **Typography & measure:** Body text is `15px` (`globals.css`, `PostCard`); `AppShell` (`max-w-6xl` + `w-60` sidebar) stretches the feed to ~900px wide on 1440px screens instead of a readable ~640–680px column.
6. **PWA manifest & icons:** `manifest.ts` still references placeholder crest icons (`/icon-192.png`, `/icon-512.png`).

## 4. Design Tokens (Refined Blue + Green, Campus-Editorial)

| Token | Value | Role |
|---|---|---|
| `--bg` | `#ffffff` | Primary surface |
| `--surface-muted` | `#f6f7fa` | Subtle editorial container / summary |
| `--surface-info` | `#eef0f7` | Quiet hover/info tint |
| `--surface-notice` | `#fdf6f5` | Soft tint for unverified/disputed notice framing |
| `--line` / `--line-strong` | `#e2e5ec` / `#c9cfd9` | Hairline dividers & control borders |
| `--text` / `--text-soft` | `#161922` / `#525968` | Body & secondary text (AA+ contrast) |
| `--brand-primary` / `-hover` | `#262c6b` / `#1d2256` | Refined deep academic blue (CTAs, focus) |
| `--brand-accent` | `#2d7f66` | Refined sea green (active rail, live dot) |
| `--brand-accent-tint` / `-text` | `#e6f3ee` / `#1b5e4a` | Active nav/filter surface & AA+ text |
| `--status-verified` | `#1b5e4a` | Confirmed/verified (always paired with word) |
| `--status-pending` | `#8a5300` | Disputed / caution (amber, paired with word) |
| `--status-urgent` | `#a8241c` | Notice label accent (paired with word) |
| Campus dots | Existing 4 vars | Permsite `#7f55c9`, Ishieke `#d85a30`, Presco `#c98a12`, CAS `#d4537e` |

- **Fonts (system only):** Wordmark `Georgia, "Times New Roman", Times, serif`; UI/body system sans stack.
- **Scale:** Wordmark `18px–20px` bold; Page heading `20px–22px`; Body `16px` / `1.55`; Meta/labels `13px` / `1.4` (`12px` floor only where compact).
- **Targets & shape:** `44px+` minimum tap targets, `8px` controls, `12px` callouts, flat `1px` borders, no drop shadows on feed items.

## 5. Responsive Wireframes

**Mobile (320px–767px)**
```
+------------------------------+
| [Mark] StudentPulse   [+Post]|  ~56px compact header (no motto)
+------------------------------+
| 2 notices · 1 event (if > 0) |  compact summary (omitted if 0/0)
+------------------------------+
| All  My campus  For you... |~|  scrollable tabs + filter icon
+------------------------------+
| [Notice] · Permsite    12m   |  Notice: left accent rule + status
| Body text (16px)...          |  + Confirm / Dispute (>=44px)
| [Unverified / Disputed]      |
+------------------------------+
| Chidi E. · All campuses  1h  |  Discussion ("other", label hidden)
| Body text (16px)...          |
| 4 replies                    |
+------------------------------+
| Feed Places Transp Compl Me  |  fixed BottomNav (56px, unchanged)
+------------------------------+
```

**Tablet (768px–1023px)**
```
+------------+----------------------------------------+
| [Mark]     | Feed controls (aligned tabs + [+Post]) |
| StudentP.  +----------------------------------------+
|            |      Centred feed col (<= 680px)       |
| Feed       |   compact summary (only when > 0)      |
| Places     |   typed post items (editorial spacing) |
| Transport  |                                        |
| Complaints |                                        |
| Me         |                                        |
+------------+----------------------------------------+
```

**Desktop (1024px–1440px+)**
```
+--------------+-------------------------------+---------------+
| [Mark]       | Aligned tabs + filter [+Post] | Optional quiet|
| StudentPulse +-------------------------------+ right margin  |
|              | Readable feed column          | (whitespace;  |
| Feed         | (max-w-[680px], centred)      | no fake stats |
| Places       | - Notice editorial block      | or clutter)   |
| Transport    | - Discussion entry            |               |
| Complaints   | - Event / Deal / Lost rows    |               |
| Me           | - Load more pagination        |               |
+--------------+-------------------------------+---------------+
```

## 6. Three Logo Concepts (No Shield, No EBSU Crest)

### Option A — Noticeboard Fold
- **Description:** Rounded square outline holding a single folded corner sheet with two minimal horizontal lines.
- **Rationale:** Directly evokes a pinned campus noticeboard; calm, civic, non-institutional.
- **Small-size & mono:** Crisp down to 20px; single-color stroke works on light/dark or print.
- **SVG sketch:**
```svg
<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
  <rect x="4" y="4" width="20" height="20" rx="4" stroke="#262c6b" stroke-width="2"/>
  <path d="M18 4v6h6" stroke="#262c6b" stroke-width="2"/>
  <line x1="8" y1="14" x2="17" y2="14" stroke="#2d7f66" stroke-width="2" stroke-linecap="round"/>
  <line x1="8" y1="18.5" x2="14" y2="18.5" stroke="#262c6b" stroke-width="2" stroke-linecap="round"/>
</svg>
```

### Option B — Editorial Masthead "SP" Pillar
- **Description:** Minimal geometric vertical column (`S` stem/rule) paired with a crisp green pulse period dot beside the serif wordmark.
- **Rationale:** Feels like an independent student newspaper masthead; very restrained beside Georgia serif.
- **Small-size & mono:** Strong at 16px–24px; reads well in pure `#161922` black.
- **SVG sketch:**
```svg
<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
  <rect x="3" y="3" width="22" height="22" rx="6" fill="#262c6b"/>
  <path d="M9.5 10.5c0-1.6 1.5-2.5 3.6-2.5 1.8 0 3.2.7 3.7 1.8M9.3 17.7c.5 1.3 2 2.3 4 2.3 2.2 0 3.8-1 3.8-2.6 0-1.7-1.6-2.2-3.9-2.8-2.2-.5-3.7-1.2-3.7-2.8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
  <circle cx="20.5" cy="19.5" r="2" fill="#5fb197"/>
</svg>
```

### Option C — Ledger Lines & Pulse Dot *(Recommended)*
- **Description:** Three staggered horizontal notice lines (like an active noticeboard index) with a live sea-green pulse dot on the top line — bare mark, no crest box or shield.
- **Rationale:** Zero institutional/crest ambiguity, ties "StudentPulse" + "noticeboard" together visually, scales cleanly inside a 56px header.
- **Small-size & mono:** Maximum legibility at 16px, 24px, and 512px; works in one color (`currentColor`).
- **SVG sketch:**
```svg
<svg width="28" height="28" viewBox="0 0 28 28" fill="none">
  <circle cx="6.5" cy="8" r="2.75" fill="#2d7f66"/>
  <line x1="12.5" y1="8" x2="23.5" y2="8" stroke="#262c6b" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="4.5" y1="14.5" x2="23.5" y2="14.5" stroke="#262c6b" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="4.5" y1="21" x2="17" y2="21" stroke="#262c6b" stroke-width="2.5" stroke-linecap="round"/>
</svg>
```

## 7. Risks, Constraints & Decisions Needed

1. **No test DB / Supabase env here:** Live RLS, query ordering tie-breaks, real comment counts, and live voting cannot be executed against production (no test writes allowed). Local checks will cover typecheck, build, unit tests, and preview-mode visual verification.
2. **Batch reply counts without schema changes:** Selecting raw `post_id` rows from `comments_comments` via `.in("post_id", postIds)` avoids N+1 and needs zero migrations, **but** hits PostgREST's default 1000-row cap if the visible page has >1000 comments total (silent undercount risk). Recommend proceeding with this read helper now and flagging an optional aggregate RPC/view for a future owner-approved migration. Also confirm: should `hidden_by_poster = true` comments be excluded from feed reply counts? (Recommended: yes, matching visible comments.)
3. **No `title` / `is_pinned` / `discussion` columns:** UI will not invent titles or pinned state. General `other` posts render with the `"Discussion"` editorial layout while hiding the `"Other"` label and preserving `type: "other"` in data.
4. **Pagination + filters:** Current `fetchFeedPosts(50)` filters client-side. Phase 2 should add server-side query params (campus/faculty/dept/search + keyset cursor `created_at, id`) so pagination stays exact — or if owner wants to keep URL-stateless client state, use a `"Load more"` server action passing current filters + cursor.
5. **Existing test:** `src/modules/feed/step4.test.ts` tests `shuffleRecentPosts`; Phase 2 will stop using it in the feed and update tests accordingly.
6. **PWA PNG icons:** `/icon-192.png` and `/icon-512.png` are static assets outside SVG header mark scope; keep untouched unless requested.

## 8. Execution Order

- **Phase 0 (Done):** Audit, wireframes, 3 logo concepts, risks -> `REDESIGN.md` (`7c06055`).
- **Phase 1 (Done):** Design tokens (`globals.css`), custom Logo B geometric `S` masthead mark (`BrandHeader.tsx`), motto moved to `/about` & `/signup`, compact ~56px mobile header, responsive tablet top nav + centred column (`md`), desktop sidebar (`lg+`), `layout.tsx`/`manifest.ts` updated (`3649cb9`).
- **Phase 2 (Done, pushed `47a0ea1`):** Feed data layer — removed client shuffling (`shuffleRecentPosts`), added DB `created_at DESC, id DESC` ordering (`fetchFeedPostsPage`, `fetchMyPosts`), keyset cursor pagination + `"Load more posts"`, server-side campus/faculty/dept/search filtering via `loadFeedPostsPageAction`, removed `fetchFareRangeSummary` from home route, updated `step4.test.ts`. **Reply counts omitted** (see migration note below).
- **Phase 3 (Done, pushed `b6b8403`):** Distinct campus-editorial feed layouts in `PostCard.tsx` (`notice` left accent rule + soft notice/disputed tint + Confirm/Dispute, `event` bulletin date/time/venue strip, `deal` green-labelled listing + location, `lost`/`found` utility alert strip + location + real author, `other` discussion hiding `"Other"` label + leading real author), `NoticeVoteBar.tsx` outdoor-readable `13px` polish, `FeedScreen.tsx` aligned campus filter bar + `New post` CTA (`sm+`), compact summary strip (counts only `> 0`, no fares, honest `(loaded)` suffix when paginated), centred `max-w-[680px]` editorial column.
- **Phase 4 (Done):** Verified in headless Chrome across `320`, `390`, `768`, `1024`, `1440px` plus `/about`, `/signup`, `/login`, `/places`, `/transport`, `/complaints`, `/me`, `/new-post`; fixed ESLint error, `320px` `BottomNav` label truncation, `64px` desktop header/filter alignment, and mobile summary CTA wrapping. All checks green (`lint`: 0 errors / 1 pre-existing `<img>` warning, `typecheck`: 0 errors, `test`: 110/110, `build`: 28/28 routes).

## 9. Phase Log

- **Phase 0 (`7c06055`):** Audited core/feed/comments/RLS files, saved `REDESIGN.md`.
- **Phase 1 (`3649cb9`, pushed):** Refined blue/green tokens (`16px` body), custom geometric Logo B (`BrandMark`), motto moved to `/about` & `/signup`, ~56px mobile header, tablet top nav + centred column (`md`–`lg`), desktop sidebar (`lg+`), `320px`-safe `BottomNav`. Created `StudentPulse` project + attached `PrincewillRf/StudentPulse` repo to enable pushes.
- **Phase 2 (`47a0ea1`, pushed):** Implemented `fetchFeedPostsPage` (`created_at DESC, id DESC` + validated keyset cursor + server-side filters), `loadFeedPostsPageAction`, `sortFeedPostsNewestFirst`, `isValidFeedCursor`, removed `shuffleRecentPosts` and `fetchFareRangeSummary` from home feed, added `Load more posts` button, safe authors via `profiles_public_directory`. **Reply counts omitted:** accurate counts excluding `hidden_by_poster = true` beyond PostgREST's 1000-row cap need a migration (`comments_get_reply_counts(p_post_ids uuid[])` `SECURITY INVOKER` `GROUP BY post_id` RPC).
- **Phase 3 (`b6b8403`, pushed):** Distinct `PostCard` layouts per type (no invented titles/authors/counts; `"Other"` label hidden visually while preserving `type: "other"`), `NoticeVoteBar` `13px` contrast polish, aligned `FeedScreen` controls + `New post` CTA + `680px` centred editorial column.
- **Phase 4 (Done):** Headless Chrome verification (0 console errors, 0 horizontal overflow across `320`/`390`/`768`/`1024`/`1440px` and 8 secondary routes, 0 sub-44px tap targets on `/`, `/about`, `/login`, `/transport`, `/me`, `/new-post`). Fixes applied:
  1. `FeedScreen.tsx`: replaced synchronous `setState` in `useEffect` (`react-hooks/set-state-in-effect` error) with `queryKey`-scoped state and stable `EMPTY_POSTS` fallback.
  2. `FeedScreen.tsx`: aligned filter bar height (`sm:min-h-[63px]` + `items-stretch` tabs) with the `64px` desktop sidebar header so `New post` has breathing room and the horizontal border rule aligns seamlessly across desktop.
  3. `FeedScreen.tsx`: kept mobile `New post` CTA right-aligned on the summary row (no wrap), cutting `firstPostTop` from `212px` to `184px` (`320px`) / `167px` (`390px`).
  4. `BottomNav.tsx`: tightened sub-`360px` label styling so `Complaints` renders fully without truncation at `320px`.
  - **Pre-existing items noted (outside header/feed scope):** `/places` filter chips (`38px`), `/complaints` selects/Report buttons (`40px`/`36px`), `PlaceDetailScreen.tsx:199` `<img>` ESLint warning, and live Supabase verification (reply-count RPC migration, live keyset pagination, live disputed-notice card border sync; in preview mode `NoticeVoteBar` reads `studentpulse_preview_notice_votes_v1` while `PostCard` reads post DTO counts).
- **Post-redesign (`STATUS.md` Phase 5, partial):** Completed double-undo race hardening + notification dedup audit (`0018_phase5_undo_and_notifications.sql`, `ModeratorScreen.tsx` `Already undone` state, `phase5.test.ts`); `0017` & `0018` pending application on `studentpulse-dev`.
