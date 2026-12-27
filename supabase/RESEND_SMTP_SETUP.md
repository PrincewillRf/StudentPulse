# Resend Custom SMTP Setup (Supabase Auth — `studentpulse-dev`)

> **Safety guarantee:** Enabling Resend Custom SMTP in Supabase Auth changes **only** outbound email delivery (`noreply@mail.app.supabase.io` → Resend). It makes **zero changes** to `auth.users`, existing passwords, active sessions, `public.*` tables, RPCs, or RLS policies.
>
> Configure **`studentpulse-dev`** (`itsaklrnwybsyjfkdfja`) first. Do **not** change **`studentpulse-live`** until dev verification and pilot readiness are complete.

## 1. Exact Rate-Limit Diagnosis (verified from `studentpulse-dev` logs, 27 Dec 2026)

- **HTTP status:** `429 Too Many Requests`
- **Supabase error code:** `over_email_send_rate_limit`
- **Supabase error message:** `429: email rate limit exceeded`
- **Sender in logs:** `noreply@mail.app.supabase.io` (Supabase built-in SMTP)
- **Evidence:** Only **1** recovery email succeeded at `2026-12-27T12:27:16Z`; the next **9** email requests all failed with `429 over_email_send_rate_limit` (`4× POST /auth/v1/recover` between `12:59:24Z–13:03:38Z` and `5× POST /auth/v1/signup` between `13:09:17Z–13:15:38Z`).
- **Why upgrading Supabase alone doesn't fix it:** Supabase's built-in SMTP cap applies on every plan and restricts delivery to project team addresses unless custom SMTP is configured.

## 2. Where the Resend API Key Lives

- **Do NOT add `RESEND_API_KEY` to `.env.local` or Vercel** for signup/password-reset emails.
- Supabase Auth connects directly to Resend over SMTP using credentials saved encrypted inside **Supabase Dashboard → Authentication → Email → SMTP Settings**.

## 3. Resend Setup Prerequisites

1. Create a Resend account at https://resend.com.
2. **Choose your sender strategy:**
   - **Sandbox testing only (immediate, no domain yet):** Sender email `onboarding@resend.dev`. *Limitation:* Resend only delivers sandbox emails to your **own Resend account email** — it cannot send to other student test emails.
   - **Full multi-account testing & pilot (recommended):** Verify a sending domain you own (e.g. `studentpulse.ng` or dedicated subdomain `auth.studentpulse.ng`) in Resend → **Domains** by adding the SPF, DKIM, and DMARC DNS records Resend provides.
3. In Resend → **API Keys**, create a **Sending access** key (starts with `re_...`), scoped only to your sending domain once verified. Never commit or paste it in Git/chat.

## 4. Exact Settings in Supabase Dashboard (`studentpulse-dev`)

Go to **Supabase Dashboard → `studentpulse-dev` → Authentication → Email → SMTP Settings** and enable **Custom SMTP**:

| Field | Value |
| --- | --- |
| **Sender email** | Verified domain address (e.g. `no-reply@auth.studentpulse.ng`) — or `onboarding@resend.dev` for single-email sandbox tests |
| **Sender name** | `StudentPulse` |
| **Host** | `smtp.resend.com` |
| **Port** | `465` (SSL/TLS — recommended) or `587` (STARTTLS) |
| **Username** | `resend` |
| **Password** | Your Resend API key (`re_...`, Sending access only) |

Click **Save**.

### Rate limit settings after enabling Custom SMTP
Go to **Authentication → Rate Limits** in `studentpulse-dev`:
- When custom SMTP is enabled via the Dashboard, Supabase raises the project-wide hourly email rate limit (`rate_limit_email_sent`) to **30 emails/hour** by default (configurable higher if needed for your pilot).
- Keep per-user **Minimum interval per user** (`smtp_max_frequency`) at **60 seconds** to protect your sending reputation and prevent spam bursts.
- Keep **Confirm email** enabled — never disable email confirmation to bypass rate limits.

## 5. Fix Auth URL Configuration at the Same Time

`studentpulse-dev` logs on 27 Dec 2026 showed verification links redirecting to `https://studentpulse-student-pulse.vercel.app/` instead of the official URL.

Go to **Supabase Dashboard → `studentpulse-dev` → Authentication → URL Configuration**:
- **Site URL:** `https://studentpulse-sooty.vercel.app`
- **Redirect URLs (add all that apply):**
  - `https://studentpulse-sooty.vercel.app/auth/callback**`
  - `http://localhost:3000/auth/callback**`
  - *(Later, after connecting custom domain)* `https://studentpulse.ng/auth/callback**`

## 6. Safe Verification Checklist (after saving SMTP settings)

1. Confirm existing login still works immediately (password sign-in uses `/auth/v1/token` and never touches SMTP).
2. Test **Sign up** with a new test address (sandbox: your Resend account email; verified domain: Student A/B/C test addresses) and verify the email arrives from your configured sender.
3. Click the emailed link and confirm it lands on `https://studentpulse-sooty.vercel.app/auth/callback` → app (not `studentpulse-student-pulse.vercel.app` and not `otp_expired`).
4. Test **Forgot password** and **Admin → Send reset link** (with an active `send_password_reset` grant); verify the reset link arrives and `core_audit_log` records `send_password_reset_link` (`outcome: "sent"`).
5. Check **Supabase → Logs → Auth Logs** for `mail.send` entries using your Resend sender (not `noreply@mail.app.supabase.io`) and zero `429 over_email_send_rate_limit` errors.

## 7. Rollback (instant, zero data loss)

If Resend SMTP ever misbehaves or fails authentication:
1. Return to **Supabase Dashboard → Authentication → Email → SMTP Settings**.
2. Toggle **Enable Custom SMTP** off (or rotate the Resend API key in **Password**) and click **Save**.
3. Existing users, passwords, sessions, and database policies remain completely unaffected.
