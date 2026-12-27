# Module: `admin`

> **Status:** Implemented — not fully live-verified (`0006`, `0013`, `0014`, and `0015` applied on `studentpulse-dev`; faculty/dept rename verified live). **Stabilisation (27 Dec 2026):** delegates temp-grant reads to `core-service.ts`, uses `resolveTrustedOrigin()`, preserves inline reset-link feedback/loading UI, and splits reset-link authorization from post-send audit logging.

## What it does
- Scoped admin console at `/admin` (visible only to admins and moderators).
- Scope banner at the top naming the exact assigned campuses and modules.
- Reports queue for posts and comments with one-line preview; tapping opens detail with **Hide** (reason picker: `Spam`, `False information`, `Abusive`, `Names a person`, `Other`, soft-delete only) and **Keep**.
- **Disputed notices** appear in the same queue, marked separately in amber via `feed`'s named interface (`fetchDisputedNotices()` / `feed_list_disputed_notices()`).
- **Names** tab: rename or merge faculty and department records on the admin's own campuses (linked profiles update automatically).
- Every action writes an immutable entry to `core_audit_log` with before and after state.
- **Does NOT include** freeze, rollback, or temporary-privilege controls (those belong to Step 8 Moderator).

## Data it owns
- None directly (acts through `core_audit_log` and named interfaces/RPCs).

## Contract
- **Offers other modules:** `/admin` UI screen only.
- **Needs from core / other modules:** `core` (`core_is_moderator()`, `core_is_active_admin()`, `core_write_audit_log()`, `fetchMyRole()`, `fetchMyAdminScope()`), `feed` (`fetchDisputedNotices()`), `profiles` (`fetchActiveFaculties()`, `fetchActiveDepartments()`, `profiles_merge_faculties()`, `profiles_merge_departments()`), `reports` (`REPORT_REASONS`).
- **Tables owned:** None.

*(Changing this contract requires the owner's explicit approval.)*

## Security & isolation notes
- Permissions and campus/module scopes are enforced inside Postgres RPCs with `SET search_path = ''` and parameterized inputs.
- Hard deletes are impossible from this module (soft delete only).
