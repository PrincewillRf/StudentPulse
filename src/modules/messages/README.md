# Module: `messages`

> **Status:** Scaffold only (planned for Reserved (OFF and unbuilt in v1)).

## What it does
Reserved module slot for future direct messaging. Must remain switched OFF in core_modules and unbuilt until moderation capacity allows.

## Data it owns
None in v1.

## Contract
- **Offers other modules:** Placeholder slot only (appears automatically on Moderator modules list).
- **Needs from core / other modules:** core (module switch).
- **Tables owned:** None in v1.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
None in v1.

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/messages/`. Update this README and contract whenever behavior or interfaces change.
