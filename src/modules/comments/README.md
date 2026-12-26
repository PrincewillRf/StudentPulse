# Module: `comments`

> **Status:** Scaffold only (planned for Step 5 (Comments and reports)).

## What it does
Two-level nested comments with 'Continue thread' overflow, hide-by-poster (with 'show hidden (n)'), author delete, and report hooks.

## Data it owns
comments_comments

## Contract
- **Offers other modules:** Comment counts and comment thread views; hide/restore interface for Admin/Moderator.
- **Needs from core / other modules:** core (session, roles, soft delete, audit log), feed (post existence & author ID via interface), profiles (display names).
- **Tables owned:** comments_comments

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read, including 'show hidden (n)'), Students (create, delete own, poster hides on own post), Admins/Moderators (hide/restore).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/comments/`. Update this README and contract whenever behavior or interfaces change.
