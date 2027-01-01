# Pilot Security & Ops Runbook (1 Jan 2027)

This runbook captures the security/quality pass applied on 1 Jan 2027, how it
reconciles with the parallel audit/UI patch in the same working tree, and the
manual steps that require your own Supabase/Vercel/domain/legal access.

> Nothing here was committed or pushed. Review the working-tree diff first.

## 1. What this pass changed

**Verification on the merged tree (both changesets present):**

- `npm run typecheck` — pass
- `npm run lint` — pass (0 errors)
- `npm test` — **22 files / 143 tests pass** (includes the parallel patch's
  complaints-moderation/Yarn tests plus the new `pagination` and
  `security-pass` suites)
- `npm run build` — pass; route table includes `/messages` and `ƒ Proxy (Middleware)`
- Production server + real Chromium check of `/`, `/login`, `/privacy`, `/admin`,
  `/moderator`, `/messages`, `/places`, `/transport`, `/complaints`, `/me`:
  all **200**, **0 console/CSP/hydration errors**; guest gates render correctly.

**Fixes applied:**

1. **Windows test portability** — added `.gitattributes` (LF normalization for
   text/TS/SQL/MD; binary rules). The parallel patch also rewrote the test files
   as LF, so the 2 `phase3` CRLF failures are gone. After committing
   `.gitattributes`, optionally run `git add --renormalize .` once.
2. **`logs/` ignored** — `.gitignore` now has `/logs/`. `logs/trades.csv` is
   **kept on disk** but is ignored and will never be committed or pushed.
3. **Security headers** (`next.config.ts`, merged with the patch's
   `output: "standalone"`): added Content-Security-Policy, HSTS (production),
   while preserving the patch's production-only `X-Frame-Options` (dev previews
   may be embedded). CSP allows `'unsafe-inline'` (Next/Tailwind bootstrap),
   Supabase (`https/wss *.supabase.co`), and `https:` images; no third-party
   scripts/fonts/iframes exist.
4. **Next 16 `proxy.ts`** (the `middleware` replacement): session-refresh only via
   the canonical `@supabase/ssr` cookie flow. It performs **no redirects and no
   authorization** (RLS/pages remain the gate), and wraps `getUser()` in
   try/catch so an Auth outage cannot 500 every route.
5. **Abuse rate limits** — migration `0021_abuse_rate_limits.sql`: database
   triggers with rolling windows on posts, comments, reports, complaints, fare
   complaints and place reviews. Friendly mapping via
   `src/modules/core/errors.ts` (`getRateLimitMessage`) wired into the six create
   actions. Voting already has the stricter `0017` daily caps.
6. **Account deletion / `auth.users` erasure** — the cascade problem and safe
   opt-in flow:
   - `src/modules/core/supabase-admin.ts` (server-only service-role client +
     erasure env config).
   - `0022_account_identity_erasure.sql` reassigns retained content to a
     "Deleted student" sentinel **before** the auth user is deleted, because
     content FKs are `ON DELETE CASCADE` (a direct `deleteUser` would erase
     posts/comments).
   - `deleteOwnAccountAction` runs the sentinel reassignment + Admin
     `deleteUser` only when `SUPABASE_SERVICE_ROLE_KEY`,
     `ACCOUNT_ERASURE_ENABLED=true` and `ACCOUNT_ERASURE_SENTINEL_USER_ID` are
     all set; otherwise it keeps the existing anonymise-only behaviour.
   - Privacy page and the delete dialog now state the behaviour accurately
     (the old "your email is removed" line was not true for the default path).
7. **Bundle measurement** — `scripts/check-first-load.mjs` +
   `npm run bundle:report` / `bundle:check`. Current upper-bound gzip JS
   referenced by the HTML: **`/` ≈ 263 KB**, **`/login` ≈ 253 KB** vs the
   **150 KB** target (the four shared vendor/framework chunks are ~224 KB gz and
   are cached across routes). This confirms the performance debt; see §6.
8. **Migration rehearsal** — `supabase/config.toml` and
   `.github/workflows/migration-check.yml` (manual `workflow_dispatch` until the
   first clean fresh-DB replay is confirmed).
9. **Spec drift** — added a dated "Reconciliation addendum" to
   `StudentPulseDes.md` covering feed ordering, report auto-hide removal,
   tokens, Yarn, deletion and rate limits.

## 2. Migration numbering collision (important)

The parallel changeset added:

- `0019_complaints_moderation_queue.sql`
- `0020_messages_yarn.sql`

This pass originally used 0019/0020 too; those were **renumbered to avoid
duplicate versions** (their tests reference their filenames, so theirs kept the
numbers):

- `0021_abuse_rate_limits.sql`
- `0022_account_identity_erasure.sql`

Apply order on **dev only**: `0019 → 0020 → 0021 → 0022`.
**Never apply to `studentpulse-live`** without the production runbook and a
backup. `0021`/`0022` are idempotent (`CREATE OR REPLACE`,
`DROP TRIGGER IF EXISTS`).

