# Module: `profiles`

> **Status:** Scaffold only (planned for Step 3 (Profiles)).

## What it does
User profiles (display name, home campus, faculty/department links, level, optional matric number), last_active_at tracking, saved posts, and account deletion (anonymising posts/comments).

## Data it owns
profiles_profiles, profiles_faculties, profiles_departments, profiles_saved

## Contract
- **Offers other modules:** Read display name / campus / department / level; search and create unreviewed faculty/department records; rename/merge records (called by Admin/Moderator).
- **Needs from core / other modules:** core (session, roles, campus list, audit log).
- **Tables owned:** profiles_profiles, profiles_faculties, profiles_departments, profiles_saved

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Students (own profile in full), Guests/Others (display name only with content), Admins (no email/matric), Moderators (email/matric logged).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/profiles/`. Update this README and contract whenever behavior or interfaces change.
