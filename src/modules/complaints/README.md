# Module: `complaints`

> **Status:** Implemented — not fully live-verified (`0011_complaints.sql` and `0015` applied on `studentpulse-dev`). **Stabilisation (27 Dec 2026):** `complaints_admin_set_status`, `complaints_admin_escalate`, and `complaints_set_visibility` enforce auth-before-lookup (`401 42501` verified live) and notify authors privately on hide. Pending multi-account anonymity & escalation tests.

## What it does
- Two tabs on `/complaints`:
  - **General** (`Transport`, `Hostel`, `Facilities`, `Other`) — campus tag, status label (`Open`, `Being looked at`, `Resolved`), **+1** support sorting (highest rises to the top; optimistic update with rollback), and **Report**.
  - **Fares** — reads fare complaints from `transport` via its named interface `fetchFareComplaints()`.
- Form: category, campus (defaults to home campus), text, and **`Post as: My name / Anonymous`** toggle (**no explanatory note on the toggle** — covered in Terms & Privacy Policy).
- Optional anonymity hides `author_id` from guests, students, and admins (`complaints_public_list` view masks `public_author_id` to `NULL` when `is_anonymous = true`).
- Admins can set status and tap **Ask moderator to act** (both audited). Moderators can view anonymous authors via `complaints_moderator_view_author()`, wired into `/moderator` (`Lookup & purge` tab) with every view permanently logged to `core_audit_log`.

## Files in this module
- `types.ts` — `COMPLAINT_CATEGORIES`, `ComplaintRecord`, `ComplaintStatus`, `AnonymousAuthorLookupResult`.
- `complaints-utils.ts` — status/author labels, `+1` sorting, filtering, optimistic toggle, validation.
- `complaints-service.ts` — parameterized reads from `complaints_public_list` and own `complaints_plusones`.
- `complaints-actions.ts` — Server Actions calling `complaints_*` RPCs, including named interface `moderatorViewAnonymousAuthorAction`.
- `preview-store.ts` — sample data used solely when `.env.local` is absent.
- `components/ComplaintsScreen.tsx` — responsive two-tab complaints UI.
- `step10.test.ts` — Vitest unit tests.

## Data it owns
- `complaints_complaints` (direct `SELECT` restricted to own row or moderator)
- `complaints_plusones` (unique per `complaint_id`, `user_id`)
- Safe view: `complaints_public_list` (masks `author_id` to `NULL` when anonymous)

## Contract
- **Offers other modules:** `fetchGeneralComplaints()`, `moderatorViewAnonymousAuthorAction()` (for `/moderator`), `ComplaintsScreen`.
- **Needs from core / other modules:** `core` (`core_current_user_id()`, `core_is_moderator()`, `core_is_active_admin()`, `core_is_module_enabled('complaints')`, `core_write_audit_log()`, `core_campuses`, `useAuth()`), `profiles` (`fetchPublicDisplayNames()`, `fetchMyHomeCampusId()`), `transport` (`fetchFareComplaints()`), `reports` (`ReportDialog`), `admin` (`fetchAdminSessionInfo()`).
- **Tables owned:** `complaints_complaints`, `complaints_plusones`.

*(Changing this contract requires the owner's explicit approval.)*

## Who can use it
Guests (read, anonymous hidden), Students (post, +1, report), Admins (status, hide, ask moderator to act; no anonymous identity), Moderators (view identity, permanently logged).

## Security & isolation notes
- RLS enabled on both tables; direct `INSERT`/`UPDATE`/`DELETE` revoked — all writes use parameterized `SECURITY DEFINER` RPCs (`SET search_path = ''`).
- `complaints_moderator_view_author()` enforces `core_is_moderator()` and writes an irreversible entry to `core_audit_log` on every call.

## How to extend
Keep new complaints logic, UI components, data helpers, and Vitest tests inside `src/modules/complaints/`. Update this README and contract whenever behavior or interfaces change.
