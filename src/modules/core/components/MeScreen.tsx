"use client";

import Link from "next/link";
import { useAuth } from "../auth-context";
import { signOutAction } from "../auth-actions";
import { APP_IDENTITY } from "../config";
import { LoadingState } from "./StateViews";

/**
 * Step 1 "Me" screen showing guest sign-in actions or logged-in student status.
 * Full profile editing arrives in Step 3 (Profiles module).
 */
export function MeScreen() {
  const { user, isLoading, isSupabaseReady } = useAuth();

  if (isLoading) {
    return <LoadingState label="Checking your session..." />;
  }

  return (
    <div className="space-y-6 px-4 py-6">
      {!isSupabaseReady ? (
        <div
          role="status"
          className="rounded-[12px] bg-[var(--surface-info)] p-4 text-[15px] text-[var(--text)]"
        >
          <p className="font-semibold">Supabase dev keys not added yet</p>
          <p className="mt-1 text-[var(--text-soft)]">
            You can test guest browsing, campus tabs, and login prompts now.
            Copy <code>.env.example</code> to <code>.env.local</code> with your
            dev project keys to test real sign-up and sign-in.
          </p>
        </div>
      ) : null}

      {user ? (
        <section className="rounded-[12px] border border-[var(--line)] p-4">
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            Student account
          </h1>
          <p className="mt-1 text-[15px] text-[var(--text-soft)]">
            Signed in as <span className="text-[var(--text)]">{user.email}</span>
          </p>
          <p className="mt-2 text-[12px] text-[var(--text-soft)]">
            Home campus, faculty, department, level, optional matric number, and
            account deletion arrive in Step 3 (Profiles).
          </p>
          <form action={signOutAction} className="mt-4">
            <button
              type="submit"
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
            >
              Log out
            </button>
          </form>
        </section>
      ) : (
        <section className="rounded-[12px] border border-[var(--line)] p-4">
          <h1 className="text-[18px] font-semibold text-[var(--text)]">
            Guest mode
          </h1>
          <p className="mt-2 text-[15px] text-[var(--text-soft)]">
            Log in with your email to post, comment, save, vote, follow, or
            report.
          </p>
          <div className="mt-4 flex flex-col gap-3">
            <Link
              href="/login?next=%2Fme"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Log in
            </Link>
            <Link
              href="/signup?next=%2Fme"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
            >
              Create account
            </Link>
          </div>
        </section>
      )}

      <section aria-labelledby="me-links-heading">
        <h2
          id="me-links-heading"
          className="text-[16px] font-semibold text-[var(--text)]"
        >
          About & policies
        </h2>
        <ul className="mt-2 divide-y divide-[var(--line)] border-y border-[var(--line)]">
          <li>
            <Link
              href="/about"
              className="flex min-h-[44px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
            >
              <span>About {APP_IDENTITY.name}</span>
              <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
            </Link>
          </li>
          <li>
            <Link
              href="/terms"
              className="flex min-h-[44px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
            >
              <span>Terms of Use (draft)</span>
              <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
            </Link>
          </li>
          <li>
            <Link
              href="/privacy"
              className="flex min-h-[44px] items-center justify-between text-[15px] text-[var(--text)] hover:text-[var(--brand-primary)]"
            >
              <span>Privacy Policy (draft)</span>
              <span className="text-[var(--text-soft)]" aria-hidden="true">→</span>
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
