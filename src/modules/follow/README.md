# Module: `follow`

> **Status:** Implemented — not fully live-verified (`0012_follow.sql` and `0015` applied on `studentpulse-dev`). **Stabilisation (27 Dec 2026):** internal `follow_create_notification()` wired for auto-hidden/admin-hidden content and temp-grant limits; `For you` tab is hidden from guests. **Section 3.7 Stage 1 (GAP-03):** added `HeaderNotificationsSlot` bell + unread badge in the persistent app header (`AppShell`). Pending live follow & notification testing.

## What it does
- Logged-in students can follow or unfollow **departments**, **levels** (`100L–500L`), **campuses**, **places**, and **posts** — **never individual students** (enforced by a Postgres `CHECK` constraint).
- Powers the live **“For you”** tab on the Feed (`/`) using `fetchMyFollowLookupSets()` + `matchesForYouPost()`.
- Persistent header bell (`HeaderNotificationsSlot`) displays an unread count badge (capped at `9+`) for signed-in users linking to `/notifications`.
- In-app **Following & notifications** screen (`/notifications`) linked from `/me` and the header bell; supports marking single or all notifications as read.
- Reusable **`FollowButton`** (optimistic toggle with rollback; guest login prompt) wired into **Post detail (`/posts/[id]`)** and **Place detail (`/places/[id]`)**.

## Files in this module
- `types.ts` — `FOLLOW_TARGET_TYPES`, `FollowRecord`, `NotificationRecord`, `FollowLookupSets`.
- `follow-utils.ts` — target validation, lookup-set builder, `matchesForYouPost()`, unread counter, safe relative link validator.
- `follow-service.ts` — parameterized reads (`follow_follows`, `follow_notifications`, unread count).
- `follow-actions.ts` — Server Actions calling `follow_toggle`, `follow_mark_notification_read`, and `follow_mark_all_notifications_read`.
- `preview-store.ts` — sample data used solely when `.env.local` is absent.
- `components/` — `FollowButton`, `NotificationsScreen`, `HeaderNotificationsSlot`.
- `step11.test.ts` — Vitest unit tests.

## Data it owns
- `follow_follows` (unique per `user_id`, `target_type`, `target_id`)
- `follow_notifications` (`link_path` restricted to relative `/...` paths)

## Contract
- **Offers other modules:** `fetchMyFollowLookupSets()`, `fetchIsFollowingTarget()`, `fetchUnreadNotificationCount()`, `hasAnyFeedFollows()`, `matchesForYouPost()`, `FollowButton`, `NotificationsScreen`, `HeaderNotificationsSlot`. In SQL: `follow_create_notification()` (internal server/RPC use only).
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_module_enabled('follow')`, `CAMPUSES`, `useAuth()`), `profiles` (`fetchActiveDepartments()`).
- **Tables owned:** `follow_follows`, `follow_notifications`.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Students, Admins, Moderators (own follows and notifications only). Guests have no follows or notifications.

## Security & isolation notes
- RLS enabled on both tables (`SELECT` strictly own row only); direct `INSERT`/`UPDATE`/`DELETE` revoked.
- `follow_create_notification()` is revoked from `PUBLIC`, `anon`, and `authenticated` so users cannot spam fake notifications.
- `link_path` validates `^/[^/]` in both SQL and TypeScript to prevent open redirects or `javascript:` URLs.

## How to extend
Keep new follow/notification logic, UI components, data helpers, and Vitest tests inside `src/modules/follow/`. Update this README and contract whenever behavior or interfaces change.
