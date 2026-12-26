# Module: `feed`

> **Status:** Step 4 (Feed) built. Run `supabase/migrations/0003_feed.sql` in your **dev** Supabase SQL Editor after Steps 2 and 3. Confirm/Dispute voting arrives in Step 5b.

## What it does
- Compact flat post cards (small campus dot + plain-text name, post type with `Notice` in red `#B4261E`, post age with no auto-expire, optional one-line narrowed audience, **no filled pills**).
- Notice disclaimer: `"Unverified · confirm with your department"`.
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
- `components/` — `PostCard`, `FeedScreen`, `PostComposer`, `PostDetailView`.
- `step4.test.ts` — Vitest unit tests.

## Data it owns
- `feed_posts`
- `feed_post_audiences`
- Safe view: `feed_public_posts` (masks `lost_contact` for guests).
- Planned for Step 5b: `feed_votes` (Confirm and Dispute on Notice posts).

## Contract
- **Offers other modules:** `fetchFeedPosts()`, `fetchFeedPostById()`, `FeedScreen`, `PostCard`, `PostComposer`, `PostDetailView`. In SQL: `feed_public_posts`, `feed_create_post(...)`, `feed_delete_own_post(...)`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_campuses`, `useAuth()`), `profiles` (`fetchPublicDisplayNames()`, `fetchMyHomeCampusId()`, `fetchActiveFaculties()`, `fetchActiveDepartments()`).
- **Tables owned:** `feed_posts`, `feed_post_audiences`.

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