### Verify 0021 (rate limits) on dev

```sql
SELECT trigger_name, event_object_table
FROM information_schema.triggers
WHERE trigger_name LIKE 'trg_%_rate_%'
ORDER BY event_object_table, trigger_name;
-- Then, as a logged-in user, insert 6 posts within 10 minutes: the 6th must
-- fail with SQLSTATE P0001 and a "too quickly" message.
```

Limits (generous for a ~20-student pilot; tune after real usage): posts 5/10min
+ 12/hour; comments 15/10min + 60/hour; reports 20/hour; complaints & fare
complaints 8/hour; reviews 12/hour.

### Enable full identity erasure (optional, after NDPA review)

1. Supabase Auth → Add user: `deleted-student@studentpulse.local`, long random
   password, auto-confirm. This account never logs in.
2. Copy its UUID → `ACCOUNT_ERASURE_SENTINEL_USER_ID`.
3. Set in Vercel (and `.env.local`): `SUPABASE_SERVICE_ROLE_KEY` (secret key),
   `ACCOUNT_ERASURE_ENABLED=true`, `ACCOUNT_ERASURE_SENTINEL_USER_ID=<uuid>`.
4. Set the sentinel profile display name to **Deleted student** (or leave the
   profile missing — the public directory falls back to that label).
5. Test on dev with a throwaway account: content must remain attributed to
   Deleted student while the `auth.users` row disappears.

Without these variables the app behaves exactly as before (anonymise-only).

## 3. Runtime / deployment notes

- The parallel patch set `output: "standalone"`. `next start` prints a warning
  that it is not the standalone runner (it still served correctly in this pass).
  For self-host/Docker use `node .next/standalone/server.js` and copy
  `.next/static` and `public/` into the standalone folder. On Vercel this is
  handled for you.
- The proxy only refreshes sessions; it does not gate routes. Do not add
  authorization there without re-testing the Cache Components/PPR behaviour.
- CSP is report-only-enforced by being explicit; if you later add an iframe
  (e.g. embedded maps) or a third-party script, update `buildContentSecurityPolicy()`
  in `next.config.ts` and re-run the browser console check.

## 4. Retire the duplicate Vercel project (your explicit item)

The duplicate is `student-pulse` → `https://student-pulse-pi.vercel.app`; the
official one is `studentpulse` → `https://studentpulse-sooty.vercel.app`
(Git-linked to `PrincewillRf/StudentPulse` `main`). STATUS says **do not delete
until post-deploy verification is complete**.

1. Finish the 15-point multi-account checklist on
   `https://studentpulse-sooty.vercel.app` (login, feed post/edit/delete, votes,
   comments/reports, places review, transport vote/complaint, complaints
   anonymity, follow/notifications, admin + moderator flows).
2. In the official project confirm Production + Preview env vars:
   `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY` (dev project),
   `NEXT_PUBLIC_INSTITUTION_ID=ebsu`, `NEXT_PUBLIC_SITE_URL`, and (only if
   enabling erasure) the three `ACCOUNT_ERASURE_*`/service-role vars.
3. In the duplicate `student-pulse` project: confirm it has no custom domain, no
   unique env var, and no real traffic (Analytics/Logs). Note any env values and
   discard if redundant.
4. Remove any domain attached to the duplicate first, then
   **Settings → General → Delete Project** (Vercel has no archive on Hobby).
5. Optional cleanup from STATUS: revoke the temporary Vercel automation bypass
   secret under the official project's **Deployment Protection**.

I cannot perform steps 1–5 from here — no Vercel token is present and the
`.env.local` `VERCEL_OIDC_TOKEN` is a short-lived runtime token, not a
management credential.

## 5. Domain, legal and pilot blockers (unchanged, still yours)

- Buy **`studentpulse.ng`** and attach it to the **official** Vercel project
  (A `76.76.21.21` or Vercel CNAME; Cloudflare proxy is an option if the
  `*.vercel.app` ISP timeout in Nigeria persists). Then set
  `NEXT_PUBLIC_SITE_URL=https://studentpulse.ng`, add the domain to Supabase Auth
  Site URL + Redirect allow-list and the app's trusted-origin helper, and
  redeploy.
- NDPA 2023 lawyer review of Terms/Privacy (the privacy page is still labelled
  Draft). The new deletion wording should be part of that review.
- Enable Supabase **Leaked Password Protection** (if the plan supports it).
- Add a **second moderator** and enable **MFA/2FA** for moderator/admin accounts.
- Seed **15–20 places per campus**; run the low-end Android / slow-connection
  test.
- Known caveat: freezing an admin blocks DB actions but does not revoke existing
  Auth JWT/refresh sessions until expiry/sign-out. Full session kill needs the
  service-role admin sign-out/delete path.

## 6. Engineering debt intentionally NOT refactored in this pass

These are larger, riskier changes that should be done as their own verified
steps rather than bundled into a security pass on a concurrently-edited tree:

