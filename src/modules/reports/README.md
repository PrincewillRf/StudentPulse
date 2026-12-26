# Module: `reports`

> **Status:** Scaffold only (planned for Step 5 (Reports intake) and Step 6 (Admin queue)).

## What it does
Cross-module abuse report intake for posts, comments, places, reviews, and complaints. 3 reports from 3 different accounts hide the item until admin review.

## Data it owns
reports_reports

## Contract
- **Offers other modules:** Submit report interface; queue listing and resolution status updates for Admin/Moderator.
- **Needs from core / other modules:** core (session, roles, audit log, soft delete).
- **Tables owned:** reports_reports

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Students (create report), Admins (read/act in scope), Moderators (read/act all campuses).

## Security & isolation notes
- Never reach into another module's files or database tables directly.
- Enforce permissions in Supabase RLS, not only in screens.
- Parameterize all queries — never concatenate user input into SQL strings.
- Never permanently delete records from non-moderator roles (soft delete only).

## How to extend
Keep new logic, UI components, data access helpers, and Vitest tests inside `src/modules/reports/`. Update this README and contract whenever behavior or interfaces change.
