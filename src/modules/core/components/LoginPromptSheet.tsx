"use client";

import Link from "next/link";
import { useEffect } from "react";
import { buildAuthLink } from "../redirect";

/**
 * Sheet shown when a guest taps any interactive action (comment, share, post,
 * save, vote, follow, report). Sends the user to login/sign-up and returns
 * them to the exact same screen afterwards.
 */
export function LoginPromptSheet({
  isOpen,
  actionLabel,
  returnTo,
  onClose,
}: {
  isOpen: boolean;
  actionLabel: string;
  returnTo: string;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-prompt-title"
    >
      <div
        className="w-full max-w-md rounded-t-[12px] bg-[var(--bg)] p-6 sm:rounded-[12px]"
        onClick={(event) => event.stopPropagation()}
      >
        <h2
          id="login-prompt-title"
          className="text-[18px] font-semibold text-[var(--text)]"
        >
          Log in to {actionLabel}
        </h2>
        <p className="mt-2 text-[15px] text-[var(--text-soft)]">
          Guests can read everything on StudentPulse. Sign in or create a free
          student account to {actionLabel}, then come right back to this screen.
        </p>

        <div className="mt-6 flex flex-col gap-3">
          <Link
            href={buildAuthLink("/login", returnTo)}
            onClick={onClose}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] bg-[var(--brand-primary)] px-4 text-[15px] font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            Log in
          </Link>
          <Link
            href={buildAuthLink("/signup", returnTo)}
            onClick={onClose}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[var(--line)] px-4 text-[15px] font-medium text-[var(--text)] hover:bg-[var(--surface-info)]"
          >
            Create account
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[8px] px-4 text-[15px] text-[var(--text-soft)] hover:text-[var(--text)]"
          >
            Keep reading as guest
          </button>
        </div>
      </div>
    </div>
  );
}
