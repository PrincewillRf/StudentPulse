# Module: `transport`

> **Status:** Scaffold only (planned for Step 7 (Transport)).

## What it does
Six inter-campus routes, weekly fare board with arrow + words delta, 7-day fare vote poll (outlier-resistant, 1 vote/student/route/day, min 5 votes), and fare complaints.

## Data it owns
transport_routes, transport_votes

## Contract
- **Offers other modules:** Fare range summary for Feed 'Today' bar; route fare board and fare complaints feed for Complaints.
- **Needs from core / other modules:** core (session, campus list, module switch).
- **Tables owned:** transport_routes, transport_votes

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read only), Students (read, vote once per route per day, submit fare complaints), Admins/Moderators (read).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/transport/`. Update this README and contract whenever behavior or interfaces change.
