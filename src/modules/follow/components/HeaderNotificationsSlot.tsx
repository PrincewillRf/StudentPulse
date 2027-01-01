import Link from "next/link";
import { createSupabaseServerClient } from "@/modules/core/supabase-server";
import { fetchUnreadNotificationCount } from "../follow-service";

/**
 * Server Component bell icon + unread count badge for the persistent AppShell header.
 * Shown only to signed-in users so guests keep a calm, uncluttered bar.
 */
export async function HeaderNotificationsSlot() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const unreadCount = await fetchUnreadNotificationCount();
  const badgeText = unreadCount > 9 ? "9+" : String(unreadCount);

  return (
    <Link
      href="/notifications"
      aria-label={
        unreadCount > 0
          ? `Notifications (${unreadCount} unread)`
          : "Notifications"
      }
      title="Notifications"
      className="relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[8px] text-[var(--text-soft)] transition-colors hover:bg-[var(--surface-info)] hover:text-[var(--text)]"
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
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {unreadCount > 0 ? (
        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[var(--status-urgent)] px-1 text-[11px] font-bold leading-[16px] text-white tabular-nums"
        >
          {badgeText}
        </span>
      ) : null}
    </Link>
  );
}
