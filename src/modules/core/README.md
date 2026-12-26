# Module: `core`

> **Status:** Scaffold only (planned for Step 2 (Core structure)).

## What it does
Shared foundation: authentication session helpers, roles (student, admin, moderator), admin scopes, module registry/switches, audit log, and soft-delete rules.

## Data it owns
core_campuses, core_roles, core_admin_scopes, core_modules, core_temp_grants, core_audit_log

## Contract
- **Offers other modules:** Named helpers for session/role checks, module on/off checks, campus lookups, audit log writing, and soft-delete conventions.
- **Needs from core / other modules:** Supabase Auth and Postgres RLS.
- **Tables owned:** core_campuses, core_roles, core_admin_scopes, core_modules, core_temp_grants, core_audit_log

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
All modules (through named interfaces only).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/core/`. Update this README and contract whenever behavior or interfaces change.
