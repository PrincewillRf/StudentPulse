# Module: `admin`

> **Status:** Scaffold only (planned for Step 6 (Minimal admin)).

## What it does
Scoped admin console with scope/countdown banners, unified reports + disputed notices queue (Hide/Keep with reason), name renaming/merging, places/complaints moderation, and temporary privilege requests.

## Data it owns
None directly (acts through module interfaces and core_audit_log).

## Contract
- **Offers other modules:** Admin UI screens only.
- **Needs from core / other modules:** core (roles, admin scopes, temp grants, audit log) and named interfaces from feed, comments, reports, profiles, places, complaints.
- **Tables owned:** None directly (acts through module interfaces and core_audit_log).

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Admins and Moderators only (enforced in DB and UI). No freeze/rollback controls here.

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/admin/`. Update this README and contract whenever behavior or interfaces change.
