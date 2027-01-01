# Module: `messages` (**Yarn**)

> **Status:** Built dormant (OFF by default in `core_modules.messages`). Migration `0020_messages_yarn.sql` is **Applied on `studentpulse-dev` (1 Jan 2027; `studentpulse-live` untouched)**. Placement wired (Option 4 + inline `Yarn` right after student author names on posts), hidden whenever `is_enabled = false`.

## What it does
**Yarn** is a lightweight 1-on-1 text-only direct messaging feature for EBSU students that auto-wipes messages from the database after **24 hours**.
- Kept switched **OFF** in `core_modules.messages` (`is_enabled = false`).
- When a moderator switches **Yarn (Messages)** ON in `/moderator`, `/messages` works immediately and **Yarn** entry points appear in the top header and right after student author names on posts.
- When a conversation is **reported**, it is held from the 24-hour wipe until a moderator resolves the report, then expired messages are purged immediately.

## Data it owns (`0020_messages_yarn.sql`)
- `messages_threads` — canonical 1-on-1 thread pairs + `has_open_report` evidence-hold flag.
- `messages_messages` — text-only bodies (1–500 chars) + `expires_at` (24 hours after send).
- `messages_blocks` — instant two-way user block list.
- `messages_thread_reports` — abuse/spam reports on Yarn conversations.

## Contract
- **Offers other modules:**
  - `fetchIsYarnEnabled()`
  - `fetchReportedYarnThreads()` (moderator-only via `messages_moderator_list_reported()`)
  - `ModeratorYarnPanel` (mounted in `/moderator` → **Lookup & purge**)
  - `HeaderYarnSlot` (mounted in `AppShell` header — mobile, tablet, desktop)
  - `YarnHeaderIcon` & `YarnInlineButton` (rendered after student author names on `PostCard` & `PostDetailView`)
- **Needs from core / other modules:** `core` (`core_modules` kill-switch, `core_current_user_id()`, `core_is_moderator()`, `core_write_audit_log()`), `profiles` (`display_name`, `home_campus_id` only — never email or matric), `reports` (`REPORT_REASONS`).
- **Routes:** `/messages` (supports `?to=<userId>&name=<displayName>` deep-linking). `BottomNav` remains untouched (`Feed | Places | Transport | Complaints | Me`).

## Security & isolation notes
- Direct table access on all 4 `messages_*` tables is revoked from `PUBLIC`, `anon`, and `authenticated`.
- Every RPC pins `SET search_path = ''`, uses `public.core_current_user_id()` (never direct `auth.uid()`), checks auth before lookup, and revokes `PUBLIC`/`anon` execute.
- Every student RPC enforces `core_is_module_enabled('messages')`.
- Admins **never** see Yarn threads, messages, or reports.
- Moderators can open **only** threads with `has_open_report = true`; every open requires a reason (5+ chars) and permanently logs `view_reported_yarn` in `core_audit_log`.
- **Launch reminder:** Update Terms & Privacy Policy before switching Yarn ON for real students.
