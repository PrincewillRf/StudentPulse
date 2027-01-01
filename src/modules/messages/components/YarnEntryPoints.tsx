"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/modules/core/auth-context";
import { YARN_BRAND_NAME } from "../types";

/**
 * Compact 44x44 header icon linking to /messages (Yarn 24h chats).
 * Rendered only when core_modules.messages.is_enabled is true.
 */
export function YarnHeaderIcon() {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const router = useRouter();

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isSupabaseReady && !user) {
      e.preventDefault();
      openLoginPrompt(`open ${YARN_BRAND_NAME}`);
      return;
    }
    e.preventDefault();
    router.push("/messages");
  };

  return (
    <Link
      href="/messages"
      onClick={handleClick}
      aria-label={`${YARN_BRAND_NAME} (24h chats)`}
      title={`${YARN_BRAND_NAME} (24h chats)`}
      className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[8px] text-[var(--text-soft)] transition-colors hover:bg-[var(--brand-accent-tint)] hover:text-[var(--brand-accent-text)]"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    </Link>
  );
}

/**
 * Inline "Yarn" button placed directly after a student's name on posts/profiles.
 * Hidden automatically when Yarn is OFF, on your own posts, or for anonymous/deleted authors.
 * Uses a 44px minimum touch height via negative vertical margin so the card stays compact.
 */
export function YarnInlineButton({
  targetUserId,
  targetDisplayName,
  yarnEnabled,
  isPreview = false,
  className = "",
}: {
  targetUserId: string | null | undefined;
  targetDisplayName: string | null | undefined;
  yarnEnabled: boolean;
  isPreview?: boolean;
  className?: string;
}) {
  const { user, isSupabaseReady, openLoginPrompt } = useAuth();
  const router = useRouter();

  if (!yarnEnabled || isPreview) return null;
  const cleanId = targetUserId?.trim();
  const cleanName = targetDisplayName?.trim();
  if (!cleanId || !cleanName || cleanName === "Deleted student") return null;

  // Never offer to Yarn yourself.
  if (user && user.id === cleanId) return null;

  const href = `/messages?to=${encodeURIComponent(cleanId)}&name=${encodeURIComponent(cleanName)}`;

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.stopPropagation();
    if (isSupabaseReady && !user) {
      e.preventDefault();
      openLoginPrompt(`send a ${YARN_BRAND_NAME} to ${cleanName}`);
      return;
    }
    e.preventDefault();
    router.push(href);
  };

  return (
    <Link
      href={href}
      onClick={handleClick}
      aria-label={`${YARN_BRAND_NAME} ${cleanName}`}
      title={`Start a 24h ${YARN_BRAND_NAME} with ${cleanName}`}
      className={`relative z-10 pointer-events-auto -my-2 inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-[6px] px-2 text-[12px] font-semibold text-[var(--brand-accent-text)] transition-colors hover:bg-[var(--brand-accent-tint)] focus-visible:outline-offset-0 ${className}`}
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
      <span>{YARN_BRAND_NAME}</span>
    </Link>
  );
}
