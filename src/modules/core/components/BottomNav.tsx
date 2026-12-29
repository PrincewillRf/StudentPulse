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
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
    ),
  },
  {
    href: "/transport",
    label: "Transport",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </svg>
    ),
  },
];

function isRouteActive(pathname: string, href: string): boolean {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Shared responsive navigation for the 5 primary sections:
 * Feed | Places | Transport | Complaints | Me.
 * - Mobile (< 768px): fixed 5-item bottom bar with 44px+ tap areas.
 * - Tablet (768px–1023px): horizontal top navigation bar (TabletTopNav).
 * - Desktop (1024px+): sticky left sidebar (DesktopSideNav).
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
          const isActive = isRouteActive(pathname, item.href);

          return (
            <li key={item.href} className="min-w-0">
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-0 text-[10px] leading-tight tracking-[-0.015em] transition-colors min-[360px]:px-0.5 min-[360px]:text-[11px] min-[360px]:tracking-normal sm:text-[12px] ${
                  isActive
                    ? "font-semibold text-[var(--brand-accent-text)]"
                    : "text-[var(--text-soft)] hover:text-[var(--text)]"
                }`}
              >
                {isActive ? (
                  <span
                    className="absolute inset-x-2.5 top-0 h-[3px] rounded-b-[2px] bg-[var(--brand-accent)]"
                    aria-hidden="true"
                  />
                ) : null}
                {item.icon}
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Tablet horizontal top navigation bar (768px–1023px).
 * Gives tablet users a centred reading column without sacrificing space to a sidebar.
 */
export function TabletTopNav({
  brandSlot,
  rightSlot,
}: {
  brandSlot: React.ReactNode;
  rightSlot?: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="sticky top-0 z-20 hidden border-b border-[var(--line)] bg-[var(--bg)] md:block lg:hidden">
      <div className="mx-auto flex min-h-[64px] w-full max-w-[768px] items-center justify-between gap-2 px-4">
        <div className="shrink-0">{brandSlot}</div>
        <nav aria-label="Primary navigation" className="min-w-0">
          <ul className="flex items-center gap-0.5">
            {NAV_ITEMS.map((item) => {
              const isActive = isRouteActive(pathname, item.href);

              return (
                <li key={item.href} className="shrink-0">
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`relative flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-2.5 text-[14px] transition-colors ${
                      isActive
                        ? "bg-[var(--brand-accent-tint)] font-semibold text-[var(--brand-accent-text)]"
                        : "text-[var(--text-soft)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
      </div>
    </div>
  );
}

/**
 * Sticky left sidebar shown on desktop (1024px+).
 * Mirrors the exact 5 primary items in BottomNav with 44px+ click targets.
 */
export function DesktopSideNav({ headerSlot }: { headerSlot: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--line)] lg:bg-[var(--bg)]">
      {headerSlot}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = isRouteActive(pathname, item.href);

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex min-h-[44px] items-center gap-3 rounded-[8px] px-3 text-[15px] transition-colors ${
                    isActive
                      ? "bg-[var(--brand-accent-tint)] font-semibold text-[var(--brand-accent-text)]"
                      : "text-[var(--text-soft)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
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
