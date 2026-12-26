# StudentPulse Status Log

> Mirror of Section 3 of `PROJECT_HANDOFF.docx` (kept here because `PROJECT_HANDOFF.docx` is currently open in Microsoft Word with a `~$OJECT_HANDOFF.docx` lock file). Update both once Word is closed.

## Build progress

| Step | What it delivers | Status | Notes |
| --- | --- | --- | --- |
| Plan | Technical plan written (Section 7) | Done | Confirmed items recorded below |
| Setup | Project folder, Git/GitHub, app skeleton, CI, PWA basics, module folders | In progress (Supabase account step left for owner) | Next.js 16 + TS + Tailwind 4 copied into `StudentPulse/`; `studentpulse-scaffold/` kept as backup |
| 1 | Foundation: email login, guest vs student, terms at sign-up, campus chips | Not started | |
| 2 | Core structure: roles, module list, audit log, soft-delete rule | Not started | |
| 3 | Profiles: home campus, faculty/department records, level, optional matric | Not started | |
| 4 | Feed: lean post form, audience row, filters, cards | Not started | |
| 5 | Comments: nested, hide, reports | Not started | |
| 5b | Confirm and Dispute on Notice posts | Not started | |
| 6 | Minimal admin: reports queue, hide/restore, name merging | Not started | |
| 7 | Transport: fare board, vote poll, fare complaints | Not started | |
| Pilot | One campus, about 20 students | Not started | |
| 8 | Moderator screen: modules, admins, temporary access, audit log, undo | Not started | |
| 9 | Places and reviews | Not started | |
| 10 | Complaints with optional anonymity | Not started | |
| 11 | Follow, "For you", notifications | Not started | |

## Confirmed decisions (26 Dec 2026)

- `unvibe.md` committed as a secondary design reference behind `StudentPulseDes.md` (`StudentPulseDes.md` wins on conflicts).
- `studentpulse-scaffold/` kept as a backup outside the repo for now.
- **Places photos stay visible to guests:** Yes.
- **Retention before moderator purge:** 30 days for hidden/removed content.
- **Account deletion:** Removes profile and email and anonymises posts/comments (subject to legal review).
- **Moderator viewing of email / matric:** Allowed when needed, with every view written to the audit log.
- **Author edit / delete own posts:** Allowed; author-deleted posts are soft-deleted and remain visible to **admins for 14 days** and **moderators for 21 days**.
- **Security baseline:** Parameterized queries everywhere (no raw concatenated SQL), RLS on all tables, server-side input validation, security headers, XSS/CSRF/IDOR guards, no secrets in code/Git.

## Still open

- App name `StudentPulse` domain/trademark/app-store check.
- Pilot campus selection.
- Legal review of Terms of Use & Privacy Policy (NDPA 2023).
- Permission for EBSU crest/motto (placeholder emblem stays until granted).
- Create **dev** and **live** hosted Supabase projects (owner step — region closest to Nigeria, e.g., EU West / Frankfurt) and paste **dev** keys into `.env.local`.
