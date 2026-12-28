"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import {
  requestPasswordResetAction,
  signInAction,
  signUpAction,
  updatePasswordAction,
  type AuthActionState,
} from "../auth-actions";
import { sanitizeReturnPath } from "../redirect";
import { PASSWORD_MIN_LENGTH } from "../config";

const INITIAL_STATE: AuthActionState = { status: "idle" };

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-[12px] text-[var(--status-urgent)]">
      {message}
    </p>
  );
}

function FormBanner({ state }: { state: AuthActionState }) {
  if (state.status === "idle" || !state.message) return null;
  const isError = state.status === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      className={`rounded-[8px] px-3 py-2 text-[15px] ${
        isError
          ? "bg-[var(--surface-info)] text-[var(--status-urgent)]"
          : "bg-[var(--brand-accent-tint)] text-[var(--brand-accent-text)]"
      }`}
    >
      {state.message}
    </div>
  );
}

export function LoginForm() {
  const searchParams = useSearchParams();
  const nextPath = sanitizeReturnPath(searchParams.get("next"));
  const authError = searchParams.get("authError");
  const linkErrorBanner: AuthActionState | null =
    authError === "expired"
      ? {
          status: "error",
          message:
            "That email link has expired or was already used. If your account is already confirmed, log in below — otherwise request a new link.",
        }
      : authError === "link_used_or_invalid"
        ? {
            status: "error",
            message:
              "We could not finish opening that link in this browser. If you signed up in another browser or your email app pre-checked the link, your account may already be confirmed — try logging in below, or request a new link.",
          }
        : authError === "invalid"
          ? {
              status: "error",
              message:
                "That sign-in link could not be verified. If you already confirmed your email, log in below — otherwise request a new link.",
            }
          : null;
  const [state, formAction, isPending] = useActionState(signInAction, INITIAL_STATE);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="next" value={nextPath} />
      <FormBanner state={state.status !== "idle" ? state : (linkErrorBanner ?? state)} />

      <div>
        <label htmlFor="login-email" className="block text-[15px] font-medium text-[var(--text)]">
          Email address
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.email} />
      </div>

      <div>
        <label htmlFor="login-password" className="block text-[15px] font-medium text-[var(--text)]">
          Password
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.password} />
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Signing in..." : "Log in"}
      </button>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[15px]">
        <Link href="/forgot-password" className="min-h-[44px] inline-flex items-center text-[var(--brand-primary)] underline">
          Forgot password?
        </Link>
        <Link
          href={nextPath === "/" ? "/signup" : `/signup?next=${encodeURIComponent(nextPath)}`}
          className="min-h-[44px] inline-flex items-center text-[var(--brand-primary)] underline"
        >
          Create account
        </Link>
      </div>
    </form>
  );
}

export function SignUpForm() {
  const searchParams = useSearchParams();
  const nextPath = sanitizeReturnPath(searchParams.get("next"));
  const [state, formAction, isPending] = useActionState(signUpAction, INITIAL_STATE);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="next" value={nextPath} />
      <FormBanner state={state} />

      <div>
        <label htmlFor="signup-email" className="block text-[15px] font-medium text-[var(--text)]">
          Email address
        </label>
        <input
          id="signup-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.email} />
      </div>

      <div>
        <label htmlFor="signup-password" className="block text-[15px] font-medium text-[var(--text)]">
          Password
        </label>
        <input
          id="signup-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.password} />
      </div>

      <div>
        <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1 text-[15px] text-[var(--text)]">
          <input
            type="checkbox"
            name="acceptedTerms"
            required
            className="mt-1 h-5 w-5 shrink-0 accent-[var(--brand-primary)]"
          />
          <span>
            I agree to the{" "}
            <Link href="/terms" className="text-[var(--brand-primary)] underline">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-[var(--brand-primary)] underline">
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        <FieldError message={state.fieldErrors?.acceptedTerms} />
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Creating account..." : "Create account"}
      </button>

      <div className="pt-2 text-[15px]">
        <Link
          href={nextPath === "/" ? "/login" : `/login?next=${encodeURIComponent(nextPath)}`}
          className="min-h-[44px] inline-flex items-center text-[var(--brand-primary)] underline"
        >
          Already have an account? Log in
        </Link>
      </div>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    requestPasswordResetAction,
    INITIAL_STATE
  );

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <FormBanner state={state} />

      <div>
        <label htmlFor="reset-email" className="block text-[15px] font-medium text-[var(--text)]">
          Email address
        </label>
        <input
          id="reset-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.email} />
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Sending link..." : "Send reset link"}
      </button>

      <div className="pt-2 text-[15px]">
        <Link href="/login" className="min-h-[44px] inline-flex items-center text-[var(--brand-primary)] underline">
          Back to log in
        </Link>
      </div>
    </form>
  );
}

export function ResetPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    updatePasswordAction,
    INITIAL_STATE
  );

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <FormBanner state={state} />

      <div>
        <label htmlFor="new-password" className="block text-[15px] font-medium text-[var(--text)]">
          New password
        </label>
        <input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.password} />
      </div>

      <div>
        <label htmlFor="confirm-password" className="block text-[15px] font-medium text-[var(--text)]">
          Confirm new password
        </label>
        <input
          id="confirm-password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          className="mt-1 block min-h-[44px] w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[15px] text-[var(--text)]"
        />
        <FieldError message={state.fieldErrors?.confirmPassword} />
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Saving..." : "Save new password"}
      </button>
    </form>
  );
}