- **God components:** `ModeratorScreen.tsx` (~1.4k lines), `ProfileScreen.tsx`
  (~990), `AdminScreen.tsx` (~940), `PostComposer.tsx` (~690). Extract
  hooks/subcomponents before adding features.
- **Pagination gaps:** only the feed has keyset pagination. Complaints are
  capped at 100, places at 120, follow/transport/feed lookups at 50. Add the
  same cursor pattern (or an aggregate RPC for comment counts) before pilot
  data grows; the redesign notes the PostgREST 1000-row comment-count cap.
- **Automated verification of the data layer:** no component/DOM tests, no
  e2e, and no automated RLS/RPC test DB. The migration-rehearsal workflow is
  the first step; add pgTAP or a seeded Supabase test project for the
  multi-account permission matrix.
- **Offline/PWA:** implemented in GAP-06 — a privacy-first production service
  worker (`public/sw.js`) precaches only `/offline` + manifest/icons, caches
  hashed `/_next/static` assets, is network-first for navigations (never stores
  navigation HTML), and bypasses non-GET, cross-origin/Supabase, RSC, `/api/`
  and `/auth/` requests. There is intentionally **no offline write queue**;
  posts/votes/messages still require a connection. Bump `PWA_CACHE_NAME` in
  `src/modules/core/pwa.ts` and `CACHE_NAME` in `public/sw.js` together when
  the worker/precache changes.
- **Images:** photos are external URLs with an https guard + fallback; the
  WebP/compression pipeline in the README is aspirational.

## 7. Suggested commit grouping (when you are ready)

1. `chore: line-ending normalization + ignore logs/` (`.gitattributes`, `.gitignore`)
2. `feat(security): CSP/HSTS, session proxy, rate-limit triggers, safe account erasure`
   (`next.config.ts`, `src/proxy.ts`, `src/modules/core/{errors,supabase-admin}.ts`,
   action wiring, privacy/ProfileScreen, migrations `0021`/`0022`, `.env.example`)
3. `chore(ops): bundle check, supabase config + migration rehearsal, runbook, spec addendum`

Keep the parallel patch's own files (`0019`, `0020`, `messages/`,
`ComplaintsModerationPanel`, `output: standalone`, the two `.patch` files,
`.aistudio/`, `metadata.json`) as their own reviewed commit(s) — they were not
authored by this pass and should be reviewed separately, especially the
messages module against the "off in v1" rule.

## 8. Follow-up engineering increment (same day)

**Automated tests added**

- `src/modules/core/security-pass.test.ts` — runnable Vitest contracts for the
  rate-limit mapper, erasure env config, the 1→N gap-free migration sequence,
  the `0021`/`0022` contents, and guards that the action wiring / CSP /
  refresh-only proxy / `.gitattributes` stay in place (these guards catch the
  kind of mid-task overwrite that happened).
- `src/modules/core/pagination.test.ts` + `pagination.ts` — bounded page-size /
  offset / has-more helpers.
- `supabase/tests/01_security_rls.sql` — **26 pgTAP assertions** (RLS enabled,
  public-view grants, anon EXECUTE revoked on sensitive RPCs, erasure
  auth-before-lookup `42501`, pinned `search_path`, rate triggers, and the
  `0019`/`0020` objects). Runs via `supabase test db`; the migration-check
  workflow now runs it after `supabase db reset`.

**Migration application + verification (needs your Supabase login)**

This machine has no DB password / access token / service-role key and the
project is not CLI-linked, so the DDL must be applied by you in the Supabase
Dashboard → SQL Editor, **dev project only**, in this order:

1. `supabase/migrations/0019_complaints_moderation_queue.sql`
2. `supabase/migrations/0020_messages_yarn.sql`
3. `supabase/migrations/0021_abuse_rate_limits.sql`
4. `supabase/migrations/0022_account_identity_erasure.sql`

All four are idempotent. Then run the read-only
`supabase/verify_0019_0022.sql` and confirm every `EXPECT` comment. Paste the
result back and I'll interpret it / run read-only REST probes. Do **not** apply
to `studentpulse-live`.

**Pagination refactor — started, not finished**

- Added the shared helper and routed the places (`120`) and complaints
  (`100`) caps through `clampLimit`/`LIST_LIMITS`; default behaviour is
  unchanged and the services now accept a safe optional `{ limit }`.
- Remaining (needs the live seeded data + a test student to verify): add
  `offset`/`hasMore` page functions and "Load more" controls to
  `PlacesDirectory` and `ComplaintsScreen`, mirroring the feed's cursor pattern.
  At the pilot seed (15–20 places/campus ≈ 60–80 total; low complaint volume)
  the current caps are not yet hit, so this is not a pilot blocker.
- The large-screen extraction (`ModeratorScreen` ~1.4k lines, `ProfileScreen`
  ~990, `AdminScreen` ~940, `PostComposer` ~690) is still pending and should be
  done with component tests (jsdom + Testing Library) added first.
