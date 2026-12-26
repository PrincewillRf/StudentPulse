# Module: `complaints`

> **Status:** Scaffold only (planned for Step 10 (Complaints)).

## What it does
Fares and General complaints lists, +1 support sorting, optional anonymity (hidden from students and admins; moderator view logged to audit log), status tracking.

## Data it owns
complaints_complaints, complaints_plusones

## Contract
- **Offers other modules:** Complaint items for Admin queue; moderator-only anonymous identity view (logged).
- **Needs from core / other modules:** core (session, roles, campus list, audit log), transport (fare complaints via named interface).
- **Tables owned:** complaints_complaints, complaints_plusones

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read, anonymous hidden), Students (create, +1), Admins (set status, hide, ask moderator to act; no anonymous identity), Moderators (view identity, logged).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/complaints/`. Update this README and contract whenever behavior or interfaces change.
