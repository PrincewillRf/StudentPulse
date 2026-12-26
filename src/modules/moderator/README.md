# Module: `moderator`

> **Status:** Scaffold only (planned for Step 8 (Moderator screen)).

## What it does
Moderator-only controls: module on/off switches & settings, admin management, temp access approvals/limits (3/day, 20/week), audit log (15 at a time, single-action undo), rollback since date, freeze admin, anonymous identity lookup (logged), and email/matric lookup (logged).

## Data it owns
None directly (uses core tables and module interfaces).

## Contract
- **Offers other modules:** Moderator UI screens only.
- **Needs from core / other modules:** core (moderator role with 2FA, audit log, module switches, temp grants) and named interfaces from other modules.
- **Tables owned:** None directly (uses core tables and module interfaces).

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Moderators only (at least two moderator accounts; admins never see these controls).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/moderator/`. Update this README and contract whenever behavior or interfaces change.
