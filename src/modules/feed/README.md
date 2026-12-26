# Module: `feed`

> **Status:** Scaffold only (planned for Step 4 (Feed) and Step 5b (Confirm and Dispute)).

## What it does
Posts (Notice, Event, Deal, Lost, Other), audience targeting, feed filtering, Confirm/Dispute voting on Notice posts. Authors can edit or delete their own posts (deleted posts remain visible to admins for 14 days and moderators for 21 days).

## Data it owns
feed_posts, feed_post_audiences, feed_votes

## Contract
- **Offers other modules:** Feed list/detail read interface; disputed notice items for the Admin queue; post count/today summary.
- **Needs from core / other modules:** core (session, campus list, soft delete, module switch), profiles (display names, home campus).
- **Tables owned:** feed_posts, feed_post_audiences, feed_votes

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read only; no post/Lost photos or Lost contacts), Students (read, create, edit/delete own, Confirm/Dispute vote), Admins/Moderators (hide/restore within scope).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/feed/`. Update this README and contract whenever behavior or interfaces change.
