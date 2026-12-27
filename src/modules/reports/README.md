# Module: `reports`

> **Status:** Implemented — not fully live-verified (`0004`, `0008`, `0013`, and `0015` applied on `studentpulse-dev`; covers all 5 target types). **Stabilisation (27 Dec 2026):** author notifications wired on 3-report auto-hide. Pending live multi-account testing.

## What it does
- Cross-module report intake for `post`, `comment`, `place`, `review`, and `complaint`.
- Reasons: `Spam`, `False information`, `Abusive`, `Names a person`, `Other`.
- One report per account per target (`UNIQUE (reporter_id, target_type, target_id)`).
- **3 reports from 3 distinct accounts** automatically hide a post or comment (`is_hidden_by_reports = true`) until an admin reviews it.

## Data it owns
- `reports_reports`

## Contract
- **Offers other modules:** `ReportDialog`, `submitReportAction()`, `shouldAutoHide()`, `validateReportInput()`. In SQL: `reports_submit(target_type, target_id, reason, campus_id, note)`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_campuses`, `useAuth()`).
- **Tables owned:** `reports_reports`.

*(Changing this contract requires the owner's explicit approval.)*

## Security & isolation notes
- Students can create reports and read ONLY their own submitted reports.
- Admins read/update reports only within their assigned campus/module scope.
- Hard `DELETE` is revoked; `reports_submit` pins `SET search_path = ''`.
