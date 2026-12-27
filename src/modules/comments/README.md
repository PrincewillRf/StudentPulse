# Module: `comments`

> **Status:** Implemented — not fully live-verified (`0004_comments_reports.sql` and `0015_security_and_notifications_polish.sql` applied on `studentpulse-dev`). **Stabilisation (27 Dec 2026):** `comments_toggle_hide_by_poster` and `comments_delete_own` enforce `core_is_module_enabled('comments')`. Pending 3-account live report testing.

## What it does
- Two-level nested replies: top-level comments (`depth = 0`) and one level of replies (`depth = 1`). Deeper replies open on `/posts/[id]/thread/[commentId]` via **`Continue thread`**.
- Post author can **Hide / Unhide** comments on their own post — **never delete** them.
- Small **`show hidden (n)`** link (44px tap area) reveals poster-hidden comments for **any viewer, guests included**.
- Comment's own author can soft-delete their own comment.
- Anyone logged in can report a comment via `ReportDialog` (3 distinct reports auto-hide it until admin review).

## Data it owns
- `comments_comments`

## Contract
- **Offers other modules:** `fetchCommentsForPost(postId)`, `CommentsSection`, `buildCommentTree`. In SQL: `comments_toggle_hide_by_poster(comment_id, hidden)`, `comments_delete_own(comment_id)`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `useAuth()`), `profiles` (`fetchPublicDisplayNames()`), `reports` (`ReportDialog`).
- **Tables owned:** `comments_comments`.

*(Changing this contract requires the owner's explicit approval.)*

## Security & isolation notes
- RLS enabled; hard `DELETE` revoked.
- `comments_toggle_hide_by_poster` checks `feed_posts.author_id = core_current_user_id()` inside Postgres with `SET search_path = ''`.
