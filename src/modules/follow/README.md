# Module: `follow`

> **Status:** Scaffold only (planned for Step 11 (Follow, For you, notifications)).

## What it does
Follow/unfollow departments, levels, campuses, places, and posts (never individual students). Powers 'For you' feed and in-app notifications.

## Data it owns
follow_follows, follow_notifications

## Contract
- **Offers other modules:** Followed target IDs for Feed 'For you'; notification creation/read interface.
- **Needs from core / other modules:** core (session, roles, module switch).
- **Tables owned:** follow_follows, follow_notifications

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Students, Admins, Moderators (own follows and notifications only). Guests: none.

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/follow/`. Update this README and contract whenever behavior or interfaces change.
