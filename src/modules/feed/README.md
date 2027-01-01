# Module: `feed`

> **Status:** Implemented — not fully live-verified (`0003_feed.sql` and `0005_feed_votes.sql` applied on `studentpulse-dev`). **Stabilisation (27 Dec 2026):** fixed `narrowFacultyName`/`narrowDepartmentName` lookups in `feed-service.ts` and hid the `For you` tab from guests in `FeedScreen.tsx`. **Section 3.7 Stage 2 (GAP-01, pending push & `0023_photo_uploads.sql`):** added mobile photo uploads (max 3, client-side compressed) stored in private `feed-photos` bucket and hydrated as short-lived signed URLs for signed-in users only (guests still see placeholder). Pending multi-account live testing.

## What it does
- Compact flat post cards (small campus dot + plain-text name, post type with `Notice` in red `#B4261E`, post age with no auto-expire, optional one-line narrowed audience, **no filled pills**).
- Notice disclaimer & Confirm/Dispute voting (Step 5b): quiet outline buttons (`Confirm` / `Dispute`, ≥44px tall) with instant optimistic updates and rollback on server refusal. Turns amber `"Disputed · check with your department"` immediately when **≥5 total votes, ≥3 disputes, and disputes ≥ confirms**. Requires login and a home campus in the post's audience (or `"Set your home campus to vote"` link); poster cannot vote on their own post.
- Report sits inside the post's **More** (`⋯`) menu on the detail screen so the action row stays light.
- One-line `"Today"` bar: notices count, events count, fare range placeholder (`Fares: Step 7`).
- Campus tabs: `All` (always default, never remembers last tab), `My campus` (when home campus set), `For you` (placeholder until Step 11), `Permsite`, `Ishieke`, `Presco`, `CAS`, plus a filter icon for faculty/department/search filtering.
- Recent-post shuffling across all campuses within a 48h window.
- Lean posting flow (`Notice`, `Event`, `Deal`, `Lost`, `Other`), 500-char counter, Event fields, Lost/Found fields (contact masked from guests), optional `"Where"` row separate from `"For:"` audience sheet (All / My campus / pick campuses + faculty/department/levels 100–500), no source field, optional Preview card, and `"Posted"` success screen.
- Authors can **edit or soft-delete** their own posts (author-deleted posts remain visible to **admins for 14 days** and **moderators for 21 days**, enforced directly in RLS).
- Interactive local preview mode when `.env.local` is absent.

## Files in this module
- `types.ts` — `FeedPost`, `PostType`, `LostKind`, `CreatePostInput`, `FeedFilter`.
- `validation.ts` — client + server checks (500-char limit, Event date, Lost kind, audience required).
- `feed-utils.ts` — age formatter, narrowed line formatter, visibility summary, deterministic recent shuffle, filtering, Today counts.
- `feed-service.ts` — parameterized server-side reads from `feed_public_posts` + `feed_post_audiences`.
- `feed-actions.ts` — Server Actions for creating, editing, and soft-deleting own posts.
- `preview-store.ts` — browser-only sample posts used solely when `.env.local` is absent.
- `votes-utils.ts` — pure Confirm/Dispute threshold, eligibility, and optimistic update helpers.
- `preview-votes-store.ts` — browser-only sample Notice votes used solely when `.env.local` is absent.
- `components/` — `PostCard`, `FeedScreen`, `PostComposer`, `PostDetailView`, `NoticeVoteBar`.
- `step4.test.ts` / `step5b.test.ts` — Vitest unit tests.

## Data it owns
- `feed_posts`
- `feed_post_audiences`
- `feed_post_photos` (proposed in `0023_photo_uploads.sql`, private to authenticated users)
- `feed_votes` (unique per `post_id` + `user_id`; individual votes private)
- Safe views: `feed_public_posts` (masks `lost_contact` for guests), `feed_notice_vote_counts` (aggregate counts + `is_disputed`).

## Contract
- **Offers other modules:** `fetchFeedPosts()`, `fetchFeedPostById()`, `fetchDisputedNotices()` (for Step 6 Admin queue, separate from abuse reports), `FeedScreen`, `PostCard`, `FeedPhotoGrid`, `PostComposer`, `PostDetailView`, `NoticeVoteBar`. In SQL: `feed_public_posts`, `feed_notice_vote_counts`, `feed_create_post(...)`, `feed_attach_post_photos(...)`, `feed_delete_own_post(...)`, `feed_cast_notice_vote(...)`, `feed_list_disputed_notices()`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_campuses`, `useAuth()`, `PhotoPicker`, `media-utils.ts`, `media-client.ts`), `profiles` (`fetchPublicDisplayNames()`, `fetchMyHomeCampusId()`, `fetchActiveFaculties()`, `fetchActiveDepartments()`).
- **Tables owned:** `feed_posts`, `feed_post_audiences`, `feed_post_photos`, `feed_votes`.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
- **Guests:** Read published posts (no `lost_contact`, no photos — shows `"Log in to view photo"` placeholder).
- **Students:** Read, create, edit own, and soft-delete own posts.
- **Admins:** Read scoped posts + author-deleted posts for **14 days** + hidden posts in scope (hide/restore UI in Step 6).
- **Moderators:** Read all posts + author-deleted posts for **21 days** + all hidden posts.

## Security & isolation notes
- RLS is enabled on both `feed_*` tables; hard `DELETE` is revoked for `anon` and `authenticated`.
- `lost_contact` is masked to `NULL` for guests inside the `feed_public_posts` SQL view as well as in the UI.
- All `SECURITY DEFINER` RPCs pin `SET search_path = ''` and use parameterized arguments only.

## How to extend
Keep new feed logic, UI components, data access helpers, and Vitest tests inside `src/modules/feed/`. Update this README and contract whenever behavior or interfaces change.
