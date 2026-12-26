"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Feed",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <line x1="8" y1="9" x2="16" y2="9" />
        <line x1="8" y1="13" x2="16" y2="13" />
        <line x1="8" y1="17" x2="12" y2="17" />
      </svg>
    ),
  },
  {
    href: "/places",
    label: "Places",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
    ),
  },
  {
    href: "/transport",
    label: "Transport",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="5" width="16" height="12" rx="2" />
        <line x1="4" y1="11" x2="20" y2="11" />
        <circle cx="8" cy="19" r="1.5" />
        <circle cx="16" cy="19" r="1.5" />
      </svg>
    ),
  },
  {
    href: "/complaints",
    label: "Complaints",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 6h16v10H8l-4 4V6z" />
        <line x1="12" y1="9" x2="12" y2="12" />
        <circle cx="12" cy="14" r="0.5" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: "/me",
    label: "Me",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </svg>
    ),
  },
];

/**
 * Shared responsive navigation for the 5 primary sections:
 * Feed | Places | Transport | Complaints | Me.
 * - Mobile (< md): fixed 5-item bottom bar with 44px+ tap areas.
 * - Tablet / Desktop (md+): sticky left sidebar with brand header.
 * Uses the sea green active indicator in both layouts.
 */
export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--line)] bg-[var(--bg)] md:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[12px] transition-colors ${
                  isActive
                    ? "font-semibold text-[var(--brand-accent-text)]"
                    : "text-[var(--text-soft)] hover:text-[var(--text)]"
                }`}
              >
                {isActive ? (
                  <span
                    className="absolute inset-x-3 top-0 h-[3px] rounded-b-[2px] bg-[var(--brand-accent)]"
                    aria-hidden="true"
                  />
                ) : null}
                {item.icon}
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Sticky left sidebar shown on tablet & desktop (md+).
 * Mirrors the exact 5 primary items in BottomNav with 44px+ click targets.
 */
export function DesktopSideNav({ headerSlot }: { headerSlot: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-r md:border-[var(--line)] md:bg-[var(--bg)]">
      {headerSlot}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex min-h-[44px] items-center gap-3 rounded-[8px] px-3 text-[15px] transition-colors ${
                    isActive
                      ? "bg-[var(--brand-accent-tint)] font-semibold text-[var(--brand-accent-text)]"
                      : "text-[var(--text-soft)] hover:bg-[var(--surface-info)]/60 hover:text-[var(--text)]"
                  }`}
                >
                  {isActive ? (
                    <span
                      className="absolute inset-y-2 left-0 w-[3px] rounded-r-[2px] bg-[var(--brand-accent)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
